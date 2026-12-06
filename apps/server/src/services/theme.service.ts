import type { ApplyChatThemeInput, ChatThemeDTO, CreateThemeInput } from '@chatme/shared';
import { and, eq, or } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { chatThemes, conversationMembers } from '../db/schema.js';
import type { RequestMeta } from '../middleware/request-meta.js';
import { recordAuditLog } from './audit.service.js';

export function toThemeDto(row: typeof chatThemes.$inferSelect): ChatThemeDTO {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    name: row.name,
    isPreset: row.isPreset,
    bgType: row.bgType as ChatThemeDTO['bgType'],
    bgValue: row.bgValue,
    bgBlur: row.bgBlur,
    bgOpacity: Number(row.bgOpacity),
    senderBubbleBg: row.senderBubbleBg,
    senderTextColor: row.senderTextColor,
    receiverBubbleBg: row.receiverBubbleBg,
    receiverTextColor: row.receiverTextColor,
    accentColor: row.accentColor,
    bubbleRadius: row.bubbleRadius,
    patternId: row.patternId,
  };
}

export async function listThemesForUser(userId: string): Promise<ChatThemeDTO[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(chatThemes)
    .where(or(eq(chatThemes.isPreset, true), eq(chatThemes.ownerUserId, userId)));
  return rows.map(toThemeDto);
}

export async function createCustomTheme(
  userId: string,
  input: CreateThemeInput,
  meta: RequestMeta,
  sessionId?: string,
): Promise<ChatThemeDTO> {
  const db = getDb();
  const [created] = await db
    .insert(chatThemes)
    .values({
      ownerUserId: userId,
      name: input.name,
      isPreset: false,
      bgType: input.bgType,
      bgValue: input.bgValue,
      bgBlur: input.bgBlur,
      bgOpacity: input.bgOpacity.toFixed(2),
      senderBubbleBg: input.senderBubbleBg,
      senderTextColor: input.senderTextColor,
      receiverBubbleBg: input.receiverBubbleBg,
      receiverTextColor: input.receiverTextColor,
      accentColor: input.accentColor,
      bubbleRadius: input.bubbleRadius,
      patternId: input.patternId ?? null,
    })
    .returning();

  await recordAuditLog({
    userId,
    eventType: 'theme_updated',
    targetType: 'chat_theme',
    targetId: created!.id,
    changesSummary: { action: 'created_custom_theme', name: input.name },
    meta,
    sessionId,
  });

  return toThemeDto(created!);
}

export async function deleteCustomTheme(userId: string, themeId: string): Promise<boolean> {
  const db = getDb();
  const [deleted] = await db
    .delete(chatThemes)
    .where(
      and(
        eq(chatThemes.id, themeId),
        eq(chatThemes.ownerUserId, userId),
        eq(chatThemes.isPreset, false),
      ),
    )
    .returning({ id: chatThemes.id });
  return Boolean(deleted);
}

export async function applyThemeToConversation(params: {
  userId: string;
  conversationId: string;
  input: ApplyChatThemeInput;
  meta: RequestMeta;
  sessionId?: string;
}): Promise<{ theme: ChatThemeDTO | null; syncedMemberIds: string[] }> {
  const db = getDb();
  const [membership] = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, params.conversationId),
        eq(conversationMembers.userId, params.userId),
      ),
    )
    .limit(1);

  if (!membership) {
    throw Object.assign(new Error('Not a member of this conversation'), { statusCode: 403 });
  }

  let themeRow: typeof chatThemes.$inferSelect | null = null;
  if (params.input.themeId) {
    const [found] = await db
      .select()
      .from(chatThemes)
      .where(
        and(
          eq(chatThemes.id, params.input.themeId),
          or(eq(chatThemes.isPreset, true), eq(chatThemes.ownerUserId, params.userId)),
        ),
      )
      .limit(1);
    if (!found) {
      throw Object.assign(new Error('Theme not found'), { statusCode: 404 });
    }
    themeRow = found;
  }

  const syncedMemberIds: string[] = [];

  if (params.input.syncForEveryone && themeRow) {
    // Only presets or cloned theme can be synced to all members
    let targetThemeId = themeRow.id;
    if (!themeRow.isPreset) {
      // Create a shared copy owned by null? Keep ownerUserId as acting user, or copy per member?
      // Better: create a clean snapshot row with ownerUserId = null, isPreset = false (shared room theme)
      const [sharedCopy] = await db
        .insert(chatThemes)
        .values({
          ownerUserId: null,
          name: themeRow.name,
          isPreset: false,
          bgType: themeRow.bgType,
          bgValue: themeRow.bgValue,
          bgBlur: themeRow.bgBlur,
          bgOpacity: themeRow.bgOpacity,
          senderBubbleBg: themeRow.senderBubbleBg,
          senderTextColor: themeRow.senderTextColor,
          receiverBubbleBg: themeRow.receiverBubbleBg,
          receiverTextColor: themeRow.receiverTextColor,
          accentColor: themeRow.accentColor,
          bubbleRadius: themeRow.bubbleRadius,
          patternId: themeRow.patternId,
        })
        .returning();
      if (sharedCopy) {
        targetThemeId = sharedCopy.id;
        themeRow = sharedCopy;
      }
    }

    const updatedMembers = await db
      .update(conversationMembers)
      .set({
        customThemeId: targetThemeId,
        customThemeOverrides: params.input.overrides ?? {},
      })
      .where(eq(conversationMembers.conversationId, params.conversationId))
      .returning({ userId: conversationMembers.userId });

    for (const m of updatedMembers) {
      syncedMemberIds.push(m.userId);
    }
  } else {
    await db
      .update(conversationMembers)
      .set({
        customThemeId: params.input.themeId,
        customThemeOverrides: params.input.overrides ?? {},
      })
      .where(
        and(
          eq(conversationMembers.conversationId, params.conversationId),
          eq(conversationMembers.userId, params.userId),
        ),
      );
    syncedMemberIds.push(params.userId);
  }

  await recordAuditLog({
    userId: params.userId,
    eventType: 'theme_updated',
    targetType: 'conversation',
    targetId: params.conversationId,
    changesSummary: {
      themeId: params.input.themeId,
      syncForEveryone: params.input.syncForEveryone,
    },
    meta: params.meta,
    sessionId: params.sessionId,
  });

  return {
    theme: themeRow ? toThemeDto(themeRow) : null,
    syncedMemberIds,
  };
}
