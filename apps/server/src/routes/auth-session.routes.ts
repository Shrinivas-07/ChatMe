import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { userKeyBackups, userKeys } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { extractRequestMeta } from '../middleware/request-meta.js';
import {
  listUserSessions,
  recordAuditLog,
  revokeOtherSessions,
  revokeSession,
  upsertUserSession,
} from '../services/audit.service.js';
import { emitSessionRevoked } from '../sockets/gateway.js';

const RegisterSessionBody = z.object({
  sessionToken: z.string().min(16).max(256),
});

const UpdateKeyBackupBody = z.object({
  encryptedPrivateKey: z.string().min(16),
  kdfSalt: z.string().min(8),
  kdfIterations: z.number().int().min(100000).max(2000000),
  iv: z.string().min(8),
  publicIdentityKey: z.string().min(32).optional(),
  fingerprintSha256: z.string().min(32).optional(),
  deviceId: z.string().min(6).optional(),
});

export async function authSessionRoutes(app: FastifyInstance) {
  app.post('/sessions/register', { preHandler: requireAuth }, async (req, reply) => {
    const body = RegisterSessionBody.parse(req.body);
    const meta = extractRequestMeta(req);
    const result = await upsertUserSession({
      userId: req.authUser!.id,
      sessionToken: body.sessionToken,
      meta,
    });
    if (result.revoked) {
      return reply.code(401).send({ error: 'Session revoked', code: 'SESSION_REVOKED' });
    }
    return result;
  });

  app.get('/sessions', { preHandler: requireAuth }, async (req) => {
    const sessions = await listUserSessions(req.authUser!.id, req.authUser!.sessionId);
    return { sessions };
  });

  app.post('/sessions/:sessionId/revoke', { preHandler: requireAuth }, async (req, reply) => {
    const { sessionId } = z.object({ sessionId: z.string().uuid() }).parse(req.params);
    const meta = extractRequestMeta(req);
    const ok = await revokeSession({
      userId: req.authUser!.id,
      targetSessionId: sessionId,
      meta,
      actingSessionId: req.authUser!.sessionId,
    });
    if (!ok) {
      return reply.code(404).send({ error: 'Active session not found' });
    }
    emitSessionRevoked(req.authUser!.id, sessionId, 'Revoked from Security Center');
    return { ok: true };
  });

  app.post('/sessions/revoke-others', { preHandler: requireAuth }, async (req, reply) => {
    if (!req.authUser!.sessionId) {
      return reply.code(400).send({ error: 'Current session header missing' });
    }
    const meta = extractRequestMeta(req);
    const revokedIds = await revokeOtherSessions({
      userId: req.authUser!.id,
      currentSessionId: req.authUser!.sessionId,
      meta,
    });
    for (const id of revokedIds) {
      emitSessionRevoked(req.authUser!.id, id, 'Signed out all other devices');
    }
    return { revokedCount: revokedIds.length };
  });

  app.get('/keys/backup', { preHandler: requireAuth }, async (req, reply) => {
    const db = getDb();
    const [backup] = await db
      .select()
      .from(userKeyBackups)
      .where(eq(userKeyBackups.userId, req.authUser!.id))
      .limit(1);

    if (!backup) return reply.code(404).send({ error: 'No key backup found' });
    return { keyBackup: backup };
  });

  app.put('/keys/backup', { preHandler: requireAuth }, async (req) => {
    const body = UpdateKeyBackupBody.parse(req.body);
    const meta = extractRequestMeta(req);
    const db = getDb();

    await db
      .insert(userKeyBackups)
      .values({
        userId: req.authUser!.id,
        encryptedPrivateKey: body.encryptedPrivateKey,
        kdfSalt: body.kdfSalt,
        kdfIterations: body.kdfIterations,
        iv: body.iv,
        backupVersion: 1,
      })
      .onConflictDoUpdate({
        target: userKeyBackups.userId,
        set: {
          encryptedPrivateKey: body.encryptedPrivateKey,
          kdfSalt: body.kdfSalt,
          kdfIterations: body.kdfIterations,
          iv: body.iv,
          updatedAt: new Date(),
        },
      });

    if (body.publicIdentityKey && body.fingerprintSha256 && body.deviceId) {
      await db
        .update(userKeys)
        .set({ isActive: false, revokedAt: new Date() })
        .where(eq(userKeys.userId, req.authUser!.id));
      await db.insert(userKeys).values({
        userId: req.authUser!.id,
        deviceId: body.deviceId,
        publicIdentityKey: body.publicIdentityKey,
        fingerprintSha256: body.fingerprintSha256,
        isActive: true,
      });
    }

    await recordAuditLog({
      userId: req.authUser!.id,
      eventType: 'recovery_pin_changed',
      targetType: 'user_key_backups',
      targetId: req.authUser!.id,
      meta,
      sessionId: req.authUser!.sessionId,
    });

    return { ok: true };
  });
}
