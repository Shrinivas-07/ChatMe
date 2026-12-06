import {
  USERNAME_CHANGE_COOLDOWN_DAYS,
  type OnboardingInput,
  type UpdateProfileInput,
  type UserPublicProfileDTO,
  type UserSettingsInput,
  normalizeUsername,
} from '@chatme/shared';
import { and, desc, eq, ilike, ne, or } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  userKeyBackups,
  userKeys,
  userRelationships,
  userSettings,
  usernameHistory,
  users,
} from '../db/schema.js';
import type { AuthUser } from '../middleware/auth.js';
import type { RequestMeta } from '../middleware/request-meta.js';
import { recordAuditLog } from './audit.service.js';

export function canSeeScopedField(
  scope: string,
  isSelf: boolean,
  isAcceptedContact: boolean,
): boolean {
  if (isSelf || scope === 'everyone') return true;
  if (scope === 'contacts') return isAcceptedContact;
  return false;
}

export async function checkUsernameAvailability(rawUsername: string) {
  const clean = normalizeUsername(rawUsername);
  const db = getDb();
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, clean))
    .limit(1);
  return { username: clean, available: !existing };
}

export async function getOwnAccountState(userId: string) {
  const db = getDb();
  const [profile] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!profile) return null;

  const [settings] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  const [keyBackup] = await db
    .select()
    .from(userKeyBackups)
    .where(eq(userKeyBackups.userId, userId))
    .limit(1);

  const [activeKey] = await db
    .select()
    .from(userKeys)
    .where(and(eq(userKeys.userId, userId), eq(userKeys.isActive, true)))
    .orderBy(desc(userKeys.createdAt))
    .limit(1);

  return {
    profile,
    settings: settings ?? null,
    keyBackup: keyBackup ?? null,
    activeKey: activeKey ?? null,
  };
}

export async function completeOnboarding(
  authUser: AuthUser,
  input: OnboardingInput,
  meta: RequestMeta,
) {
  const db = getDb();
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.id, authUser.id)).limit(1);
  if (existing.length > 0) {
    throw Object.assign(new Error('Account profile already onboarded'), { statusCode: 409 });
  }

  const [taken] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, input.username))
    .limit(1);
  if (taken) {
    throw Object.assign(new Error('Username is already taken'), { statusCode: 409 });
  }

  await db.transaction(async (tx) => {
    await tx.insert(users).values({
      id: authUser.id,
      email: authUser.email.toLowerCase(),
      emailVerifiedAt: authUser.emailVerified ? new Date() : null,
      username: input.username,
      displayName: input.displayName,
      bio: input.bio ?? '',
    });

    await tx.insert(userSettings).values({
      userId: authUser.id,
    });

    await tx.insert(userKeys).values({
      userId: authUser.id,
      deviceId: input.deviceId,
      publicIdentityKey: input.publicIdentityKey,
      fingerprintSha256: input.fingerprintSha256,
      isActive: true,
    });

    await tx.insert(userKeyBackups).values({
      userId: authUser.id,
      encryptedPrivateKey: input.keyBackup.encryptedPrivateKey,
      kdfSalt: input.keyBackup.kdfSalt,
      kdfIterations: input.keyBackup.kdfIterations,
      iv: input.keyBackup.iv,
      backupVersion: 1,
    });
  });

  await recordAuditLog({
    userId: authUser.id,
    eventType: 'account_created',
    targetType: 'user',
    targetId: authUser.id,
    changesSummary: { username: input.username, displayName: input.displayName },
    meta,
    sessionId: authUser.sessionId,
  });

  return getOwnAccountState(authUser.id);
}

export async function updateProfile(
  userId: string,
  input: UpdateProfileInput,
  meta: RequestMeta,
  sessionId?: string,
) {
  const db = getDb();
  const [before] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!before) throw Object.assign(new Error('User not found'), { statusCode: 404 });

  const patch: Partial<typeof users.$inferInsert> = {};
  const changedFields: string[] = [];

  if (input.displayName !== undefined && input.displayName !== before.displayName) {
    patch.displayName = input.displayName;
    changedFields.push('displayName');
  }
  if (input.bio !== undefined && input.bio !== before.bio) {
    patch.bio = input.bio;
    changedFields.push('bio');
  }
  if (input.statusText !== undefined && input.statusText !== before.statusText) {
    patch.statusText = input.statusText;
    changedFields.push('statusText');
  }
  if (input.statusEmoji !== undefined && input.statusEmoji !== before.statusEmoji) {
    patch.statusEmoji = input.statusEmoji;
    changedFields.push('statusEmoji');
  }
  if (input.avatarUrl !== undefined && input.avatarUrl !== before.avatarUrl) {
    patch.avatarUrl = input.avatarUrl;
    changedFields.push('avatarUrl');
  }

  if (changedFields.length === 0) return before;

  const [updated] = await db.update(users).set(patch).where(eq(users.id, userId)).returning();

  await recordAuditLog({
    userId,
    eventType: 'profile_updated',
    targetType: 'user',
    targetId: userId,
    changesSummary: { fields: changedFields },
    meta,
    sessionId,
  });

  return updated;
}

