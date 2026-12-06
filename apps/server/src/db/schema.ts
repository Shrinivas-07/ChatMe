import {
  bigint,
  bigserial,
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  bio: text('bio').notNull().default(''),
  statusText: text('status_text').notNull().default('Available'),
  statusEmoji: text('status_emoji').notNull().default(''),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow(),
  accountStatus: text('account_status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const usernameHistory = pgTable('username_history', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  oldUsername: text('old_username').notNull(),
  newUsername: text('new_username').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  cooldownUntil: timestamp('cooldown_until', { withTimezone: true }).notNull(),
});

export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  appTheme: text('app_theme').notNull().default('system'),
  accentColor: text('accent_color').notNull().default('#10b981'),
  fontScale: text('font_scale').notNull().default('md'),
  messageDensity: text('message_density').notNull().default('cozy'),
  enterToSend: boolean('enter_to_send').notNull().default(true),
  readReceiptsEnabled: boolean('read_receipts_enabled').notNull().default(true),
  typingIndicatorsEnabled: boolean('typing_indicators_enabled').notNull().default(true),
  lastSeenVisibility: text('last_seen_visibility').notNull().default('everyone'),
  profilePhotoVisibility: text('profile_photo_visibility').notNull().default('everyone'),
  bioVisibility: text('bio_visibility').notNull().default('everyone'),
  usernameSearchable: boolean('username_searchable').notNull().default(true),
  messageRequestPolicy: text('message_request_policy').notNull().default('request_approval'),
  mediaAutoDownload: jsonb('media_auto_download')
    .$type<{ wifi: string[]; cellular: string[] }>()
    .notNull()
    .default({ wifi: ['image', 'audio'], cellular: ['image'] }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userKeys = pgTable('user_keys', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  publicIdentityKey: text('public_identity_key').notNull(),
  keyAlgorithm: text('key_algorithm').notNull().default('ECDH-P256'),
  fingerprintSha256: text('fingerprint_sha256').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

export const userKeyBackups = pgTable('user_key_backups', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  encryptedPrivateKey: text('encrypted_private_key').notNull(),
  kdfSalt: text('kdf_salt').notNull(),
  kdfIterations: integer('kdf_iterations').notNull().default(310000),
  iv: text('iv').notNull(),
  backupVersion: integer('backup_version').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sessionTokenHash: text('session_token_hash').notNull().unique(),
  deviceName: text('device_name').notNull().default('Web Browser'),
  deviceType: text('device_type').notNull().default('desktop'),
  browser: text('browser').notNull().default('Unknown'),
  os: text('os').notNull().default('Unknown'),
  ipMasked: text('ip_masked').notNull().default('0.0.0.0'),
  ipHash: text('ip_hash').notNull(),
  country: text('country'),
  city: text('city'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedReason: text('revoked_reason'),
});

export const accountAuditLogs = pgTable('account_audit_logs', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  eventType: text('event_type').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  changesSummary: jsonb('changes_summary').$type<Record<string, unknown>>().notNull().default({}),
  ipMasked: text('ip_masked'),
  userAgentSummary: text('user_agent_summary'),
  sessionId: uuid('session_id').references(() => userSessions.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const dataExportRequests = pgTable('data_export_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  format: text('format').notNull().default('json'),
  status: text('status').notNull().default('completed'),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const userRelationships = pgTable(
  'user_relationships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetUserId: uuid('target_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    customNickname: text('custom_nickname'),
    isFavorite: boolean('is_favorite').notNull().default(false),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.userId, table.targetUserId)],
);

export const chatThemes = pgTable('chat_themes', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  isPreset: boolean('is_preset').notNull().default(false),
  bgType: text('bg_type').notNull(),
  bgValue: text('bg_value').notNull(),
  bgBlur: integer('bg_blur').notNull().default(0),
  bgOpacity: numeric('bg_opacity', { precision: 3, scale: 2 }).notNull().default('1.00'),
  senderBubbleBg: text('sender_bubble_bg').notNull(),
  senderTextColor: text('sender_text_color').notNull(),
  receiverBubbleBg: text('receiver_bubble_bg').notNull(),
  receiverTextColor: text('receiver_text_color').notNull(),
  accentColor: text('accent_color').notNull().default('#10b981'),
  bubbleRadius: integer('bubble_radius').notNull().default(16),
  patternId: text('pattern_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const conversations = pgTable('conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  type: text('type').notNull(),
  dmPairHash: text('dm_pair_hash').unique(),
  title: text('title'),
  description: text('description'),
  avatarUrl: text('avatar_url'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  messageSeqCounter: bigint('message_seq_counter', { mode: 'number' }).notNull().default(0),
  lastMessageId: uuid('last_message_id'),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const conversationMembers = pgTable(
  'conversation_members',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('member'),
    memberStatus: text('member_status').notNull().default('active'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp('left_at', { withTimezone: true }),
    lastDeliveredSeq: bigint('last_delivered_seq', { mode: 'number' }).notNull().default(0),
    lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull().default(0),
    unreadCount: integer('unread_count').notNull().default(0),
    isPinned: boolean('is_pinned').notNull().default(false),
    pinnedAt: timestamp('pinned_at', { withTimezone: true }),
    isArchived: boolean('is_archived').notNull().default(false),
    isMuted: boolean('is_muted').notNull().default(false),
    muteUntil: timestamp('mute_until', { withTimezone: true }),
    clearedBeforeSeq: bigint('cleared_before_seq', { mode: 'number' }).notNull().default(0),
    customThemeId: uuid('custom_theme_id').references(() => chatThemes.id, { onDelete: 'set null' }),
    customThemeOverrides: jsonb('custom_theme_overrides').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.userId] })],
);

export const conversationKeyEnvelopes = pgTable(
  'conversation_key_envelopes',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    keyVersion: integer('key_version').notNull().default(1),
    wrappedRoomKey: text('wrapped_room_key').notNull(),
    senderPublicKey: text('sender_public_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.userId, table.keyVersion] })],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    seqNum: bigint('seq_num', { mode: 'number' }).notNull(),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    clientNonce: uuid('client_nonce').notNull(),
    messageType: text('message_type').notNull().default('text'),
    ciphertext: text('ciphertext').notNull(),
    iv: text('iv').notNull(),
    keyVersion: integer('key_version').notNull().default(1),
    replyToMessageId: uuid('reply_to_message_id'),
    forwardedFromId: uuid('forwarded_from_id'),
    isEdited: boolean('is_edited').notNull().default(false),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedForEveryoneAt: timestamp('deleted_for_everyone_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.conversationId, table.seqNum),
    unique().on(table.senderId, table.clientNonce),
  ],
);

export const messageUserStates = pgTable(
  'message_user_states',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    deletedForMeAt: timestamp('deleted_for_me_at', { withTimezone: true }),
    isStarred: boolean('is_starred').notNull().default(false),
    starredAt: timestamp('starred_at', { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.userId] })],
);

export const messageReactions = pgTable(
  'message_reactions',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.userId, table.emoji] })],
);

export const attachments = pgTable('attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  messageId: uuid('message_id')
    .notNull()
    .references(() => messages.id, { onDelete: 'cascade' }),
  uploaderId: uuid('uploader_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  storageBucket: text('storage_bucket').notNull().default('encrypted-media'),
  storagePath: text('storage_path').notNull(),
  encryptedMetadata: text('encrypted_metadata').notNull(),
  metadataIv: text('metadata_iv').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  sha256Checksum: text('sha256_checksum').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
