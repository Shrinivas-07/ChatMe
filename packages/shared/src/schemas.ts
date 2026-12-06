import { z } from 'zod';
import {
  APP_THEMES,
  AUDIT_EVENT_TYPES,
  CHAT_BG_TYPES,
  HISTORY_PAGE_SIZE,
  MESSAGE_REQUEST_POLICIES,
  MESSAGE_TYPES,
  RESERVED_USERNAMES,
  USERNAME_REGEX,
  VISIBILITY_SCOPES,
} from './constants.js';

export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_REGEX, 'Username must be 3-24 characters using lowercase letters, numbers, or underscores')
  .refine((val) => !RESERVED_USERNAMES.has(val), 'This username is reserved');

export const OnboardingSchema = z.object({
  username: UsernameSchema,
  displayName: z.string().trim().min(1, 'Display name is required').max(64),
  bio: z.string().trim().max(280).optional().default(''),
  publicIdentityKey: z.string().min(32),
  fingerprintSha256: z.string().min(32),
  deviceId: z.string().min(6).max(128),
  keyBackup: z.object({
    encryptedPrivateKey: z.string().min(16),
    kdfSalt: z.string().min(8),
    kdfIterations: z.number().int().min(100000).max(2000000),
    iv: z.string().min(8),
  }),
});

export const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
  bio: z.string().trim().max(280).optional(),
  statusText: z.string().trim().max(80).optional(),
  statusEmoji: z.string().trim().max(16).optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export const ChangeUsernameSchema = z.object({
  username: UsernameSchema,
});

export const UserSettingsSchema = z.object({
  appTheme: z.enum(APP_THEMES).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  fontScale: z.enum(['sm', 'md', 'lg']).optional(),
  messageDensity: z.enum(['compact', 'cozy']).optional(),
  enterToSend: z.boolean().optional(),
  readReceiptsEnabled: z.boolean().optional(),
  typingIndicatorsEnabled: z.boolean().optional(),
  lastSeenVisibility: z.enum(VISIBILITY_SCOPES).optional(),
  profilePhotoVisibility: z.enum(VISIBILITY_SCOPES).optional(),
  bioVisibility: z.enum(VISIBILITY_SCOPES).optional(),
  usernameSearchable: z.boolean().optional(),
  messageRequestPolicy: z.enum(MESSAGE_REQUEST_POLICIES).optional(),
  mediaAutoDownload: z
    .object({
      wifi: z.array(z.enum(['image', 'video', 'audio', 'file'])),
      cellular: z.array(z.enum(['image', 'video', 'audio', 'file'])),
    })
    .optional(),
});

export const StartDmSchema = z.object({
  targetUserId: z.string().uuid(),
  envelopes: z
    .array(
      z.object({
        userId: z.string().uuid(),
        wrappedRoomKey: z.string().min(16),
        senderPublicKey: z.string().min(32),
        keyVersion: z.number().int().positive().default(1),
      }),
    )
    .length(2),
});

export const SendMessageSchema = z.object({
  conversationId: z.string().uuid(),
  clientNonce: z.string().uuid(),
  messageType: z.enum(MESSAGE_TYPES).default('text'),
  ciphertext: z.string().min(1).max(65536),
  iv: z.string().min(8).max(128),
  keyVersion: z.number().int().positive().default(1),
  replyToMessageId: z.string().uuid().nullable().optional(),
  forwardedFromId: z.string().uuid().nullable().optional(),
  attachments: z
    .array(
      z.object({
        storageBucket: z.string().min(1).default('encrypted-media'),
        storagePath: z.string().min(1),
        encryptedMetadata: z.string().min(1),
        metadataIv: z.string().min(8),
        sizeBytes: z.number().int().nonnegative().max(25 * 1024 * 1024),
        sha256Checksum: z.string().length(64),
      }),
    )
    .max(5)
    .optional(),
});

export const EditMessageSchema = z.object({
  ciphertext: z.string().min(1).max(65536),
  iv: z.string().min(8).max(128),
});

export const DeleteMessageSchema = z.object({
  scope: z.enum(['for_me', 'for_everyone']),
});

export const ReactionSchema = z.object({
  emoji: z.string().min(1).max(16),
});

export const MessageHistoryQuerySchema = z.object({
  beforeSeq: z.coerce.number().int().positive().optional(),
  afterSeq: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(HISTORY_PAGE_SIZE),
});

export const JumpToDateQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  tzOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
});

export const CreateThemeSchema = z.object({
  name: z.string().trim().min(1).max(50),
  bgType: z.enum(CHAT_BG_TYPES),
  bgValue: z.string().min(1).max(1024),
  bgBlur: z.number().int().min(0).max(40).default(0),
  bgOpacity: z.number().min(0.1).max(1.0).default(1.0),
  senderBubbleBg: z.string().min(1).max(256),
  senderTextColor: z.string().min(1).max(64),
  receiverBubbleBg: z.string().min(1).max(256),
  receiverTextColor: z.string().min(1).max(64),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#10b981'),
  bubbleRadius: z.number().int().min(4).max(28).default(16),
  patternId: z.string().max(64).nullable().optional(),
});

export const ApplyChatThemeSchema = z.object({
  themeId: z.string().uuid().nullable(),
  overrides: z.record(z.unknown()).optional().default({}),
  syncForEveryone: z.boolean().optional().default(false),
});

export const ConversationActionSchema = z.object({
  isPinned: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  isMuted: z.boolean().optional(),
  muteUntil: z.string().datetime().nullable().optional(),
});

export const RelationshipActionSchema = z.object({
  action: z.enum(['request', 'accept', 'decline', 'block', 'unblock', 'nickname']),
  customNickname: z.string().trim().max(64).nullable().optional(),
});

export const AuditLogFilterSchema = z.object({
  eventType: z.enum(AUDIT_EVENT_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.coerce.number().int().positive().optional(),
});

export type OnboardingInput = z.infer<typeof OnboardingSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;
export type UserSettingsInput = z.infer<typeof UserSettingsSchema>;
export type StartDmInput = z.infer<typeof StartDmSchema>;
export type SendMessageInput = z.infer<typeof SendMessageSchema>;
export type CreateThemeInput = z.infer<typeof CreateThemeSchema>;
export type ApplyChatThemeInput = z.infer<typeof ApplyChatThemeSchema>;