export async function changeUsername(
  userId: string,
  newUsername: string,
  meta: RequestMeta,
  sessionId?: string,
) {
  const db = getDb();
  const [current] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!current) throw Object.assign(new Error('User not found'), { statusCode: 404 });

  if (current.username === newUsername) {
    return current;
  }

  const [latestHistory] = await db
    .select()
    .from(usernameHistory)
    .where(eq(usernameHistory.userId, userId))
    .orderBy(desc(usernameHistory.changedAt))
    .limit(1);

  if (latestHistory && latestHistory.cooldownUntil > new Date()) {
    throw Object.assign(
      new Error(
        `Username can be changed once every ${USERNAME_CHANGE_COOLDOWN_DAYS} days. Next eligible date: ${latestHistory.cooldownUntil.toISOString()}`,
      ),
      { statusCode: 429 },
    );
  }

  const [collision] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, newUsername))
    .limit(1);

  if (collision) {
    throw Object.assign(new Error('Username is already taken'), { statusCode: 409 });
  }

  const cooldownUntil = new Date(Date.now() + USERNAME_CHANGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);

  const [updated] = await db.transaction(async (tx) => {
    const rows = await tx
      .update(users)
      .set({ username: newUsername })
      .where(eq(users.id, userId))
      .returning();

    await tx.insert(usernameHistory).values({
      userId,
      oldUsername: current.username,
      newUsername,
      cooldownUntil,
    });

    return rows;
  });

  await recordAuditLog({
    userId,
    eventType: 'username_changed',
    targetType: 'user',
    targetId: userId,
    changesSummary: { from: current.username, to: newUsername },
    meta,
    sessionId,
  });

  return updated;
}

export async function updateUserSettings(
  userId: string,
  input: UserSettingsInput,
  meta: RequestMeta,
  sessionId?: string,
) {
  const db = getDb();
  const [updated] = await db
    .update(userSettings)
    .set(input)
    .where(eq(userSettings.userId, userId))
    .returning();

  await recordAuditLog({
    userId,
    eventType: 'privacy_updated',
    targetType: 'user_settings',
    targetId: userId,
    changesSummary: { updatedKeys: Object.keys(input) },
    meta,
    sessionId,
  });

  return updated;
}

export async function getUsernameHistory(userId: string) {
  const db = getDb();
  return db
    .select()
    .from(usernameHistory)
    .where(eq(usernameHistory.userId, userId))
    .orderBy(desc(usernameHistory.changedAt))
    .limit(50);
}

export async function getFilteredProfile(
  viewerId: string,
  targetUserId: string,
  isOnline = false,
): Promise<UserPublicProfileDTO | null> {
  const db = getDb();
  const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  if (!target || target.accountStatus !== 'active') return null;

  const [settings] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, targetUserId))
    .limit(1);

  const [rel] = await db
    .select()
    .from(userRelationships)
    .where(
      or(
        and(eq(userRelationships.userId, viewerId), eq(userRelationships.targetUserId, targetUserId)),
        and(eq(userRelationships.userId, targetUserId), eq(userRelationships.targetUserId, viewerId)),
      ),
    )
    .limit(1);

  const isSelf = viewerId === targetUserId;
  const isContact = rel?.status === 'accepted';
  const [activeKey] = await db
    .select()
    .from(userKeys)
    .where(and(eq(userKeys.userId, targetUserId), eq(userKeys.isActive, true)))
    .orderBy(desc(userKeys.createdAt))
    .limit(1);

  return {
    id: target.id,
    username: target.username,
    displayName: target.displayName,
    avatarUrl: canSeeScopedField(settings?.profilePhotoVisibility ?? 'everyone', isSelf, isContact)
      ? target.avatarUrl
      : null,
    bio: canSeeScopedField(settings?.bioVisibility ?? 'everyone', isSelf, isContact)
      ? target.bio
      : null,
    statusText: target.statusText,
    statusEmoji: target.statusEmoji,
    lastSeenAt: canSeeScopedField(settings?.lastSeenVisibility ?? 'everyone', isSelf, isContact)
      ? target.lastSeenAt?.toISOString() ?? null
      : null,
    isOnline: canSeeScopedField(settings?.lastSeenVisibility ?? 'everyone', isSelf, isContact)
      ? isOnline
      : false,
    publicIdentityKey: activeKey?.publicIdentityKey ?? null,
    fingerprintSha256: activeKey?.fingerprintSha256 ?? null,
  };
}

