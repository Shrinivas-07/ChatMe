-- ============================================================
-- Seed Built-In Chat Theme Presets
-- ============================================================

INSERT INTO public.chat_themes (
  id, owner_user_id, name, is_preset, bg_type, bg_value, bg_blur, bg_opacity,
  sender_bubble_bg, sender_text_color, receiver_bubble_bg, receiver_text_color,
  accent_color, bubble_radius, pattern_id
)
VALUES
  (
    '10000000-0000-4000-8000-000000000001', NULL, 'WhatsApp Classic', true,
    'pattern', '#efeae2', 0, 1.00,
    '#d9fdd3', '#111b21', '#ffffff', '#111b21', '#00a884', 14, 'whatsapp-doodle'
  ),
  (
    '10000000-0000-4000-8000-000000000002', NULL, 'WhatsApp Dark', true,
    'pattern', '#0b141a', 0, 1.00,
    '#005c4b', '#e9edef', '#202c33', '#e9edef', '#00a884', 14, 'whatsapp-doodle'
  ),
  (
    '10000000-0000-4000-8000-000000000003', NULL, 'Messenger Aurora', true,
    'gradient', 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #311042 100%)', 0, 1.00,
    'linear-gradient(135deg, #6366f1 0%, #ec4899 100%)', '#ffffff', '#1e293b', '#f8fafc', '#818cf8', 20, NULL
  ),
  (
    '10000000-0000-4000-8000-000000000004', NULL, 'Telegram Ocean', true,
    'gradient', 'linear-gradient(160deg, #dbeafe 0%, #dcfce7 55%, #fef9c3 100%)', 0, 1.00,
    '#effdde', '#111827', '#ffffff', '#111827', '#3b82f6', 18, 'telegram-clouds'
  ),
  (
    '10000000-0000-4000-8000-000000000005', NULL, 'AMOLED Midnight', true,
    'solid', '#000000', 0, 1.00,
    '#064e3b', '#ecfdf5', '#18181b', '#f4f4f5', '#10b981', 16, NULL
  ),
  (
    '10000000-0000-4000-8000-000000000006', NULL, 'Sunset Rose', true,
    'gradient', 'linear-gradient(145deg, #fff1f2 0%, #ffedd5 100%)', 0, 1.00,
    '#e11d48', '#ffffff', '#ffffff', '#1f2937', '#f43f5e', 20, NULL
  )
ON CONFLICT (id) DO NOTHING;

-- Storage Buckets Setup (run once in Supabase SQL editor)
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('avatars', 'avatars', true),
  ('wallpapers', 'wallpapers', false),
  ('encrypted-media', 'encrypted-media', false)
ON CONFLICT (id) DO NOTHING;
