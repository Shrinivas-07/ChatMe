import Dexie, { type Table } from 'dexie';

export interface CachedMessage {
  id: string;
  conversationId: string;
  seqNum: number;
  senderId: string;
  clientNonce: string;
  messageType: 'text' | 'image' | 'video' | 'audio' | 'file' | 'system';
  plaintext: string;
  decryptError?: boolean;
  ciphertext: string;
  iv: string;
  keyVersion: number;
  replyToMessageId: string | null;
  forwardedFromId: string | null;
  isEdited: boolean;
  editedAt: string | null;
  deletedForEveryoneAt: string | null;
  createdAt: string;
  status: 'sending' | 'sent' | 'delivered' | 'read';
  isStarred: boolean;
  reactions: { userId: string; emoji: string; createdAt: string }[];
  attachments: {
    id: string;
    storageBucket: string;
    storagePath: string;
    encryptedMetadata: string;
    metadataIv: string;
    sizeBytes: number;
    sha256Checksum: string;
  }[];
}

export interface PendingOutboxItem {
  clientNonce: string;
  conversationId: string;
  messageType: 'text' | 'image' | 'video' | 'audio' | 'file' | 'system';
  ciphertext: string;
  iv: string;
  keyVersion: number;
  replyToMessageId: string | null;
  createdAt: string;
}

export interface CachedRoomKey {
  id: string; // `${conversationId}:${keyVersion}`
  conversationId: string;
  keyVersion: number;
  roomKeyBase64: string;
}

export interface LocalDeviceIdentity {
  userId: string;
  deviceId: string;
  publicKeyBase64: string;
  privateKeyBase64: string;
  fingerprintSha256: string;
}

class ChatMeLocalDb extends Dexie {
  messages!: Table<CachedMessage, string>;
  outbox!: Table<PendingOutboxItem, string>;
  roomKeys!: Table<CachedRoomKey, string>;
  identities!: Table<LocalDeviceIdentity, string>;

  constructor() {
    super('chatme_local_db_v1');
    this.version(1).stores({
      messages: 'id, conversationId, [conversationId+seqNum], clientNonce, createdAt',
      outbox: 'clientNonce, conversationId, createdAt',
      roomKeys: 'id, conversationId',
      identities: 'userId',
    });
  }
}

export const localDb = new ChatMeLocalDb();

export async function clearAllLocalCaches(): Promise<void> {
  await Promise.all([
    localDb.messages.clear(),
    localDb.outbox.clear(),
    localDb.roomKeys.clear(),
  ]);
}