export async function searchUsersByUsername(viewerId: string, rawQuery: string) {
  const clean = normalizeUsername(rawQuery);
  if (clean.length < 2) return [];

  const db = getDb();
  const rows = await db
    .select({
      user: users,
      settings: userSettings,
    })
    .from(users)
    .leftJoin(userSettings, eq(users.id, userSettings.userId))
    .where(
      and(
        ne(users.id, viewerId),
        eq(users.accountStatus, 'active'),
        or(ilike(users.username, `${clean}%`), ilike(users.username, `%${clean}%`)),
      ),
    )
    .limit(20);

  // Filter out blocked users and non-searchable accounts
  const blocks = await db
    .select()
    .from(userRelationships)
    .where(
      and(
        eq(userRelationships.status, 'blocked'),
        or(eq(userRelationships.userId, viewerId), eq(userRelationships.targetUserId, viewerId)),
      ),
    );

  const blockedSet = new Set<string>();
  for (const b of blocks) {
    blockedSet.add(b.userId === viewerId ? b.targetUserId : b.userId);
  }

  const results: UserPublicProfileDTO[] = [];
  for (const r of rows) {
    if (blockedSet.has(r.user.id)) continue;
    if (r.settings && !r.settings.usernameSearchable) continue;
    const filtered = await getFilteredProfile(viewerId, r.user.id);
    if (filtered) results.push(filtered);
  }
  return results;
}

export async function manageRelationship(params: {
  userId: string;
  targetUserId: string;
  action: 'request' | 'accept' | 'decline' | 'block' | 'unblock' | 'nickname';
  customNickname?: string | null;
  meta: RequestMeta;
  sessionId?: string;
}) {
  if (params.userId === params.targetUserId) {
    throw Object.assign(new Error('Cannot target yourself'), { statusCode: 400 });
  }
  const db = getDb();

  if (params.action === 'block') {
    await db
      .insert(userRelationships)
      .values({
        userId: params.userId,
        targetUserId: params.targetUserId,
        status: 'blocked',
        requestedBy: params.userId,
      })
      .onConflictDoUpdate({
        target: [userRelationships.userId, userRelationships.targetUserId],
        set: { status: 'blocked', updatedAt: new Date() },
      });

    await recordAuditLog({
      userId: params.userId,
      eventType: 'user_blocked',
      targetType: 'user',
      targetId: params.targetUserId,
      meta: params.meta,
      sessionId: params.sessionId,
    });
    return { status: 'blocked' };
  }

  if (params.action === 'unblock') {
    await db
      .delete(userRelationships)
      .where(
        and(
          eq(userRelationships.userId, params.userId),
          eq(userRelationships.targetUserId, params.targetUserId),
          eq(userRelationships.status, 'blocked'),
        ),
      );
    await recordAuditLog({
      userId: params.userId,
      eventType: 'user_unblocked',
      targetType: 'user',
      targetId: params.targetUserId,
      meta: params.meta,
      sessionId: params.sessionId,
    });
    return { status: 'none' };
  }

  if (params.action === 'accept') {
    await db
      .insert(userRelationships)
      .values({
        userId: params.userId,
        targetUserId: params.targetUserId,
        status: 'accepted',
        requestedBy: params.targetUserId,
      })
      .onConflictDoUpdate({
        target: [userRelationships.userId, userRelationships.targetUserId],
        set: { status: 'accepted', updatedAt: new Date() },
      });

    await db
      .insert(userRelationships)
      .values({
        userId: params.targetUserId,
        targetUserId: params.userId,
        status: 'accepted',
        requestedBy: params.targetUserId,
      })
      .onConflictDoUpdate({
        target: [userRelationships.userId, userRelationships.targetUserId],
        set: { status: 'accepted', updatedAt: new Date() },
      });

    return { status: 'accepted' };
  }

  if (params.action === 'decline') {
    await db
      .delete(userRelationships)
      .where(
        or(
          and(
            eq(userRelationships.userId, params.userId),
            eq(userRelationships.targetUserId, params.targetUserId),
          ),
          and(
            eq(userRelationships.userId, params.targetUserId),
            eq(userRelationships.targetUserId, params.userId),
          ),
        ),
      );
    return { status: 'none' };
  }

  if (params.action === 'nickname') {
    await db
      .update(userRelationships)
      .set({ customNickname: params.customNickname ?? null })
      .where(
        and(
          eq(userRelationships.userId, params.userId),
          eq(userRelationships.targetUserId, params.targetUserId),
        ),
      );
    return { status: 'updated' };
  }

  // request
  await db
    .insert(userRelationships)
    .values({
      userId: params.userId,
      targetUserId: params.targetUserId,
      status: 'pending',
      requestedBy: params.userId,
    })
    .onConflictDoNothing();

  return { status: 'pending' };
}

export async function listRelationships(userId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(userRelationships)
    .where(or(eq(userRelationships.userId, userId), eq(userRelationships.targetUserId, userId)));

  const items = [];
  for (const row of rows) {
    if (row.userId !== userId && row.status === 'blocked') continue;
    const peerId = row.userId === userId ? row.targetUserId : row.userId;
    const profile = await getFilteredProfile(userId, peerId);
    if (!profile) continue;
    items.push({
      id: row.id,
      status: row.status,
      requestedBy: row.requestedBy,
      customNickname: row.userId === userId ? row.customNickname : null,
      peer: profile,
    });
  }
  return items;
}
