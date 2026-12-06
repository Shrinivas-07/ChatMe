import type { ChatThemeDTO, UserPublicProfileDTO } from '@chatme/shared';

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  statusText: string;
  statusEmoji: string;
  accountStatus: string;
  createdAt: string;
}

export interface UserSettings {
  userId: string;
  appTheme: 'light' | 'dark' | 'amoled' | 'system';
  accentColor: string;
  fontScale: 'sm' | 'md' | 'lg';
  messageDensity: 'compact' | 'cozy';
  enterToSend: boolean;
  readReceiptsEnabled: boolean;
  typingIndicatorsEnabled: boolean;
  lastSeenVisibility: 'everyone' | 'contacts' | 'nobody';
  profilePhotoVisibility: 'everyone' | 'contacts' | 'nobody';
  bioVisibility: 'everyone' | 'contacts' | 'nobody';
  usernameSearchable: boolean;
  messageRequestPolicy: 'everyone' | 'contacts_only' | 'request_approval';
}

export interface KeyBackupRecord {
  encryptedPrivateKey: string;
  kdfSalt: string;
  kdfIterations: number;
  iv: string;
  backupVersion: number;
}

export interface ConversationSummary {
  id: string;
  type: 'dm' | 'group';
  title: string | null;
  memberStatus: 'active' | 'request';
  unreadCount: number;
  isPinned: boolean;
  pinnedAt: string | null;
  isArchived: boolean;
  isMuted: boolean;
  muteUntil: string | null;
  lastDeliveredSeq: number;
  lastReadSeq: number;
  peerLastDeliveredSeq: number;
  peerLastReadSeq: number;
  clearedBeforeSeq: number;
  customTheme: ChatThemeDTO | null;
  customThemeOverrides: Record<string, unknown>;
  keyEnvelope: {
    keyVersion: number;
    wrappedRoomKey: string;
    senderPublicKey: string;
  } | null;
  peer: UserPublicProfileDTO | null;
  lastMessage: {
    id: string;
    seqNum: number;
    senderId: string;
    messageType: string;
    ciphertext: string;
    iv: string;
    keyVersion: number;
    deletedForEveryoneAt: string | null;
    createdAt: string;
  } | null;
  lastMessagePreview?: string;
  lastMessageAt: string;
}

export interface UserSessionInfo {
  id: string;
  deviceName: string;
  deviceType: string;
  browser: string;
  os: string;
  ipMasked: string;
  country: string | null;
  city: string | null;
  createdAt: string;
  lastActiveAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  isCurrent: boolean;
}

export interface AuditLogItem {
  id: number;
  eventType: string;
  targetType: string | null;
  targetId: string | null;
  changesSummary: Record<string, unknown>;
  ipMasked: string | null;
  userAgentSummary: string | null;
  createdAt: string;
}

export interface UsernameHistoryItem {
  id: number;
  oldUsername: string;
  newUsername: string;
  changedAt: string;
  cooldownUntil: string;
}
