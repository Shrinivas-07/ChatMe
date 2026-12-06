import type { AuditEventType } from '@chatme/shared';
import { and, desc, eq, isNull, lt, ne } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { accountAuditLogs, userSessions } from '../db/schema.js';
import { hashTokenSha256, type RequestMeta } from '../middleware/request-meta.js';

export async function recordAuditLog(params: {
  userId: string;
  eventType: AuditEventType;
  targetType?: string;
  targetId?: string;
  changesSummary?: Record<string, unknown>;
  meta?: RequestMeta;
  sessionId?: string;
}): Promise<void> {
  const db = getDb();
  await db.insert(accountAuditLogs).values({
    userId: params.userId,
    eventType: params.eventType,
    targetType: params.targetType ?? null,
    targetId: params.targetId ?? null,
    changesSummary: params.changesSummary ?? {},
    ipMasked: params.meta?.ipMasked ?? null,
    userAgentSummary: params.meta?.userAgentSummary ?? null,
    sessionId: params.sessionId ?? null,
  });
}

export async function upsertUserSession(params: {
  userId: string;
  sessionToken: string;
  meta: RequestMeta;
}): Promise<{ sessionId: string; isNewSession: boolean; revoked: boolean }> {
  const db = getDb();
  const tokenHash = hashTokenSha256(params.sessionToken);

  const [existing] = await db
    .select()
    .from(userSessions)
    .where(eq(userSessions.sessionTokenHash, tokenHash))
    .limit(1);

  if (existing) {
    if (existing.revokedAt) {
      return { sessionId: existing.id, isNewSession: false, revoked: true };
    }
    await db
      .update(userSessions)
      .set({
        lastActiveAt: new Date(),
        ipMasked: params.meta.ipMasked,
        ipHash: params.meta.ipHash,
      })
      .where(eq(userSessions.id, existing.id));
    return { sessionId: existing.id, isNewSession: false, revoked: false };
  }

  const [created] = await db
    .insert(userSessions)
    .values({
      userId: params.userId,
      sessionTokenHash: tokenHash,
      deviceName: params.meta.deviceName,
      deviceType: params.meta.deviceType,
      browser: params.meta.browser,
      os: params.meta.os,
      ipMasked: params.meta.ipMasked,
      ipHash: params.meta.ipHash,
      country: params.meta.country,
      city: params.meta.city,
    })
    .returning();

  if (created) {
    await recordAuditLog({
      userId: params.userId,
      eventType: 'login_success',
      targetType: 'session',
      targetId: created.id,
      changesSummary: {
        deviceName: params.meta.deviceName,
        browser: params.meta.browser,
        os: params.meta.os,
        country: params.meta.country,
      },
      meta: params.meta,
      sessionId: created.id,
    });
  }

  return { sessionId: created!.id, isNewSession: true, revoked: false };
}

export async function listUserSessions(userId: string, currentSessionId?: string) {
  const db = getDb();
  const rows = await db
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
    .orderBy(desc(userSessions.lastActiveAt))
    .limit(40);

  return rows.map((row) => ({
    ...row,
    isCurrent: currentSessionId ? row.id === currentSessionId : false,
  }));
}

export async function revokeSession(params: {
  userId: string;
  targetSessionId: string;
  reason?: string;
  meta: RequestMeta;
  actingSessionId?: string;
}): Promise<boolean> {
  const db = getDb();
  const [updated] = await db
    .update(userSessions)
    .set({
      revokedAt: new Date(),
      revokedReason: params.reason ?? 'Revoked by user from Security Center',
    })
    .where(
      and(
        eq(userSessions.id, params.targetSessionId),
        eq(userSessions.userId, params.userId),
        isNull(userSessions.revokedAt),
      ),
    )
    .returning();

  if (!updated) return false;

  await recordAuditLog({
    userId: params.userId,
    eventType: 'session_revoked',
    targetType: 'session',
    targetId: updated.id,
    changesSummary: { deviceName: updated.deviceName, reason: updated.revokedReason },
    meta: params.meta,
    sessionId: params.actingSessionId,
  });

  return true;
}

export async function revokeOtherSessions(params: {
  userId: string;
  currentSessionId: string;
  meta: RequestMeta;
}): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .update(userSessions)
    .set({
      revokedAt: new Date(),
      revokedReason: 'Signed out all other devices',
    })
    .where(
      and(
        eq(userSessions.userId, params.userId),
        ne(userSessions.id, params.currentSessionId),
        isNull(userSessions.revokedAt),
      ),
    )
    .returning({ id: userSessions.id });

  if (rows.length > 0) {
    await recordAuditLog({
      userId: params.userId,
      eventType: 'session_revoked',
      targetType: 'session_bulk',
      changesSummary: { revokedCount: rows.length },
      meta: params.meta,
      sessionId: params.currentSessionId,
    });
  }

  return rows.map((r) => r.id);
}

export async function listAuditLogs(params: {
  userId: string;
  eventType?: AuditEventType;
  limit: number;
  cursor?: number;
}) {
  const db = getDb();
  const conditions = [eq(accountAuditLogs.userId, params.userId)];
  if (params.eventType) {
    conditions.push(eq(accountAuditLogs.eventType, params.eventType));
  }
  if (params.cursor) {
    conditions.push(lt(accountAuditLogs.id, params.cursor));
  }

  const rows = await db
    .select()
    .from(accountAuditLogs)
    .where(and(...conditions))
    .orderBy(desc(accountAuditLogs.id))
    .limit(params.limit + 1);

  const hasMore = rows.length > params.limit;
  const items = hasMore ? rows.slice(0, params.limit) : rows;
  const nextCursor = hasMore ? items[items.length - 1]?.id ?? null : null;

  return { items, nextCursor };
}
