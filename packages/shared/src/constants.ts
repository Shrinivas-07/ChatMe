export const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;

export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'chatme',
  'support',
  'help',
  'system',
  'security',
  'moderator',
  'official',
  'root',
  'null',
  'undefined',
  'settings',
  'account',
]);

export const USERNAME_CHANGE_COOLDOWN_DAYS = 14;
export const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_PINNED_CHATS = 5;
export const HISTORY_PAGE_SIZE = 40;

export const APP_THEMES = ['light', 'dark', 'amoled', 'system'] as const;
export const VISIBILITY_SCOPES = ['everyone', 'contacts', 'nobody'] as const;
export const MESSAGE_REQUEST_POLICIES = ['everyone', 'contacts_only', 'request_approval'] as const;
export const MESSAGE_TYPES = ['text', 'image', 'video', 'audio', 'file', 'system'] as const;
export const CHAT_BG_TYPES = ['solid', 'gradient', 'pattern', 'image'] as const;

export const AUDIT_EVENT_TYPES = [
  'account_created',
  'login_success',
  'login_failed',
  'logout',
  'session_revoked',
  'email_changed',
  'password_changed',
  'username_changed',
  'profile_updated',
  'privacy_updated',
  'theme_updated',
  'key_rotated',
  'recovery_pin_changed',
  'user_blocked',
  'user_unblocked',
  'data_exported',
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];
