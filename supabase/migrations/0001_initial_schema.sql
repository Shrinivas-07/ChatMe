-- ============================================================
-- ChatMe Initial Relational Schema (PostgreSQL / Supabase)
-- Normalized tables per domain, strict constraints, zero plaintext messages
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Shared updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------
-- 1. Identity & @username Discovery
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  email_verified_at TIMESTAMPTZ,
  username TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_]{3,24}$'),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 64),
  avatar_url TEXT,
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 280),
  status_text TEXT NOT NULL DEFAULT 'Available' CHECK (char_length(status_text) <= 80),
  status_emoji TEXT NOT NULL DEFAULT '' CHECK (char_length(status_emoji) <= 16),
  last_seen_at TIMESTAMPTZ DEFAULT now(),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'deactivated', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON public.users (lower(email));
CREATE INDEX IF NOT EXISTS idx_users_username_trgm ON public.users USING GIN (username gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_users_display_name_trgm ON public.users USING GIN (display_name gin_trgm_ops);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.username_history (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  old_username TEXT NOT NULL,
  new_username TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cooldown_until TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_username_history_user_time ON public.username_history (user_id, changed_at DESC);

-- ------------------------------------------------------------
-- 2. User Preferences & Privacy Settings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  app_theme TEXT NOT NULL DEFAULT 'system' CHECK (app_theme IN ('light', 'dark', 'amoled', 'system')),
  accent_color TEXT NOT NULL DEFAULT '#10b981',
  font_scale TEXT NOT NULL DEFAULT 'md' CHECK (font_scale IN ('sm', 'md', 'lg')),
  message_density TEXT NOT NULL DEFAULT 'cozy' CHECK (message_density IN ('compact', 'cozy')),
  enter_to_send BOOLEAN NOT NULL DEFAULT true,
  read_receipts_enabled BOOLEAN NOT NULL DEFAULT true,
  typing_indicators_enabled BOOLEAN NOT NULL DEFAULT true,
  last_seen_visibility TEXT NOT NULL DEFAULT 'everyone' CHECK (last_seen_visibility IN ('everyone', 'contacts', 'nobody')),
  profile_photo_visibility TEXT NOT NULL DEFAULT 'everyone' CHECK (profile_photo_visibility IN ('everyone', 'contacts', 'nobody')),
  bio_visibility TEXT NOT NULL DEFAULT 'everyone' CHECK (bio_visibility IN ('everyone', 'contacts', 'nobody')),
  username_searchable BOOLEAN NOT NULL DEFAULT true,
  message_request_policy TEXT NOT NULL DEFAULT 'request_approval' CHECK (message_request_policy IN ('everyone', 'contacts_only', 'request_approval')),
  media_auto_download JSONB NOT NULL DEFAULT '{"wifi": ["image", "audio"], "cellular": ["image"]}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_user_settings_updated_at
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------
-- 3. Cryptographic Keys & Encrypted Key Backups
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  public_identity_key TEXT NOT NULL,
  key_algorithm TEXT NOT NULL DEFAULT 'ECDH-P256',
  fingerprint_sha256 TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_keys_active ON public.user_keys (user_id, is_active);

CREATE TABLE IF NOT EXISTS public.user_key_backups (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  encrypted_private_key TEXT NOT NULL,
  kdf_salt TEXT NOT NULL,
  kdf_iterations INTEGER NOT NULL DEFAULT 310000 CHECK (kdf_iterations >= 100000),
  iv TEXT NOT NULL,
  backup_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_user_key_backups_updated_at
  BEFORE UPDATE ON public.user_key_backups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------
-- 4. Industry-Grade Account History, Sessions & Security Center
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  session_token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT NOT NULL DEFAULT 'Web Browser',
  device_type TEXT NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('desktop', 'mobile', 'tablet', 'unknown')),
  browser TEXT NOT NULL DEFAULT 'Unknown',
  os TEXT NOT NULL DEFAULT 'Unknown',
  ip_masked TEXT NOT NULL DEFAULT '0.0.0.0',
  ip_hash TEXT NOT NULL,
  country TEXT,
  city TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active ON public.user_sessions (user_id, last_active_at DESC);

CREATE TABLE IF NOT EXISTS public.account_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  changes_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_masked TEXT,
  user_agent_summary TEXT,
  session_id UUID REFERENCES public.user_sessions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_time ON public.account_audit_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_event ON public.account_audit_logs (user_id, event_type, created_at DESC);

-- Enforce append-only immutability on account_audit_logs
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'account_audit_logs is append-only and cannot be modified or deleted';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable_update
  BEFORE UPDATE ON public.account_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

CREATE TABLE IF NOT EXISTS public.data_export_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  format TEXT NOT NULL DEFAULT 'json' CHECK (format IN ('json', 'txt')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'expired')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- ------------------------------------------------------------
-- 5. Social Graph & Contacts
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_relationships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  target_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'blocked')),
  custom_nickname TEXT CHECK (char_length(custom_nickname) <= 64),
  is_favorite BOOLEAN NOT NULL DEFAULT false,
  requested_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (user_id <> target_user_id),
  UNIQUE (user_id, target_user_id)
);

