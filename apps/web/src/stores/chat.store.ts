import type { ChatThemeDTO, MessageDTO } from '@chatme/shared';
import { create } from 'zustand';
import { apiFetch } from '../lib/api';
import { decryptMessageText, encryptMessageText, unwrapRoomKeyFromPeer } from '../lib/crypto';
import { localDb, type CachedMessage } from '../lib/db';
import { getChatSocket } from '../lib/socket';
import type { ConversationSummary } from '../types/app';
import { useAuthStore } from './auth.store';

interface ChatState {
  conversations: ConversationSummary[];
  themes: ChatThemeDTO[];
  activeConversationId: string | null;
  socketConnected: boolean;
  typingByConversation: Record<string, string[]>;
  replyingTo: CachedMessage | null;
  editingMessage: CachedMessage | null;
  loadingConversations: boolean;

  setSocketConnected: (connected: boolean) => void;
  setActiveConversation: (id: string | null) => void;
  setReplyingTo: (msg: CachedMessage | null) => void;
  setEditingMessage: (msg: CachedMessage | null) => void;
  loadThemes: () => Promise<void>;
  loadConversations: () => Promise<void>;
  ensureRoomKey: (conv: ConversationSummary) => Promise<string | null>;
  decryptAndCacheMessages: (
    conversationId: string,
    dtos: MessageDTO[],
  ) => Promise<CachedMessage[]>;
  sendEncryptedMessage: (params: {
    conversationId: string;
    plaintext: string;
    messageType?: CachedMessage['messageType'];
    replyToMessageId?: string | null;
    attachments?: {
      storageBucket: string;
      storagePath: string;
      encryptedMetadata: string;
      metadataIv: string;
      sizeBytes: number;
      sha256Checksum: string;
    }[];
  }) => Promise<void>;
  flushOutbox: () => Promise<void>;
  handleIncomingMessage: (dto: MessageDTO) => Promise<void>;
  handleTypingUpdate: (conversationId: string, userId: string, isTyping: boolean) => void;
  handlePresenceUpdate: (userId: string, isOnline: boolean, lastSeenAt: string | null) => void;
  handleReceiptUpdate: (
    conversationId: string,
    kind: 'delivered' | 'read',
    upToSeq: number,
  ) => Promise<void>;
  applyThemeLocally: (conversationId: string, theme: ChatThemeDTO | null) => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  themes: [],
  activeConversationId: null,
  socketConnected: false,
  typingByConversation: {},
  replyingTo: null,
  editingMessage: null,
  loadingConversations: false,

  setSocketConnected: (connected) => set({ socketConnected: connected }),

