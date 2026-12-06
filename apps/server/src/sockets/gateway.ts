import {
  SendMessageSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@chatme/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { allowedOrigins } from '../config.js';
import { getDb } from '../db/index.js';
import { conversationMembers, userSessions, userSettings, users } from '../db/schema.js';
import { verifySupabaseJwt } from '../middleware/auth.js';
import { hashTokenSha256 } from '../middleware/request-meta.js';
import { markDelivered, markRead, persistMessage } from '../services/chat.service.js';

export type ChatIoServer = Server<ClientToServerEvents, ServerToClientEvents>;

const userSockets = new Map<string, Set<string>>();
let ioInstance: ChatIoServer | null = null;

export function getOnlineUserIds(): Set<string> {
  return new Set(userSockets.keys());
}

export function getIo(): ChatIoServer | null {
  return ioInstance;
}

export function emitSessionRevoked(userId: string, sessionId: string, reason: string): void {
  ioInstance?.to(`user:${userId}`).emit('session:revoked', { sessionId, reason });
}

export function attachSocketGateway(httpServer: HttpServer): ChatIoServer {
  const io: ChatIoServer = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string' || !token) {
        return next(new Error('Unauthorized'));
      }
      const authUser = await verifySupabaseJwt(token);

      const sessionToken = socket.handshake.auth?.sessionToken;
      if (typeof sessionToken === 'string' && sessionToken.length >= 16) {
        const db = getDb();
        const [sessionRow] = await db
          .select({ id: userSessions.id, revokedAt: userSessions.revokedAt })
          .from(userSessions)
          .where(eq(userSessions.sessionTokenHash, hashTokenSha256(sessionToken)))
          .limit(1);
        if (sessionRow?.revokedAt) {
          return next(new Error('SESSION_REVOKED'));
        }
      }

      socket.data.userId = authUser.id;
      return next();
    } catch {
      return next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.data.userId as string;
    const sockets = userSockets.get(userId) ?? new Set<string>();
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);
    userSockets.set(userId, sockets);

    await socket.join(`user:${userId}`);

    const db = getDb();
    const memberships = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.userId, userId),
          inArray(conversationMembers.memberStatus, ['active', 'request']),
        ),
      );

    for (const m of memberships) {
      await socket.join(`conv:${m.conversationId}`);
    }

    const [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    if (wasOffline) {
      const now = new Date();
      await db.update(users).set({ lastSeenAt: now }).where(eq(users.id, userId));
      if (settings?.lastSeenVisibility !== 'nobody') {
        for (const m of memberships) {
          socket.to(`conv:${m.conversationId}`).emit('presence:update', {
            userId,
            isOnline: true,
            lastSeenAt: now.toISOString(),
          });
        }
      }
    }

    socket.on('conversation:join', async ({ conversationId }) => {
      const [member] = await db
        .select({ userId: conversationMembers.userId })
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            eq(conversationMembers.userId, userId),
          ),
        )
        .limit(1);
      if (member) {
        await socket.join(`conv:${conversationId}`);
      }
    });

    socket.on('conversation:leave', async ({ conversationId }) => {
      await socket.leave(`conv:${conversationId}`);
    });

    socket.on('typing:start', ({ conversationId }) => {
      if (settings && !settings.typingIndicatorsEnabled) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        isTyping: true,
      });
    });

    socket.on('typing:stop', ({ conversationId }) => {
      if (settings && !settings.typingIndicatorsEnabled) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        isTyping: false,
      });
    });

    socket.on('message:send', async (rawPayload, ack) => {
      try {
        const parsed = SendMessageSchema.parse(rawPayload);
        const { message, memberIds, deduplicated } = await persistMessage(userId, parsed);

        if (!deduplicated) {
          for (const memberId of memberIds) {
            io.to(`user:${memberId}`).emit('message:new', message);
          }
        }
        ack?.({ ok: true, message });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to send message';
        ack?.({ ok: false, error: message });
      }
    });

    socket.on('message:delivered', async ({ conversationId, upToSeq }) => {
      try {
        await markDelivered(userId, conversationId, upToSeq);
        socket.to(`conv:${conversationId}`).emit('receipt:delivered', {
          conversationId,
          userId,
          upToSeq,
          at: new Date().toISOString(),
        });
      } catch {
        // Ignore transient receipt errors
      }
    });

    socket.on('message:read', async ({ conversationId, upToSeq }) => {
      try {
        const res = await markRead(userId, conversationId, upToSeq);
        if (res.canBroadcastReadReceipt) {
          socket.to(`conv:${conversationId}`).emit('receipt:read', {
            conversationId,
            userId,
            upToSeq: res.effectiveSeq,
            at: new Date().toISOString(),
          });
        }
      } catch {
        // Ignore transient receipt errors
      }
    });

    socket.on('presence:ping', async () => {
      await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId));
    });

    socket.on('disconnect', async () => {
      const current = userSockets.get(userId);
      if (current) {
        current.delete(socket.id);
        if (current.size === 0) {
          userSockets.delete(userId);
          const now = new Date();
          await db.update(users).set({ lastSeenAt: now }).where(eq(users.id, userId));
          if (settings?.lastSeenVisibility !== 'nobody') {
            for (const m of memberships) {
              socket.to(`conv:${m.conversationId}`).emit('presence:update', {
                userId,
                isOnline: false,
                lastSeenAt: now.toISOString(),
              });
            }
          }
        }
      }
    });
  });

  ioInstance = io;
  return io;
}
