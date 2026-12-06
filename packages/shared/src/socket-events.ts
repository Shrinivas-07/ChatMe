import type { SendMessageInput } from './schemas.js';

export interface EncryptedAttachmentDTO {
  id: string;
  storageBucket: string;
  storagePath: string;
  encryptedMetadata: string;
  metadataIv: string;
  sizeBytes: number;
  sha256Checksum: string;
}

export interface MessageReactionDTO {
  userId: string;
  emoji: string;
  createdAt: string;
}

export interface MessageDTO {
  id: string;
  conversationId: string;
  seqNum: number;
  senderId: string;
  clientNonce: string;
  messageType: 'text' | 'image' | 'video' | 'audio' | 'file' | 'system';
  ciphertext: string;
  iv: string;
  keyVersion: number;
  replyToMessageId: string | null;
  forwardedFromId: string | null;
  isEdited: boolean;
  editedAt: string | null;
  deletedForEveryoneAt: string | null;
  createdAt: string;
  deliveredToAllAt: string | null;
  readByOtherAt: string | null;
  isStarred: boolean;
  reactions: MessageReactionDTO[];
  attachments: EncryptedAttachmentDTO[];
}

export interface ChatThemeDTO {
  id: string;
  ownerUserId: string | null;
  name: string;
  isPreset: boolean;
  bgType: 'solid' | 'gradient' | 'pattern' | 'image';
  bgValue: string;
  bgBlur: number;
  bgOpacity: number;
  senderBubbleBg: string;
  senderTextColor: string;
  receiverBubbleBg: string;
  receiverTextColor: string;
  accentColor: string;
  bubbleRadius: number;
  patternId: string | null;
}

export interface UserPublicProfileDTO {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  statusText: string;
  statusEmoji: string;
  lastSeenAt: string | null;
  isOnline?: boolean;
  publicIdentityKey: string | null;
  fingerprintSha256: string | null;
}

export interface ClientToServerEvents {
  'conversation:join': (payload: { conversationId: string }) => void;
  'conversation:leave': (payload: { conversationId: string }) => void;
  'typing:start': (payload: { conversationId: string }) => void;
  'typing:stop': (payload: { conversationId: string }) => void;
  'message:send': (
    payload: SendMessageInput,
    ack: (res: { ok: true; message: MessageDTO } | { ok: false; error: string }) => void,
  ) => void;
  'message:delivered': (payload: { conversationId: string; upToSeq: number }) => void;
  'message:read': (payload: { conversationId: string; upToSeq: number }) => void;
  'presence:ping': () => void;
}

export interface ServerToClientEvents {
  'message:new': (message: MessageDTO) => void;
  'message:edited': (payload: {
    conversationId: string;
    messageId: string;
    ciphertext: string;
    iv: string;
    editedAt: string;
  }) => void;
  'message:deleted': (payload: {
    conversationId: string;
    messageId: string;
    deletedForEveryoneAt: string;
  }) => void;
  'message:reaction': (payload: {
    conversationId: string;
    messageId: string;
    userId: string;
    emoji: string;
    action: 'add' | 'remove';
  }) => void;
  'receipt:delivered': (payload: {
    conversationId: string;
    userId: string;
    upToSeq: number;
    at: string;
  }) => void;
  'receipt:read': (payload: {
    conversationId: string;
    userId: string;
    upToSeq: number;
    at: string;
  }) => void;
  'typing:update': (payload: {
    conversationId: string;
    userId: string;
    isTyping: boolean;
  }) => void;
  'presence:update': (payload: {
    userId: string;
    isOnline: boolean;
    lastSeenAt: string | null;
  }) => void;
  'theme:updated': (payload: {
    conversationId: string;
    theme: ChatThemeDTO | null;
    updatedBy: string;
  }) => void;
  'session:revoked': (payload: { sessionId: string; reason: string }) => void;
}
