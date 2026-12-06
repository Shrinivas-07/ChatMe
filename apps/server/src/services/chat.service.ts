import {
  MAX_PINNED_CHATS,
  type ChatThemeDTO,
  type EncryptedAttachmentDTO,
  type MessageDTO,
  type MessageReactionDTO,
  type SendMessageInput,
  type StartDmInput,
  buildDmPairCanonical,
  isMessageEditable,
} from '@chatme/shared';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne, or, sql } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  attachments,
  chatThemes,
  conversationKeyEnvelopes,
  conversationMembers,
  conversations,
  messageReactions,
  messageUserStates,
  messages,
  userRelationships,
  userSettings,
} from '../db/schema.js';
import { hashTokenSha256 } from '../middleware/request-meta.js';
import { toThemeDto } from './theme.service.js';
import { getFilteredProfile } from './users.service.js';

async function hydrateMessages(
  rows: (typeof messages.$inferSelect)[],
  viewerId: string,
  otherMemberReadSeq = 0,
  otherMemberDeliveredSeq = 0,
  canShowReadReceipts = true,
): Promise<MessageDTO[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const messageIds = rows.map((r) => r.id);

  const [reactionRows, attachmentRows, stateRows] = await Promise.all([
    db.select().from(messageReactions).where(inArray(messageReactions.messageId, messageIds)),
    db.select().from(attachments).where(inArray(attachments.messageId, messageIds)),
    db
      .select()
      .from(messageUserStates)
      .where(
        and(inArray(messageUserStates.messageId, messageIds), eq(messageUserStates.userId, viewerId)),
      ),
  ]);

  const reactionsByMsg = new Map<string, MessageReactionDTO[]>();
  for (const r of reactionRows) {
    const arr = reactionsByMsg.get(r.messageId) ?? [];
    arr.push({ userId: r.userId, emoji: r.emoji, createdAt: r.createdAt.toISOString() });
    reactionsByMsg.set(r.messageId, arr);
  }

  const attachmentsByMsg = new Map<string, EncryptedAttachmentDTO[]>();
  for (const a of attachmentRows) {
    const arr = attachmentsByMsg.get(a.messageId) ?? [];
    arr.push({
      id: a.id,
      storageBucket: a.storageBucket,
      storagePath: a.storagePath,
      encryptedMetadata: a.encryptedMetadata,
      metadataIv: a.metadataIv,
      sizeBytes: a.sizeBytes,
      sha256Checksum: a.sha256Checksum,
    });
    attachmentsByMsg.set(a.messageId, arr);
  }

  const stateByMsg = new Map<string, typeof messageUserStates.$inferSelect>();
  for (const s of stateRows) {
    stateByMsg.set(s.messageId, s);
  }

  const result: MessageDTO[] = [];
  for (const row of rows) {
    const state = stateByMsg.get(row.id);
    if (state?.deletedForMeAt) continue;

    const isOwn = row.senderId === viewerId;
    const isDelivered = isOwn && otherMemberDeliveredSeq >= row.seqNum;
    const isRead = isOwn && canShowReadReceipts && otherMemberReadSeq >= row.seqNum;

    result.push({
      id: row.id,
      conversationId: row.conversationId,
      seqNum: row.seqNum,
      senderId: row.senderId,
      clientNonce: row.clientNonce,
      messageType: row.messageType as MessageDTO['messageType'],
      ciphertext: row.ciphertext,
      iv: row.iv,
      keyVersion: row.keyVersion,
      replyToMessageId: row.replyToMessageId,
      forwardedFromId: row.forwardedFromId,
      isEdited: row.isEdited,
      editedAt: row.editedAt?.toISOString() ?? null,
      deletedForEveryoneAt: row.deletedForEveryoneAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      deliveredToAllAt: isDelivered ? row.createdAt.toISOString() : null,
      readByOtherAt: isRead ? row.createdAt.toISOString() : null,
      isStarred: state?.isStarred ?? false,
      reactions: reactionsByMsg.get(row.id) ?? [],
      attachments: attachmentsByMsg.get(row.id) ?? [],
    });
  }

  return result;
}

async function getPeerReceiptInfo(conversationId: string, viewerId: string) {
  const db = getDb();
  const members = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));

  const self = members.find((m) => m.userId === viewerId);
  const peers = members.filter((m) => m.userId !== viewerId);

  const [selfSettings] = await db
    .select({ readReceiptsEnabled: userSettings.readReceiptsEnabled })
    .from(userSettings)
    .where(eq(userSettings.userId, viewerId))
    .limit(1);

  let canShowReadReceipts = selfSettings?.readReceiptsEnabled ?? true;
  if (canShowReadReceipts && peers.length > 0) {
    const peerSettings = await db
      .select({ readReceiptsEnabled: userSettings.readReceiptsEnabled })
      .from(userSettings)
      .where(inArray(userSettings.userId, peers.map((p) => p.userId)));
    if (peerSettings.some((ps) => !ps.readReceiptsEnabled)) {
      canShowReadReceipts = false;
    }
  }

  const maxDeliveredSeq =
    peers.length > 0 ? Math.min(...peers.map((p) => p.lastDeliveredSeq)) : 0;
  const maxReadSeq = peers.length > 0 ? Math.min(...peers.map((p) => p.lastReadSeq)) : 0;

  return {
    self,
    peers,
    maxDeliveredSeq,
    maxReadSeq,
    canShowReadReceipts,
  };
}

export async function startOrGetDm(userId: string, input: StartDmInput) {
  if (userId === input.targetUserId) {
    throw Object.assign(new Error('Cannot start DM with yourself'), { statusCode: 400 });
  }
  const db = getDb();
  const pairHash = hashTokenSha256(buildDmPairCanonical(userId, input.targetUserId));

  // Check blocking in either direction
  const blocks = await db
    .select()
    .from(userRelationships)
    .where(
      and(
        eq(userRelationships.status, 'blocked'),
        or(
          and(eq(userRelationships.userId, userId), eq(userRelationships.targetUserId, input.targetUserId)),
          and(eq(userRelationships.userId, input.targetUserId), eq(userRelationships.targetUserId, userId)),
        ),
      ),
    );
  if (blocks.length > 0) {
    throw Object.assign(new Error('Messaging unavailable due to block settings'), { statusCode: 403 });
  }

  const [existing] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.dmPairHash, pairHash))
    .limit(1);

  if (existing) {
    // Ensure key envelopes exist if missing
    for (const envItem of input.envelopes) {
      await db
        .insert(conversationKeyEnvelopes)
        .values({
          conversationId: existing.id,
          userId: envItem.userId,
          keyVersion: envItem.keyVersion,
          wrappedRoomKey: envItem.wrappedRoomKey,
          senderPublicKey: envItem.senderPublicKey,
        })
        .onConflictDoNothing();
    }
    return { conversationId: existing.id, created: false };
  }

  const [targetSettings] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, input.targetUserId))
    .limit(1);

  const [rel] = await db
    .select()
    .from(userRelationships)
    .where(
      and(
        eq(userRelationships.userId, input.targetUserId),
        eq(userRelationships.targetUserId, userId),
        eq(userRelationships.status, 'accepted'),
      ),
    )
    .limit(1);

  const isAcceptedContact = Boolean(rel);
  const policy = targetSettings?.messageRequestPolicy ?? 'request_approval';

  if (policy === 'contacts_only' && !isAcceptedContact) {
    throw Object.assign(new Error('This user only accepts messages from contacts'), {
      statusCode: 403,
    });
  }

  const targetMemberStatus =
    policy === 'request_approval' && !isAcceptedContact ? 'request' : 'active';

  const conversationId = await db.transaction(async (tx) => {
    const [conv] = await tx
      .insert(conversations)
      .values({
        type: 'dm',
        dmPairHash: pairHash,
        createdBy: userId,
      })
      .returning();

    await tx.insert(conversationMembers).values([
      {
        conversationId: conv!.id,
        userId,
        role: 'member',
        memberStatus: 'active',
      },
      {
        conversationId: conv!.id,
        userId: input.targetUserId,
        role: 'member',
        memberStatus: targetMemberStatus,
      },
    ]);

    for (const envItem of input.envelopes) {
      await tx.insert(conversationKeyEnvelopes).values({
        conversationId: conv!.id,
        userId: envItem.userId,
        keyVersion: envItem.keyVersion,
        wrappedRoomKey: envItem.wrappedRoomKey,
        senderPublicKey: envItem.senderPublicKey,
      });
    }

    return conv!.id;
  });

  return { conversationId, created: true };
}

export async function listConversationsForUser(
  userId: string,
  onlineUserIds: Set<string>,
) {
  const db = getDb();
  const memberships = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.userId, userId),
        inArray(conversationMembers.memberStatus, ['active', 'request']),
      ),
    );

  if (memberships.length === 0) return [];

  const convIds = memberships.map((m) => m.conversationId);
  const [convRows, allMembers, keyEnvelopes, allThemes] = await Promise.all([
    db.select().from(conversations).where(inArray(conversations.id, convIds)),
    db.select().from(conversationMembers).where(inArray(conversationMembers.conversationId, convIds)),
    db
      .select()
      .from(conversationKeyEnvelopes)
      .where(
        and(
          inArray(conversationKeyEnvelopes.conversationId, convIds),
          eq(conversationKeyEnvelopes.userId, userId),
        ),
      ),
    db
      .select()
      .from(chatThemes)
      .where(
        or(
          eq(chatThemes.isPreset, true),
          eq(chatThemes.ownerUserId, userId),
          inArray(
            chatThemes.id,
            memberships.map((m) => m.customThemeId).filter((id): id is string => Boolean(id)),
          ),
        ),
      ),
  ]);

  const themeMap = new Map<string, ChatThemeDTO>();
  for (const t of allThemes) themeMap.set(t.id, toThemeDto(t));

  const lastMsgIds = convRows
    .map((c) => c.lastMessageId)
    .filter((id): id is string => Boolean(id));
  const lastMsgs =
    lastMsgIds.length > 0
      ? await db.select().from(messages).where(inArray(messages.id, lastMsgIds))
      : [];
  const lastMsgMap = new Map(lastMsgs.map((m) => [m.id, m]));

  const result = [];
  for (const m of memberships) {
    const conv = convRows.find((c) => c.id === m.conversationId);
    if (!conv) continue;

    const peerMember = allMembers.find(
      (other) => other.conversationId === conv.id && other.userId !== userId,
    );
    const peerProfile = peerMember
      ? await getFilteredProfile(userId, peerMember.userId, onlineUserIds.has(peerMember.userId))
      : null;

    const envelope = keyEnvelopes
      .filter((e) => e.conversationId === conv.id)
      .sort((a, b) => b.keyVersion - a.keyVersion)[0];

    const rawLastMsg = conv.lastMessageId ? lastMsgMap.get(conv.lastMessageId) : undefined;
    const lastMessageVisible =
      rawLastMsg && rawLastMsg.seqNum > m.clearedBeforeSeq ? rawLastMsg : null;

    result.push({
      id: conv.id,
      type: conv.type,
      title: conv.title,
      memberStatus: m.memberStatus,
      unreadCount: m.unreadCount,
      isPinned: m.isPinned,
      pinnedAt: m.pinnedAt?.toISOString() ?? null,
      isArchived: m.isArchived,
      isMuted: m.isMuted,
      muteUntil: m.muteUntil?.toISOString() ?? null,
      lastDeliveredSeq: m.lastDeliveredSeq,
      lastReadSeq: m.lastReadSeq,
      peerLastDeliveredSeq: peerMember?.lastDeliveredSeq ?? 0,
      peerLastReadSeq: peerMember?.lastReadSeq ?? 0,
      clearedBeforeSeq: m.clearedBeforeSeq,
      customTheme: m.customThemeId ? themeMap.get(m.customThemeId) ?? null : null,
      customThemeOverrides: m.customThemeOverrides,
      keyEnvelope: envelope ?? null,
      peer: peerProfile,
      lastMessage: lastMessageVisible
        ? {
            id: lastMessageVisible.id,
            seqNum: lastMessageVisible.seqNum,
            senderId: lastMessageVisible.senderId,
            messageType: lastMessageVisible.messageType,
            ciphertext: lastMessageVisible.ciphertext,
            iv: lastMessageVisible.iv,
            keyVersion: lastMessageVisible.keyVersion,
            deletedForEveryoneAt: lastMessageVisible.deletedForEveryoneAt?.toISOString() ?? null,
            createdAt: lastMessageVisible.createdAt.toISOString(),
          }
        : null,
      lastMessageAt: conv.lastMessageAt?.toISOString() ?? conv.createdAt.toISOString(),
    });
  }

  result.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt);
  });

  return result;
}

export async function getConversationMessages(params: {
  userId: string;
  conversationId: string;
  beforeSeq?: number;
  afterSeq?: number;
  limit: number;
}) {
  const db = getDb();
  const { self, maxDeliveredSeq, maxReadSeq, canShowReadReceipts } = await getPeerReceiptInfo(
    params.conversationId,
    params.userId,
  );
  if (!self) {
    throw Object.assign(new Error('Conversation not accessible'), { statusCode: 403 });
  }

  const baseConditions = [
    eq(messages.conversationId, params.conversationId),
    gt(messages.seqNum, self.clearedBeforeSeq),
  ];

  let rows: (typeof messages.$inferSelect)[] = [];
  let hasOlder = false;
  let hasNewer = false;

  if (params.afterSeq !== undefined) {
    const raw = await db
      .select()
      .from(messages)
      .where(and(...baseConditions, gt(messages.seqNum, params.afterSeq)))
      .orderBy(asc(messages.seqNum))
      .limit(params.limit + 1);

    hasNewer = raw.length > params.limit;
    rows = hasNewer ? raw.slice(0, params.limit) : raw;
    hasOlder = params.afterSeq > self.clearedBeforeSeq;
  } else {
    const conditions = [...baseConditions];
    if (params.beforeSeq !== undefined) {
      conditions.push(lt(messages.seqNum, params.beforeSeq));
    }

    const raw = await db
      .select()
      .from(messages)
      .where(and(...conditions))
      .orderBy(desc(messages.seqNum))
      .limit(params.limit + 1);

    hasOlder = raw.length > params.limit;
    const sliced = hasOlder ? raw.slice(0, params.limit) : raw;
    rows = sliced.reverse();

    if (params.beforeSeq !== undefined && rows.length > 0) {
      const [newerExists] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, params.conversationId),
            gt(messages.seqNum, rows[rows.length - 1]!.seqNum),
          ),
        )
        .limit(1);
      hasNewer = Boolean(newerExists);
    }
  }

  const hydrated = await hydrateMessages(
    rows,
    params.userId,
    maxReadSeq,
    maxDeliveredSeq,
    canShowReadReceipts,
  );

  return {
    messages: hydrated,
    hasOlder,
    hasNewer,
  };
}

export async function jumpToDateMessages(params: {
  userId: string;
  conversationId: string;
  date: string;
  tzOffsetMinutes: number;
  limit?: number;
}) {
  const db = getDb();
  const limit = params.limit ?? 40;
  const { self, maxDeliveredSeq, maxReadSeq, canShowReadReceipts } = await getPeerReceiptInfo(
    params.conversationId,
    params.userId,
  );
  if (!self) {
    throw Object.assign(new Error('Conversation not accessible'), { statusCode: 403 });
  }

  // Convert local YYYY-MM-DD 00:00:00 into UTC
  const [y, m, d] = params.date.split('-').map(Number);
  const utcMidnightMs = Date.UTC(y!, m! - 1, d!, 0, 0, 0) + params.tzOffsetMinutes * 60_000;
  const targetStart = new Date(utcMidnightMs);

  const [anchor] = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, params.conversationId),
        gt(messages.seqNum, self.clearedBeforeSeq),
        gte(messages.createdAt, targetStart),
      ),
    )
    .orderBy(asc(messages.seqNum))
    .limit(1);

  if (!anchor) {
    // Fall back to latest slice if target date is after latest message
    return getConversationMessages({
      userId: params.userId,
      conversationId: params.conversationId,
      limit,
    });
  }

  const half = Math.floor(limit / 2);
  const [olderSlice, newerSlice] = await Promise.all([
    db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, params.conversationId),
          gt(messages.seqNum, self.clearedBeforeSeq),
          lt(messages.seqNum, anchor.seqNum),
        ),
      )
      .orderBy(desc(messages.seqNum))
      .limit(half + 1),
    db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, params.conversationId),
          gte(messages.seqNum, anchor.seqNum),
        ),
      )
      .orderBy(asc(messages.seqNum))
      .limit(half + 1),
  ]);

  const hasOlder = olderSlice.length > half;
  const hasNewer = newerSlice.length > half;

  const combined = [
    ...(hasOlder ? olderSlice.slice(0, half) : olderSlice).reverse(),
    ...(hasNewer ? newerSlice.slice(0, half) : newerSlice),
  ];

  const hydrated = await hydrateMessages(
    combined,
    params.userId,
    maxReadSeq,
    maxDeliveredSeq,
    canShowReadReceipts,
  );

  return {
    messages: hydrated,
    anchorMessageId: anchor.id,
    hasOlder,
    hasNewer,
  };
}

export async function persistMessage(senderId: string, input: SendMessageInput) {
  const db = getDb();

  // Idempotency check by (senderId, clientNonce)
  const [existing] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.senderId, senderId), eq(messages.clientNonce, input.clientNonce)))
    .limit(1);

  if (existing) {
    const [dto] = await hydrateMessages([existing], senderId);
    const members = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, input.conversationId));
    return { message: dto!, memberIds: members.map((m) => m.userId), deduplicated: true };
  }

  const members = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, input.conversationId));

  const senderMember = members.find((m) => m.userId === senderId);
  if (!senderMember || senderMember.memberStatus === 'left' || senderMember.memberStatus === 'removed') {
    throw Object.assign(new Error('You cannot send messages to this conversation'), { statusCode: 403 });
  }

  // Check block list in DM
  const otherMembers = members.filter((m) => m.userId !== senderId);
  if (otherMembers.length === 1) {
    const peerId = otherMembers[0]!.userId;
    const [blockRow] = await db
      .select({ id: userRelationships.id })
      .from(userRelationships)
      .where(
        and(
          eq(userRelationships.status, 'blocked'),
          or(
            and(eq(userRelationships.userId, senderId), eq(userRelationships.targetUserId, peerId)),
            and(eq(userRelationships.userId, peerId), eq(userRelationships.targetUserId, senderId)),
          ),
        ),
      )
      .limit(1);
    if (blockRow) {
      throw Object.assign(new Error('Cannot send message because one user has blocked the other'), {
        statusCode: 403,
      });
    }
  }

  const inserted = await db.transaction(async (tx) => {
    // Atomically increment sequence counter
    const [convUpdated] = await tx
      .update(conversations)
      .set({
        messageSeqCounter: sql`${conversations.messageSeqCounter} + 1`,
      })
      .where(eq(conversations.id, input.conversationId))
      .returning({ seq: conversations.messageSeqCounter });

    const seqNum = convUpdated!.seq;

    const [msg] = await tx
      .insert(messages)
      .values({
        conversationId: input.conversationId,
        seqNum,
        senderId,
        clientNonce: input.clientNonce,
        messageType: input.messageType,
        ciphertext: input.ciphertext,
        iv: input.iv,
        keyVersion: input.keyVersion,
        replyToMessageId: input.replyToMessageId ?? null,
        forwardedFromId: input.forwardedFromId ?? null,
      })
      .returning();

    if (input.attachments && input.attachments.length > 0) {
      await tx.insert(attachments).values(
        input.attachments.map((att) => ({
          messageId: msg!.id,
          uploaderId: senderId,
          storageBucket: att.storageBucket,
          storagePath: att.storagePath,
          encryptedMetadata: att.encryptedMetadata,
          metadataIv: att.metadataIv,
          sizeBytes: att.sizeBytes,
          sha256Checksum: att.sha256Checksum,
        })),
      );
    }

    await tx
      .update(conversations)
      .set({
        lastMessageId: msg!.id,
        lastMessageAt: msg!.createdAt,
      })
      .where(eq(conversations.id, input.conversationId));

    // Sender has implicitly delivered & read up to seqNum; recipients increment unreadCount
    await tx
      .update(conversationMembers)
      .set({
        lastDeliveredSeq: seqNum,
        lastReadSeq: seqNum,
        unreadCount: 0,
      })
      .where(
        and(
          eq(conversationMembers.conversationId, input.conversationId),
          eq(conversationMembers.userId, senderId),
        ),
      );

    await tx
      .update(conversationMembers)
      .set({
        unreadCount: sql`${conversationMembers.unreadCount} + 1`,
        isArchived: false,
      })
      .where(
        and(
          eq(conversationMembers.conversationId, input.conversationId),
          ne(conversationMembers.userId, senderId),
        ),
      );

    return msg!;
  });

  const [dto] = await hydrateMessages([inserted], senderId);
  return {
    message: dto!,
    memberIds: members.map((m) => m.userId),
    deduplicated: false,
  };
}

export async function markDelivered(userId: string, conversationId: string, upToSeq: number) {
  const db = getDb();
  const [updated] = await db
    .update(conversationMembers)
    .set({
      lastDeliveredSeq: sql`GREATEST(${conversationMembers.lastDeliveredSeq}, ${upToSeq})`,
    })
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId),
      ),
    )
    .returning();
  return updated;
}

export async function markRead(userId: string, conversationId: string, upToSeq: number) {
  const db = getDb();
  const [conv] = await db
    .select({ seq: conversations.messageSeqCounter })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);

  const maxSeq = conv?.seq ?? upToSeq;
  const effectiveSeq = Math.min(upToSeq, maxSeq);
  const remainingUnread = Math.max(0, maxSeq - effectiveSeq);

  await db
    .update(conversationMembers)
    .set({
      lastDeliveredSeq: sql`GREATEST(${conversationMembers.lastDeliveredSeq}, ${effectiveSeq})`,
      lastReadSeq: sql`GREATEST(${conversationMembers.lastReadSeq}, ${effectiveSeq})`,
      unreadCount: remainingUnread,
    })
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId),
      ),
    );

  const info = await getPeerReceiptInfo(conversationId, userId);
  return {
    canBroadcastReadReceipt: info.canShowReadReceipts,
    peerIds: info.peers.map((p) => p.userId),
    effectiveSeq,
  };
}

export async function editMessage(
  userId: string,
  messageId: string,
  ciphertext: string,
  iv: string,
) {
  const db = getDb();
  const [msg] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!msg) throw Object.assign(new Error('Message not found'), { statusCode: 404 });
  if (msg.senderId !== userId) throw Object.assign(new Error('Not your message'), { statusCode: 403 });
  if (msg.deletedForEveryoneAt) {
    throw Object.assign(new Error('Cannot edit a deleted message'), { statusCode: 400 });
  }
  if (!isMessageEditable(msg.createdAt.toISOString())) {
    throw Object.assign(new Error('Edit window (15 minutes) has expired'), { statusCode: 400 });
  }

  const [updated] = await db
    .update(messages)
    .set({ ciphertext, iv, isEdited: true, editedAt: new Date() })
    .where(eq(messages.id, messageId))
    .returning();

  return updated!;
}

export async function deleteMessage(
  userId: string,
  messageId: string,
  scope: 'for_me' | 'for_everyone',
) {
  const db = getDb();
  const [msg] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!msg) throw Object.assign(new Error('Message not found'), { statusCode: 404 });

  const [member] = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, msg.conversationId),
        eq(conversationMembers.userId, userId),
      ),
    )
    .limit(1);
  if (!member) throw Object.assign(new Error('Forbidden'), { statusCode: 403 });

  if (scope === 'for_me') {
    await db
      .insert(messageUserStates)
      .values({ messageId, userId, deletedForMeAt: new Date() })
      .onConflictDoUpdate({
        target: [messageUserStates.messageId, messageUserStates.userId],
        set: { deletedForMeAt: new Date() },
      });
    return { scope, conversationId: msg.conversationId, deletedAt: new Date().toISOString() };
  }

  if (msg.senderId !== userId) {
    throw Object.assign(new Error('Only sender can delete for everyone'), { statusCode: 403 });
  }

  const now = new Date();
  await db
    .update(messages)
    .set({
      deletedForEveryoneAt: now,
      ciphertext: '__DELETED__',
      iv: '000000000000',
    })
    .where(eq(messages.id, messageId));

  return { scope, conversationId: msg.conversationId, deletedAt: now.toISOString() };
}

export async function toggleReaction(userId: string, messageId: string, emoji: string) {
  const db = getDb();
  const [msg] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!msg) throw Object.assign(new Error('Message not found'), { statusCode: 404 });

  const [existing] = await db
    .select()
    .from(messageReactions)
    .where(
      and(
        eq(messageReactions.messageId, messageId),
        eq(messageReactions.userId, userId),
        eq(messageReactions.emoji, emoji),
      ),
    )
    .limit(1);

  if (existing) {
    await db
      .delete(messageReactions)
      .where(
        and(
          eq(messageReactions.messageId, messageId),
          eq(messageReactions.userId, userId),
          eq(messageReactions.emoji, emoji),
        ),
      );
    return { conversationId: msg.conversationId, action: 'remove' as const };
  }

  await db.insert(messageReactions).values({ messageId, userId, emoji });
  return { conversationId: msg.conversationId, action: 'add' as const };
}

export async function toggleStar(userId: string, messageId: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(messageUserStates)
    .where(and(eq(messageUserStates.messageId, messageId), eq(messageUserStates.userId, userId)))
    .limit(1);

  const nextVal = !(existing?.isStarred ?? false);
  await db
    .insert(messageUserStates)
    .values({
      messageId,
      userId,
      isStarred: nextVal,
      starredAt: nextVal ? new Date() : null,
    })
    .onConflictDoUpdate({
      target: [messageUserStates.messageId, messageUserStates.userId],
      set: { isStarred: nextVal, starredAt: nextVal ? new Date() : null },
    });

  return { isStarred: nextVal };
}

export async function getStarredMessages(userId: string) {
  const db = getDb();
  const rows = await db
    .select({ msg: messages })
    .from(messageUserStates)
    .innerJoin(messages, eq(messageUserStates.messageId, messages.id))
    .where(and(eq(messageUserStates.userId, userId), eq(messageUserStates.isStarred, true)))
    .orderBy(desc(messageUserStates.starredAt))
    .limit(100);

  return hydrateMessages(
    rows.map((r) => r.msg),
    userId,
  );
}

export async function clearChatForUser(userId: string, conversationId: string) {
  const db = getDb();
  const [conv] = await db
    .select({ seq: conversations.messageSeqCounter })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);

  if (!conv) throw Object.assign(new Error('Conversation not found'), { statusCode: 404 });

  await db
    .update(conversationMembers)
    .set({
      clearedBeforeSeq: conv.seq,
      unreadCount: 0,
      lastReadSeq: conv.seq,
    })
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId),
      ),
    );

  return { clearedBeforeSeq: conv.seq };
}

export async function acceptMessageRequest(userId: string, conversationId: string) {
  const db = getDb();
  await db
    .update(conversationMembers)
    .set({ memberStatus: 'active' })
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId),
      ),
    );
  return { memberStatus: 'active' };
}

export async function updateConversationFlags(
  userId: string,
  conversationId: string,
  flags: {
    isPinned?: boolean;
    isArchived?: boolean;
    isMuted?: boolean;
    muteUntil?: string | null;
  },
) {
  const db = getDb();
  if (flags.isPinned === true) {
    const pinnedList = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.userId, userId),
          eq(conversationMembers.isPinned, true),
          ne(conversationMembers.conversationId, conversationId),
        ),
      );
    if (pinnedList.length >= MAX_PINNED_CHATS) {
      throw Object.assign(new Error(`You can pin at most ${MAX_PINNED_CHATS} chats`), {
        statusCode: 400,
      });
    }
  }

  const patch: Partial<typeof conversationMembers.$inferInsert> = {};
  if (flags.isPinned !== undefined) {
    patch.isPinned = flags.isPinned;
    patch.pinnedAt = flags.isPinned ? new Date() : null;
  }
  if (flags.isArchived !== undefined) patch.isArchived = flags.isArchived;
  if (flags.isMuted !== undefined) patch.isMuted = flags.isMuted;
  if (flags.muteUntil !== undefined) {
    patch.muteUntil = flags.muteUntil ? new Date(flags.muteUntil) : null;
  }

  await db
    .update(conversationMembers)
    .set(patch)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId),
      ),
    );

  return { ok: true };
}