CREATE INDEX IF NOT EXISTS idx_relationships_target ON public.user_relationships (target_user_id, status);

CREATE TRIGGER trg_user_relationships_updated_at
  BEFORE UPDATE ON public.user_relationships
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------
-- 6. Custom Chat Themes
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_themes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
  is_preset BOOLEAN NOT NULL DEFAULT false,
  bg_type TEXT NOT NULL CHECK (bg_type IN ('solid', 'gradient', 'pattern', 'image')),
  bg_value TEXT NOT NULL,
  bg_blur INTEGER NOT NULL DEFAULT 0 CHECK (bg_blur BETWEEN 0 AND 40),
  bg_opacity NUMERIC(3,2) NOT NULL DEFAULT 1.00 CHECK (bg_opacity BETWEEN 0.10 AND 1.00),
  sender_bubble_bg TEXT NOT NULL,
  sender_text_color TEXT NOT NULL,
  receiver_bubble_bg TEXT NOT NULL,
  receiver_text_color TEXT NOT NULL,
  accent_color TEXT NOT NULL DEFAULT '#10b981',
  bubble_radius INTEGER NOT NULL DEFAULT 16 CHECK (bubble_radius BETWEEN 4 AND 28),
  pattern_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_themes_owner ON public.chat_themes (owner_user_id, is_preset);

-- ------------------------------------------------------------
-- 7. Conversations, Membership & Key Envelopes
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('dm', 'group')),
  dm_pair_hash TEXT UNIQUE,
  title TEXT CHECK (char_length(title) <= 80),
  description TEXT CHECK (char_length(description) <= 280),
  avatar_url TEXT,
  created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  message_seq_counter BIGINT NOT NULL DEFAULT 0,
  last_message_id UUID,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversations_last_msg ON public.conversations (last_message_at DESC NULLS LAST);

CREATE TRIGGER trg_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  member_status TEXT NOT NULL DEFAULT 'active' CHECK (member_status IN ('active', 'request', 'left', 'removed')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at TIMESTAMPTZ,
  last_delivered_seq BIGINT NOT NULL DEFAULT 0,
  last_read_seq BIGINT NOT NULL DEFAULT 0,
  unread_count INTEGER NOT NULL DEFAULT 0,
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  pinned_at TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  is_muted BOOLEAN NOT NULL DEFAULT false,
  mute_until TIMESTAMPTZ,
  cleared_before_seq BIGINT NOT NULL DEFAULT 0,
  custom_theme_id UUID REFERENCES public.chat_themes(id) ON DELETE SET NULL,
  custom_theme_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_members_sidebar ON public.conversation_members (user_id, member_status, is_pinned DESC, is_archived);

CREATE TABLE IF NOT EXISTS public.conversation_key_envelopes (
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  key_version INTEGER NOT NULL DEFAULT 1,
  wrapped_room_key TEXT NOT NULL,
  sender_public_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id, key_version)
);

-- ------------------------------------------------------------
-- 8. Encrypted Messages, Per-User States, Reactions & Media
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  seq_num BIGINT NOT NULL,
  sender_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  client_nonce UUID NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'video', 'audio', 'file', 'system')),
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  reply_to_message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  forwarded_from_id UUID,
  is_edited BOOLEAN NOT NULL DEFAULT false,
  edited_at TIMESTAMPTZ,
  deleted_for_everyone_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, seq_num),
  UNIQUE (sender_id, client_nonce)
);

CREATE INDEX IF NOT EXISTS idx_messages_conv_seq ON public.messages (conversation_id, seq_num DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON public.messages (conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.message_user_states (
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  deleted_for_me_at TIMESTAMPTZ,
  is_starred BOOLEAN NOT NULL DEFAULT false,
  starred_at TIMESTAMPTZ,
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_msg_user_states_starred ON public.message_user_states (user_id, starred_at DESC) WHERE is_starred = true;

CREATE TABLE IF NOT EXISTS public.message_reactions (
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS public.attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  uploader_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  storage_bucket TEXT NOT NULL DEFAULT 'encrypted-media',
  storage_path TEXT NOT NULL,
  encrypted_metadata TEXT NOT NULL,
  metadata_iv TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  sha256_checksum TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attachments_message ON public.attachments (message_id);
