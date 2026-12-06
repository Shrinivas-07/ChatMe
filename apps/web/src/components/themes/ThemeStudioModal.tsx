import type { ChatThemeDTO } from '@chatme/shared';
import { Check, ImagePlus, Palette, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useAuthStore } from '../../stores/auth.store';
import { useChatStore } from '../../stores/chat.store';
import type { UserSettings } from '../../types/app';

interface ThemeStudioModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string | null;
  currentChatTheme: ChatThemeDTO | null;
}

export function ThemeStudioModal({
  open,
  onClose,
  conversationId,
  currentChatTheme,
}: ThemeStudioModalProps) {
  const { settings, updateSettingsLocal } = useAuthStore();
  const { themes, loadThemes, applyThemeLocally } = useChatStore();

  const [tab, setTab] = useState<'chat' | 'custom' | 'app'>(conversationId ? 'chat' : 'app');
  const [syncForEveryone, setSyncForEveryone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Custom theme builder state
  const [name, setName] = useState('My Custom Theme');
  const [bgType, setBgType] = useState<'solid' | 'gradient' | 'pattern' | 'image'>('gradient');
  const [bgValue, setBgValue] = useState('linear-gradient(135deg, #0f172a 0%, #064e3b 100%)');
  const [bgBlur, setBgBlur] = useState(0);
  const [bgOpacity, setBgOpacity] = useState(1);
  const [senderBubbleBg, setSenderBubbleBg] = useState('#10b981');
  const [senderTextColor, setSenderTextColor] = useState('#ffffff');
  const [receiverBubbleBg, setReceiverBubbleBg] = useState('#1e293b');
  const [receiverTextColor, setReceiverTextColor] = useState('#f8fafc');
  const [bubbleRadius, setBubbleRadius] = useState(16);
  const [patternId, setPatternId] = useState<string | null>(null);

  if (!open || !settings) return null;

  const handleApplyTheme = async (theme: ChatThemeDTO | null) => {
    if (!conversationId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ theme: ChatThemeDTO | null }>(
        `/api/conversations/${conversationId}/theme`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            themeId: theme?.id ?? null,
            syncForEveryone,
          }),
        },
      );
      applyThemeLocally(conversationId, res.theme);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply theme');
    } finally {
      setSaving(false);
    }
  };

  const handleWallpaperUpload = async (file: File) => {
    setSaving(true);
    setError(null);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const signed = await apiFetch<{ signedUrl: string; bucket: string; path: string }>(
        '/api/storage/sign-upload',
        {
          method: 'POST',
          body: JSON.stringify({ bucket: 'wallpapers', extension: ext }),
        },
      );
      await fetch(signed.signedUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type || 'image/jpeg' },
      });
      const dl = await apiFetch<{ signedUrl: string }>('/api/storage/sign-download', {
        method: 'POST',
        body: JSON.stringify({ bucket: 'wallpapers', path: signed.path }),
      });
      setBgType('image');
      setBgValue(dl.signedUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wallpaper upload failed');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAndApplyCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { theme } = await apiFetch<{ theme: ChatThemeDTO }>('/api/themes', {
        method: 'POST',
        body: JSON.stringify({
          name,
          bgType,
          bgValue,
          bgBlur,
          bgOpacity,
          senderBubbleBg,
          senderTextColor,
          receiverBubbleBg,
          receiverTextColor,
          accentColor: settings.accentColor,
          bubbleRadius,
          patternId,
        }),
      });
      await loadThemes();
      if (conversationId) {
        await handleApplyTheme(theme);
      } else {
        setTab('chat');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save custom theme');
    } finally {
      setSaving(false);
    }
  };

  const handleAppSetting = async (patch: Partial<UserSettings>) => {
    const res = await apiFetch<{ settings: UserSettings }>('/api/me/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    updateSettingsLocal(res.settings);
  };

  const previewBgStyle: React.CSSProperties =
    bgType === 'image'
      ? {
          backgroundImage: `url(${bgValue})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }
      : { background: bgValue };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-emerald-500" />
            <div>
              <h2 className="font-bold text-base">Theme & Chat Appearance Studio</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Customize global app theme or design unique per-chat wallpapers & bubbles
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-2 border-b border-[var(--border-subtle)] text-xs font-semibold">
          {conversationId && (
            <>
              <button
                type="button"
                onClick={() => setTab('chat')}
                className={`pb-2.5 px-2 border-b-2 transition cursor-pointer ${
                  tab === 'chat'
                    ? 'border-emerald-500 text-emerald-500'
                    : 'border-transparent text-[var(--text-secondary)]'
                }`}
              >
                Chat Theme Presets
              </button>
              <button
                type="button"
                onClick={() => setTab('custom')}
                className={`pb-2.5 px-2 border-b-2 transition cursor-pointer ${
                  tab === 'custom'
                    ? 'border-emerald-500 text-emerald-500'
                    : 'border-transparent text-[var(--text-secondary)]'
                }`}
              >
                Create Custom Theme
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setTab('app')}
            className={`pb-2.5 px-2 border-b-2 transition cursor-pointer ${
              tab === 'app'
                ? 'border-emerald-500 text-emerald-500'
                : 'border-transparent text-[var(--text-secondary)]'
            }`}
          >
            Global App Theme
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          {tab === 'chat' && conversationId && (
            <div className="space-y-4">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] cursor-pointer">
                <div>
                  <p className="text-xs font-semibold">Sync Theme for Everyone in Chat</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    When enabled, the other person also sees this theme (Messenger-style).
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={syncForEveryone}
                  onChange={(e) => setSyncForEveryone(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
              </label>

              <div className="grid sm:grid-cols-3 gap-3">
                {themes.map((t) => {
                  const selected = currentChatTheme?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={saving}
                      onClick={() => handleApplyTheme(t)}
                      className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                        selected
                          ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                          : 'border-[var(--border-subtle)] hover:border-emerald-500/60'
                      }`}
                    >
                      <div
                        className="h-24 rounded-lg p-2.5 flex flex-col justify-between relative overflow-hidden mb-2"
                        style={
                          t.bgType === 'image'
                            ? { backgroundImage: `url(${t.bgValue})`, backgroundSize: 'cover' }
                            : { background: t.bgValue }
                        }
                      >
                        <div
                          className="self-start px-2.5 py-1 text-[10px] max-w-[75%] shadow-xs"
                          style={{
                            background: t.receiverBubbleBg,
                            color: t.receiverTextColor,
                            borderRadius: `${Math.min(12, t.bubbleRadius)}px`,
                          }}
                        >
                          Hey! 👋
                        </div>
                        <div
                          className="self-end px-2.5 py-1 text-[10px] max-w-[75%] shadow-xs"
                          style={{
                            background: t.senderBubbleBg,
                            color: t.senderTextColor,
                            borderRadius: `${Math.min(12, t.bubbleRadius)}px`,
                          }}
                        >
                          Looks awesome!
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="truncate">{t.name}</span>
                        {selected && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              {currentChatTheme && (
                <button
                  type="button"
                  onClick={() => handleApplyTheme(null)}
                  className="text-xs text-[var(--text-secondary)] hover:text-rose-500 cursor-pointer"
                >
                  Reset chat to default theme
                </button>
              )}
            </div>
          )}

          {tab === 'custom' && conversationId && (
            <form onSubmit={handleCreateAndApplyCustom} className="grid md:grid-cols-2 gap-5">
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Theme Name</span>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">Background Type</span>
                    <select
                      value={bgType}
                      onChange={(e) => {
                        const val = e.target.value as 'solid' | 'gradient' | 'pattern' | 'image';
                        setBgType(val);
                        if (val === 'solid') setBgValue('#0f172a');
                        if (val === 'pattern') {
                          setBgValue('#efeae2');
                          setPatternId('whatsapp-doodle');
                        }
                        if (val === 'gradient') {
                          setBgValue('linear-gradient(135deg, #0f172a 0%, #064e3b 100%)');
                          setPatternId(null);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs"
                    >
                      <option value="gradient">Gradient</option>
                      <option value="solid">Solid Color</option>
                      <option value="pattern">Doodle Pattern</option>
                      <option value="image">Wallpaper Image</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">
                      Bubble Radius ({bubbleRadius}px)
                    </span>
                    <input
                      type="range"
                      min={6}
                      max={26}
                      value={bubbleRadius}
                      onChange={(e) => setBubbleRadius(Number(e.target.value))}
                      className="w-full accent-emerald-600 mt-2"
                    />
                  </label>
                </div>

                {bgType === 'image' ? (
                  <label className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-[var(--border-subtle)] hover:border-emerald-500 cursor-pointer text-xs">
                    <ImagePlus className="w-4 h-4 text-emerald-500" />
                    Upload Wallpaper Image
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleWallpaperUpload(f);
                      }}
                    />
                  </label>
                ) : (
                  <label className="block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">
                      Background CSS / Color
                    </span>
                    <input
                      value={bgValue}
                      onChange={(e) => setBgValue(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-mono"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">My Bubble</span>
                    <input
                      type="color"
                      value={senderBubbleBg.startsWith('#') ? senderBubbleBg : '#10b981'}
                      onChange={(e) => setSenderBubbleBg(e.target.value)}
                      className="w-full h-9 rounded-lg cursor-pointer"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">My Text</span>
                    <input
                      type="color"
                      value={senderTextColor}
                      onChange={(e) => setSenderTextColor(e.target.value)}
                      className="w-full h-9 rounded-lg cursor-pointer"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Their Bubble</span>
                    <input
                      type="color"
                      value={receiverBubbleBg.startsWith('#') ? receiverBubbleBg : '#1e293b'}
                      onChange={(e) => setReceiverBubbleBg(e.target.value)}
                      className="w-full h-9 rounded-lg cursor-pointer"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Their Text</span>
                    <input
                      type="color"
                      value={receiverTextColor}
                      onChange={(e) => setReceiverTextColor(e.target.value)}
                      className="w-full h-9 rounded-lg cursor-pointer"
                    />
                  </label>
                </div>

                {bgType === 'image' && (
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span>Blur ({bgBlur}px)</span>
                      <input
                        type="range"
                        min={0}
                        max={24}
                        value={bgBlur}
                        onChange={(e) => setBgBlur(Number(e.target.value))}
                        className="w-full accent-emerald-600"
                      />
                    </label>
                    <label className="space-y-1">
                      <span>Dimness ({Math.round(bgOpacity * 100)}%)</span>
                      <input
                        type="range"
                        min={20}
                        max={100}
                        value={Math.round(bgOpacity * 100)}
                        onChange={(e) => setBgOpacity(Number(e.target.value) / 100)}
                        className="w-full accent-emerald-600"
                      />
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save & Apply to Chat'}
                </button>
              </div>

              {/* Live Preview */}
              <div className="rounded-2xl border border-[var(--border-subtle)] overflow-hidden relative min-h-64 flex flex-col justify-end p-4 gap-2.5">
                <div
                  className={`absolute inset-0 ${patternId === 'whatsapp-doodle' ? 'chat-pattern-doodle' : ''}`}
                  style={{
                    ...previewBgStyle,
                    filter: bgBlur > 0 ? `blur(${bgBlur}px)` : undefined,
                    opacity: bgOpacity,
                  }}
                />
                <div
                  className="relative z-10 self-start px-3.5 py-2 text-xs max-w-[80%] shadow"
                  style={{
                    background: receiverBubbleBg,
                    color: receiverTextColor,
                    borderRadius: `${bubbleRadius}px`,
                  }}
                >
                  Hey! How does this custom chat theme look?
                </div>
                <div
                  className="relative z-10 self-end px-3.5 py-2 text-xs max-w-[80%] shadow"
                  style={{
                    background: senderBubbleBg,
                    color: senderTextColor,
                    borderRadius: `${bubbleRadius}px`,
                  }}
                >
                  Clean, smooth, and totally encrypted! 🔒
                </div>
              </div>
            </form>
          )}

          {tab === 'app' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase">
                  App Mode
                </span>
                <div className="grid grid-cols-4 gap-2.5">
                  {(['system', 'light', 'dark', 'amoled'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleAppSetting({ appTheme: mode })}
                      className={`py-2.5 rounded-xl border text-xs font-semibold capitalize cursor-pointer ${
                        settings.appTheme === mode
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500'
                          : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Font Size</span>
                  <select
                    value={settings.fontScale}
                    onChange={(e) =>
                      handleAppSetting({ fontScale: e.target.value as 'sm' | 'md' | 'lg' })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                  >
                    <option value="sm">Small</option>
                    <option value="md">Medium (Default)</option>
                    <option value="lg">Large</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Message Density</span>
                  <select
                    value={settings.messageDensity}
                    onChange={(e) =>
                      handleAppSetting({ messageDensity: e.target.value as 'compact' | 'cozy' })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                  >
                    <option value="cozy">Cozy (WhatsApp-style)</option>
                    <option value="compact">Compact (Telegram-style)</option>
                  </select>
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