  setActiveConversation: (id) => {
    set({ activeConversationId: id, replyingTo: null, editingMessage: null });
    if (id) {
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, unreadCount: 0 } : c,
        ),
      }));
    }
  },

  setReplyingTo: (msg) => set({ replyingTo: msg, editingMessage: null }),
  setEditingMessage: (msg) => set({ editingMessage: msg, replyingTo: null }),

  loadThemes: async () => {
    const { themes } = await apiFetch<{ themes: ChatThemeDTO[] }>('/api/themes');
    set({ themes });
  },

  loadConversations: async () => {
    set({ loadingConversations: true });
    try {
      const { conversations } = await apiFetch<{ conversations: ConversationSummary[] }>(
        '/api/conversations',
      );

      // Decrypt last message preview cleanly if key available
      const enriched = await Promise.all(
        conversations.map(async (conv) => {
          const roomKey = await get().ensureRoomKey(conv);
          let lastMessagePreview = '';
          if (conv.lastMessage) {
            if (conv.lastMessage.deletedForEveryoneAt) {
              lastMessagePreview = 'This message was deleted';
            } else if (roomKey) {
              try {
                lastMessagePreview = await decryptMessageText(
                  conv.lastMessage.ciphertext,
                  conv.lastMessage.iv,
                  roomKey,
                );
                if (!lastMessagePreview && conv.lastMessage.messageType !== 'text') {
                  lastMessagePreview = `[${conv.lastMessage.messageType}]`;
                }
              } catch {
                lastMessagePreview = 'Encrypted message';
              }
            } else {
              lastMessagePreview = 'Locked message (enter PIN)';
            }
          }
          return { ...conv, lastMessagePreview };
        }),
      );

      set({ conversations: enriched });
    } finally {
      set({ loadingConversations: false });
    }
  },

  ensureRoomKey: async (conv) => {
    const keyVersion = conv.keyEnvelope?.keyVersion ?? 1;
    const cacheId = `${conv.id}:${keyVersion}`;
    const cached = await localDb.roomKeys.get(cacheId);
    if (cached) return cached.roomKeyBase64;

    const { privateKeyBase64 } = useAuthStore.getState();
    if (!privateKeyBase64 || !conv.keyEnvelope) return null;

    try {
      const unwrapped = await unwrapRoomKeyFromPeer(
        conv.keyEnvelope.wrappedRoomKey,
        privateKeyBase64,
        conv.keyEnvelope.senderPublicKey,
      );
      await localDb.roomKeys.put({
        id: cacheId,
        conversationId: conv.id,
        keyVersion,
        roomKeyBase64: unwrapped,
      });
      return unwrapped;
    } catch {
      return null;
    }
  },

  decryptAndCacheMessages: async (conversationId, dtos) => {
    const conv = get().conversations.find((c) => c.id === conversationId);
    const roomKey = conv ? await get().ensureRoomKey(conv) : null;
    const myUserId = useAuthStore.getState().authUserId;

    const cachedRows: CachedMessage[] = [];
    for (const dto of dtos) {
      let plaintext = '';
      let decryptError = false;
      if (dto.deletedForEveryoneAt) {
        plaintext = 'This message was deleted';
      } else if (roomKey) {
        try {
          plaintext = await decryptMessageText(dto.ciphertext, dto.iv, roomKey);
        } catch {
          plaintext = 'Unable to decrypt message';
          decryptError = true;
        }
      } else {
        plaintext = 'Unlock keys to decrypt';
        decryptError = true;
      }

      const status: CachedMessage['status'] =
        dto.senderId !== myUserId
          ? 'read'
          : dto.readByOtherAt
            ? 'read'
            : dto.deliveredToAllAt
              ? 'delivered'
              : 'sent';

      const item: CachedMessage = {
        id: dto.id,
        conversationId: dto.conversationId,
        seqNum: dto.seqNum,
        senderId: dto.senderId,
        clientNonce: dto.clientNonce,
        messageType: dto.messageType,
        plaintext,
        decryptError,
        ciphertext: dto.ciphertext,
        iv: dto.iv,
        keyVersion: dto.keyVersion,
        replyToMessageId: dto.replyToMessageId,
        forwardedFromId: dto.forwardedFromId,
        isEdited: dto.isEdited,
        editedAt: dto.editedAt,
        deletedForEveryoneAt: dto.deletedForEveryoneAt,
        createdAt: dto.createdAt,
        status,
        isStarred: dto.isStarred,
        reactions: dto.reactions,
        attachments: dto.attachments,
      };
      cachedRows.push(item);
    }

    if (cachedRows.length > 0) {
      await localDb.messages.bulkPut(cachedRows);
    }
    return cachedRows;
  },

  sendEncryptedMessage: async ({
    conversationId,
    plaintext,
    messageType = 'text',
    replyToMessageId = null,
    attachments,
  }) => {
    const authUserId = useAuthStore.getState().authUserId;
    if (!authUserId) return;

    const conv = get().conversations.find((c) => c.id === conversationId);
    if (!conv) throw new Error('Conversation not found');

    const roomKey = await get().ensureRoomKey(conv);
    if (!roomKey) throw new Error('Unlock your encryption keys first');

    const { ciphertext, iv } = await encryptMessageText(plaintext, roomKey);
    const clientNonce = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const keyVersion = conv.keyEnvelope?.keyVersion ?? 1;

    // Optimistic insert into local IndexedDB
    const latestCached = await localDb.messages
      .where('[conversationId+seqNum]')
      .between([conversationId, 0], [conversationId, Number.MAX_SAFE_INTEGER])
      .last();
    const optimisticSeq = (latestCached?.seqNum ?? 0) + 0.001;

    const optimisticMsg: CachedMessage = {
      id: clientNonce,
      conversationId,
      seqNum: optimisticSeq,
      senderId: authUserId,
      clientNonce,
      messageType,
      plaintext,
      ciphertext,
      iv,
      keyVersion,
      replyToMessageId,
      forwardedFromId: null,
      isEdited: false,
      editedAt: null,
      deletedForEveryoneAt: null,
      createdAt: nowIso,
      status: 'sending',
      isStarred: false,
      reactions: [],
      attachments: [],
    };
    await localDb.messages.put(optimisticMsg);

    const payload = {
      conversationId,
      clientNonce,
      messageType,
      ciphertext,
      iv,
      keyVersion,
      replyToMessageId,
      attachments,
    };

    const socket = getChatSocket();
    if (socket?.connected) {
      socket.emit('message:send', payload, async (ack) => {
        if (ack.ok) {
          await localDb.messages.delete(clientNonce);
          await get().decryptAndCacheMessages(conversationId, [ack.message]);
          set((state) => ({
            conversations: state.conversations
              .map((c) =>
                c.id === conversationId
                  ? {
                      ...c,
                      lastMessagePreview: plaintext || `[${messageType}]`,
                      lastMessageAt: ack.message.createdAt,
                    }
                  : c,
              )
              .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt)),
          }));
        }
      });
    } else {
      // Queue in IndexedDB outbox + try HTTP fallback (wakes up free Render)
      await localDb.outbox.put({
        clientNonce,
        conversationId,
        messageType,
        ciphertext,
        iv,
        keyVersion,
        replyToMessageId,
        createdAt: nowIso,
      });

      try {
        const { message } = await apiFetch<{ message: MessageDTO }>(
          `/api/conversations/${conversationId}/messages`,
          { method: 'POST', body: JSON.stringify(payload) },
        );
        await localDb.outbox.delete(clientNonce);
        await localDb.messages.delete(clientNonce);
        await get().decryptAndCacheMessages(conversationId, [message]);
      } catch {
        // Remains safely queued in outbox until socket reconnects
      }
    }
  },

  flushOutbox: async () => {
    const items = await localDb.outbox.toArray();
    const socket = getChatSocket();
    if (!socket?.connected || items.length === 0) return;

    for (const item of items) {
      socket.emit(
        'message:send',
        {
          conversationId: item.conversationId,
          clientNonce: item.clientNonce,
          messageType: item.messageType,
          ciphertext: item.ciphertext,
          iv: item.iv,
          keyVersion: item.keyVersion,
          replyToMessageId: item.replyToMessageId,
        },
        async (ack) => {
          if (ack.ok) {
            await localDb.outbox.delete(item.clientNonce);
            await localDb.messages.delete(item.clientNonce);
            await get().decryptAndCacheMessages(item.conversationId, [ack.message]);
          }
        },
      );
    }
  },

  handleIncomingMessage: async (dto) => {
    const myUserId = useAuthStore.getState().authUserId;
    const isActive = get().activeConversationId === dto.conversationId;

    // Ensure conversation is in sidebar; reload if newly started
    const exists = get().conversations.some((c) => c.id === dto.conversationId);
    if (!exists) {
      await get().loadConversations();
    }

    await localDb.messages.delete(dto.clientNonce);
    const [cached] = await get().decryptAndCacheMessages(dto.conversationId, [dto]);

    const socket = getChatSocket();
    if (dto.senderId !== myUserId && socket?.connected) {
      socket.emit('message:delivered', {
        conversationId: dto.conversationId,
        upToSeq: dto.seqNum,
      });
      if (isActive) {
        socket.emit('message:read', {
          conversationId: dto.conversationId,
          upToSeq: dto.seqNum,
        });
      }
    }

    set((state) => ({
      conversations: state.conversations
        .map((c) => {
          if (c.id !== dto.conversationId) return c;
          return {
            ...c,
            isArchived: false,
            unreadCount: dto.senderId === myUserId || isActive ? 0 : c.unreadCount + 1,
            lastMessagePreview: cached?.plaintext || `[${dto.messageType}]`,
            lastMessageAt: dto.createdAt,
          };
        })
        .sort((a, b) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          return Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt);
        }),
    }));
  },

  handleTypingUpdate: (conversationId, userId, isTyping) => {
    const myUserId = useAuthStore.getState().authUserId;
    if (userId === myUserId) return;
    set((state) => {
      const current = new Set(state.typingByConversation[conversationId] ?? []);
      if (isTyping) current.add(userId);
      else current.delete(userId);
      return {
        typingByConversation: {
          ...state.typingByConversation,
          [conversationId]: Array.from(current),
        },
      };
    });
  },

  handlePresenceUpdate: (userId, isOnline, lastSeenAt) => {
    set((state) => ({
      conversations: state.conversations.map((conv) => {
        if (conv.peer?.id !== userId) return conv;
        return {
          ...conv,
          peer: {
            ...conv.peer,
            isOnline,
            lastSeenAt: lastSeenAt ?? conv.peer.lastSeenAt,
          },
        };
      }),
    }));
  },

  handleReceiptUpdate: async (conversationId, kind, upToSeq) => {
    const myUserId = useAuthStore.getState().authUserId;
    const msgs = await localDb.messages
      .where('conversationId')
      .equals(conversationId)
      .toArray();

    const toUpdate: CachedMessage[] = [];
    for (const m of msgs) {
      if (m.senderId !== myUserId || m.seqNum > upToSeq) continue;
      const nextStatus =
        kind === 'read'
          ? 'read'
          : m.status === 'read'
            ? 'read'
            : 'delivered';
      if (nextStatus !== m.status) {
        toUpdate.push({ ...m, status: nextStatus });
      }
    }
    if (toUpdate.length > 0) {
      await localDb.messages.bulkPut(toUpdate);
    }
  },

  applyThemeLocally: (conversationId, theme) => {
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId ? { ...c, customTheme: theme } : c,
      ),
    }));
  },
}));
