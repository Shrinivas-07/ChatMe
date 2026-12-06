import { desc, eq, gt, inArray } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  accountAuditLogs,
  conversationKeyEnvelopes,
  conversationMembers,
  dataExportRequests,
  messages,
  userRelationships,
  userSessions,
  userSettings,
  usernameHistory,
  users,
} from '../db/schema.js';
import type { RequestMeta } from '../middleware/request-meta.js';
import { recordAuditLog } from './audit.service.js';

export async function generateAccountExport(
  userId: string,
  format: 'json' | 'txt',
  meta: RequestMeta,
  sessionId?: string,
) {
  const db = getDb();

  const [profile] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!profile) throw Object.assign(new Error('User not found'), { statusCode: 404 });

  const [settings] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  const [pastUsernames, sessions, auditHistory, relationships, memberships, keyEnvelopes] =
    await Promise.all([
      db
        .select()
        .from(usernameHistory)
        .where(eq(usernameHistory.userId, userId))
        .orderBy(desc(usernameHistory.changedAt)),
      db
        .select({
          id: userSessions.id,
          deviceName: userSessions.deviceName,
          deviceType: userSessions.deviceType,
          browser: userSessions.browser,
          os: userSessions.os,
          ipMasked: userSessions.ipMasked,
          country: userSessions.country,
          city: userSessions.city,
          createdAt: userSessions.createdAt,
          lastActiveAt: userSessions.lastActiveAt,
          revokedAt: userSessions.revokedAt,
          revokedReason: userSessions.revokedReason,
        })
        .from(userSessions)
        .where(eq(userSessions.userId, userId))
        .orderBy(desc(userSessions.createdAt)),
      db
        .select()
        .from(accountAuditLogs)
        .where(eq(accountAuditLogs.userId, userId))
        .orderBy(desc(accountAuditLogs.createdAt))
        .limit(1000),
      db.select().from(userRelationships).where(eq(userRelationships.userId, userId)),
      db.select().from(conversationMembers).where(eq(conversationMembers.userId, userId)),
      db
        .select()
        .from(conversationKeyEnvelopes)
        .where(eq(conversationKeyEnvelopes.userId, userId)),
    ]);

  const convIds = memberships.map((m) => m.conversationId);
  const encryptedMessages =
    convIds.length > 0
      ? await db
          .select({
            id: messages.id,
            conversationId: messages.conversationId,
            seqNum: messages.seqNum,
            senderId: messages.senderId,
            messageType: messages.messageType,
            ciphertext: messages.ciphertext,
            iv: messages.iv,
            keyVersion: messages.keyVersion,
            createdAt: messages.createdAt,
          })
          .from(messages)
          .where(inArray(messages.conversationId, convIds))
          .limit(5000)
      : [];

  // Filter cleared messages
  const clearedMap = new Map(memberships.map((m) => [m.conversationId, m.clearedBeforeSeq]));
  const visibleMessages = encryptedMessages.filter(
    (msg) => msg.seqNum > (clearedMap.get(msg.conversationId) ?? 0),
  );

  await db.insert(dataExportRequests).values({
    userId,
    format,
    status: 'completed',
    completedAt: new Date(),
  });

  await recordAuditLog({
    userId,
    eventType: 'data_exported',
    targetType: 'account',
    targetId: userId,
    changesSummary: { format, exportedMessages: visibleMessages.length },
    meta,
    sessionId,
  });

  return {
    exportedAt: new Date().toISOString(),
    account: {
      id: profile.id,
      email: profile.email,
      username: profile.username,
      displayName: profile.displayName,
      bio: profile.bio,
      statusText: profile.statusText,
      accountStatus: profile.accountStatus,
      createdAt: profile.createdAt,
    },
    settings: settings ?? null,
    usernameHistory: pastUsernames,
    sessions,
    auditLogs: auditHistory,
    relationships,
    conversations: memberships.map((m) => ({
      conversationId: m.conversationId,
      role: m.role,
      memberStatus: m.memberStatus,
      joinedAt: m.joinedAt,
      keyEnvelopes: keyEnvelopes.filter((k) => k.conversationId === m.conversationId),
    })),
    encryptedMessages: visibleMessages,
  };
}
