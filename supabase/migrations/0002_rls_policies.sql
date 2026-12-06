-- ============================================================
-- ChatMe Row Level Security (RLS) Defense-in-Depth Policies
-- Note: Render backend connects using PostgreSQL pool/service role,
-- while direct Supabase client access is strictly guarded by RLS.
-- ============================================================

CREATE OR REPLACE FUNCTION public.is_conversation_member(conv_id UUID, uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = conv_id
      AND cm.user_id = uid
      AND cm.member_status IN ('active', 'request')
  );
$$;

-- Enable RLS across all tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.username_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_key_backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_export_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_themes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_key_envelopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_user_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;

-- Users: authenticated users can read active searchable profiles; only self can update
CREATE POLICY "users_select_authenticated"
  ON public.users FOR SELECT TO authenticated
  USING (account_status = 'active' OR id = auth.uid());

CREATE POLICY "users_update_self"
  ON public.users FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Self-only tables
CREATE POLICY "username_history_self_select"
  ON public.username_history FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "user_settings_self_all"
  ON public.user_settings FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_keys_select_authenticated"
  ON public.user_keys FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "user_keys_self_insert"
  ON public.user_keys FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_key_backups_self_all"
  ON public.user_key_backups FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_sessions_self_select"
  ON public.user_sessions FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "audit_logs_self_select"
  ON public.account_audit_logs FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "export_requests_self_select"
  ON public.data_export_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "relationships_self_all"
  ON public.user_relationships FOR ALL TO authenticated
  USING (user_id = auth.uid() OR target_user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Themes: presets visible to everyone; custom themes visible to owner
CREATE POLICY "chat_themes_select"
  ON public.chat_themes FOR SELECT TO authenticated
  USING (is_preset = true OR owner_user_id = auth.uid());

CREATE POLICY "chat_themes_owner_write"
  ON public.chat_themes FOR ALL TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());

-- Conversations & Messages: strictly conversation members only
CREATE POLICY "conversations_member_select"
  ON public.conversations FOR SELECT TO authenticated
  USING (public.is_conversation_member(id, auth.uid()));

CREATE POLICY "conversation_members_member_select"
  ON public.conversation_members FOR SELECT TO authenticated
  USING (public.is_conversation_member(conversation_id, auth.uid()));

CREATE POLICY "conversation_members_self_update"
  ON public.conversation_members FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "conversation_key_envelopes_self_select"
  ON public.conversation_key_envelopes FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "messages_member_select"
  ON public.messages FOR SELECT TO authenticated
  USING (public.is_conversation_member(conversation_id, auth.uid()));

CREATE POLICY "message_user_states_self_all"
  ON public.message_user_states FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "message_reactions_member_select"
  ON public.message_reactions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

CREATE POLICY "attachments_member_select"
  ON public.attachments FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );
