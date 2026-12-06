import { AUDIT_EVENT_TYPES, normalizeUsername } from '@chatme/shared';
import {
  Activity,
  Database,
  Download,
  Laptop,
  Lock,
  MonitorSmartphone,
  Shield,
  Smartphone,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { decryptMessageText, wrapPrivateKeyWithPin } from '../../lib/crypto';
import { clearAllLocalCaches, localDb } from '../../lib/db';
import { useAuthStore } from '../../stores/auth.store';
import type {
  AuditLogItem,
  UserProfile,
  UserSessionInfo,
  UserSettings,
  UsernameHistoryItem,
} from '../../types/app';

type TabKey = 'profile' | 'privacy' | 'sessions' | 'activity' | 'storage';

interface SettingsCenterModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: TabKey;
}

export function SettingsCenterModal({
  open,
  onClose,
  initialTab = 'profile',
}: SettingsCenterModalProps) {
  const [tab, setTab] = useState<TabKey>(initialTab);
  const {
    profile,
    settings,
    privateKeyBase64,
    updateProfileLocal,
    updateSettingsLocal,
    refreshAccount,
  } = useAuthStore();

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [statusText, setStatusText] = useState(profile?.statusText ?? 'Available');
  const [statusEmoji, setStatusEmoji] = useState(profile?.statusEmoji ?? '');
  const [newUsername, setNewUsername] = useState(profile?.username ?? '');
  const [newPin, setNewPin] = useState('');

  const [usernameHistory, setUsernameHistory] = useState<UsernameHistoryItem[]>([]);
  const [sessions, setSessions] = useState<UserSessionInfo[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditFilter, setAuditFilter] = useState<string>('');
  const [blockedUsers, setBlockedUsers] = useState<
    { id: string; peer: { id: string; username: string; displayName: string } }[]
  >([]);
  const [cachedMessageCount, setCachedMessageCount] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!open || !profile) return;
    setDisplayName(profile.displayName);
    setBio(profile.bio);
    setStatusText(profile.statusText);
    setStatusEmoji(profile.statusEmoji);
    setNewUsername(profile.username);
    setFeedback(null);
    setError(null);

    localDb.messages.count().then(setCachedMessageCount);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    if (tab === 'profile') {
      apiFetch<{ history: UsernameHistoryItem[] }>('/api/account/username-history')
        .then((r) => setUsernameHistory(r.history))
        .catch(() => {});
    } else if (tab === 'sessions') {
      apiFetch<{ sessions: UserSessionInfo[] }>('/api/sessions')
        .then((r) => setSessions(r.sessions))
        .catch(() => {});
    } else if (tab === 'activity') {
      const qs = auditFilter ? `?eventType=${encodeURIComponent(auditFilter)}` : '';
      apiFetch<{ items: AuditLogItem[] }>(`/api/account/audit-logs${qs}`)
        .then((r) => setAuditLogs(r.items))
        .catch(() => {});
    } else if (tab === 'privacy') {
      apiFetch<{
        relationships: {
          id: string;
          status: string;
          peer: { id: string; username: string; displayName: string };
        }[];
      }>('/api/relationships')
        .then((r) => setBlockedUsers(r.relationships.filter((x) => x.status === 'blocked')))
        .catch(() => {});
    }
  }, [open, tab, auditFilter]);

  if (!open || !profile || !settings) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ profile: UserProfile }>('/api/me/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, bio, statusText, statusEmoji }),
      });
      updateProfileLocal(res.profile);

      const cleanUser = normalizeUsername(newUsername);
      if (cleanUser && cleanUser !== profile.username) {
        const uRes = await apiFetch<{ profile: UserProfile }>('/api/me/username', {
          method: 'PATCH',
          body: JSON.stringify({ username: cleanUser }),
        });
        updateProfileLocal(uRes.profile);
      }

      setFeedback('Profile saved and logged to account history.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (file: File) => {
    setSaving(true);
    setError(null);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
      const signed = await apiFetch<{ signedUrl: string; publicUrl: string | null }>(
        '/api/storage/sign-upload',
        {
          method: 'POST',
          body: JSON.stringify({ bucket: 'avatars', extension: ext }),
        },
      );
      await fetch(signed.signedUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type || 'image/png' },
      });
      if (signed.publicUrl) {
        const res = await apiFetch<{ profile: UserProfile }>('/api/me/profile', {
          method: 'PATCH',
          body: JSON.stringify({ avatarUrl: signed.publicUrl }),
        });
        updateProfileLocal(res.profile);
        setFeedback('Avatar updated!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Avatar upload failed');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateSetting = async (patch: Partial<UserSettings>) => {
    setError(null);
    try {
      const res = await apiFetch<{ settings: UserSettings }>('/api/me/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      updateSettingsLocal(res.settings);
      setFeedback('Privacy & app preferences updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleChangeRecoveryPin = async () => {
    if (!privateKeyBase64 || newPin.length < 6) {
      setError('Enter a Recovery PIN with at least 6 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const backup = await wrapPrivateKeyWithPin(privateKeyBase64, newPin);
      await apiFetch('/api/keys/backup', {
        method: 'PUT',
        body: JSON.stringify(backup),
      });
      setNewPin('');
      await refreshAccount();
      setFeedback('Recovery PIN updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Recovery PIN');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    await apiFetch(`/api/sessions/${sessionId}/revoke`, { method: 'POST' });
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId ? { ...s, revokedAt: new Date().toISOString() } : s,
      ),
    );
    setFeedback('Device session revoked immediately.');
  };

  const handleRevokeAllOthers = async () => {
    const res = await apiFetch<{ revokedCount: number }>('/api/sessions/revoke-others', {
      method: 'POST',
    });
    const listRes = await apiFetch<{ sessions: UserSessionInfo[] }>('/api/sessions');
    setSessions(listRes.sessions);
    setFeedback(`Signed out ${res.revokedCount} other device(s).`);
  };

  const handleExportAccount = async (format: 'json' | 'txt') => {
    setSaving(true);
    setError(null);
    try {
      const { archive } = await apiFetch<{
        archive: {
          exportedAt: string;
          account: Record<string, unknown>;
          settings: Record<string, unknown>;
          usernameHistory: unknown[];
          sessions: unknown[];
          auditLogs: unknown[];
          encryptedMessages: {
            id: string;
            conversationId: string;
            senderId: string;
            ciphertext: string;
            iv: string;
            keyVersion: number;
            createdAt: string;
          }[];
        };
      }>('/api/account/export', {
        method: 'POST',
        body: JSON.stringify({ format }),
      });

      // Decrypt messages locally in browser before saving file
      const roomKeys = await localDb.roomKeys.toArray();
      const keyMap = new Map(roomKeys.map((k) => [k.id, k.roomKeyBase64]));

      const decryptedMessages = await Promise.all(
        archive.encryptedMessages.map(async (m) => {
          const rk = keyMap.get(`${m.conversationId}:${m.keyVersion}`);
          let text = '[Encrypted - Room key not unlocked]';
          if (rk) {
            try {
              text = await decryptMessageText(m.ciphertext, m.iv, rk);
            } catch {
              text = '[Unable to decrypt]';
            }
          }
          return {
            id: m.id,
            conversationId: m.conversationId,
            senderId: m.senderId,
            createdAt: m.createdAt,
            text,
          };
        }),
      );

      const finalData = { ...archive, decryptedMessages };
      const content =
        format === 'json'
          ? JSON.stringify(finalData, null, 2)
          : [
              `ChatMe Account & Decrypted Archive (${archive.exportedAt})`,
              `User: @${profile.username} (${profile.email})`,
              `--- Audit History (${archive.auditLogs.length} events) ---`,
              ...archive.auditLogs.map((l) => JSON.stringify(l)),
              `--- Decrypted Messages (${decryptedMessages.length}) ---`,
              ...decryptedMessages.map(
                (m) => `[${m.createdAt}] (${m.conversationId}) ${m.senderId}: ${m.text}`,
              ),
            ].join('\n');

      const blob = new Blob([content], {
        type: format === 'json' ? 'application/json' : 'text/plain',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chatme-export-${profile.username}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback(`Downloaded decrypted ${format.toUpperCase()} export!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setSaving(false);
    }
  };

  const tabs: { id: TabKey; label: string; icon: React.ReactNode }[] = [
    { id: 'profile', label: 'Profile & @Handle', icon: <UserCheck className="w-4 h-4" /> },
    { id: 'privacy', label: 'Privacy & Security', icon: <Shield className="w-4 h-4" /> },
    { id: 'sessions', label: 'Active Devices', icon: <MonitorSmartphone className="w-4 h-4" /> },
    { id: 'activity', label: 'Account History', icon: <Activity className="w-4 h-4" /> },
    { id: 'storage', label: 'Data & Export', icon: <Database className="w-4 h-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl h-[88vh] rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div>
            <h2 className="font-bold text-base">Account, Privacy & History Center</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              @{profile.username} • {profile.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 flex flex-col sm:flex-row min-h-0">
          {/* Sidebar */}
          <div className="sm:w-56 border-b sm:border-b-0 sm:border-r border-[var(--border-subtle)] p-2 flex sm:flex-col gap-1 overflow-x-auto shrink-0 bg-[var(--bg-elevated)]/40">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setFeedback(null);
                  setError(null);
                }}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-emerald-500/15 text-emerald-500 font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {feedback && (
              <div className="text-xs text-emerald-500 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2.5">
                {feedback}
              </div>
            )}
            {error && (
              <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5">
                {error}
              </div>
            )}

            {tab === 'profile' && (
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="flex items-center gap-4">
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt={profile.displayName}
                      className="w-16 h-16 rounded-full object-cover border border-[var(--border-subtle)]"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-emerald-500/20 text-emerald-500 text-xl font-bold flex items-center justify-center">
                      {profile.displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <label className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium cursor-pointer">
                    Upload Avatar
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleAvatarUpload(f);
                      }}
                    />
                  </label>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <label className="block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">Display Name</span>
                    <input
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">
                      @username (14-day cooldown)
                    </span>
                    <input
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value.toLowerCase())}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-4 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">Emoji</span>
                    <input
                      value={statusEmoji}
                      onChange={(e) => setStatusEmoji(e.target.value)}
                      placeholder="💬"
                      maxLength={8}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm text-center"
                    />
                  </label>
                  <label className="col-span-3 block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">Status Line</span>
                    <input
                      value={statusText}
                      onChange={(e) => setStatusText(e.target.value)}
                      maxLength={80}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Bio / About</span>
                  <textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    maxLength={280}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm resize-none"
                  />
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Profile Changes'}
                </button>

                {usernameHistory.length > 0 && (
                  <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                      Past Username Changes
                    </h3>
                    <div className="space-y-1.5">
                      {usernameHistory.map((h) => (
                        <div
                          key={h.id}
                          className="text-xs flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--bg-elevated)]"
                        >
                          <span>
                            <code>@{h.oldUsername}</code> → <code>@{h.newUsername}</code>
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            {new Date(h.changedAt).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            )}

            {tab === 'privacy' && (
              <div className="space-y-5">
                <div className="grid sm:grid-cols-2 gap-4">
                  {(
                    [
                      ['Last Seen & Online', 'lastSeenVisibility'],
                      ['Profile Photo', 'profilePhotoVisibility'],
                      ['Bio Visibility', 'bioVisibility'],
                    ] as const
                  ).map(([label, key]) => (
                    <label key={key} className="block space-y-1">
                      <span className="text-xs text-[var(--text-secondary)]">{label}</span>
                      <select
                        value={settings[key]}
                        onChange={(e) =>
                          handleUpdateSetting({
                            [key]: e.target.value as 'everyone' | 'contacts' | 'nobody',
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                      >
                        <option value="everyone">Everyone</option>
                        <option value="contacts">My Contacts</option>
                        <option value="nobody">Nobody</option>
                      </select>
                    </label>
                  ))}

                  <label className="block space-y-1">
                    <span className="text-xs text-[var(--text-secondary)]">
                      Message Requests Policy
                    </span>
                    <select
                      value={settings.messageRequestPolicy}
                      onChange={(e) =>
                        handleUpdateSetting({
                          messageRequestPolicy: e.target.value as
                            | 'everyone'
                            | 'contacts_only'
                            | 'request_approval',
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm"
                    >
                      <option value="request_approval">Require Approval for Strangers</option>
                      <option value="everyone">Allow Everyone Directly</option>
                      <option value="contacts_only">Contacts Only</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-2.5">
                  {(
                    [
                      ['Read Receipts (Blue Ticks)', 'readReceiptsEnabled'],
                      ['Typing Indicators', 'typingIndicatorsEnabled'],
                      ['Discoverable via @username Search', 'usernameSearchable'],
                      ['Press Enter to Send Messages', 'enterToSend'],
                    ] as const
                  ).map(([label, key]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      <span className="text-sm">{label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(settings[key])}
                        onChange={(e) => handleUpdateSetting({ [key]: e.target.checked })}
                        className="w-4 h-4 accent-emerald-600"
                      />
                    </label>
                  ))}
                </div>

                <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Lock className="w-4 h-4 text-emerald-500" /> Update E2EE Key Backup PIN
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value)}
                      placeholder="New Recovery PIN (6+ chars)"
                      className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleChangeRecoveryPin}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Update PIN
                    </button>
                  </div>
                </div>

                {blockedUsers.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase">
                      Blocked Users ({blockedUsers.length})
                    </h3>
                    {blockedUsers.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-elevated)] text-sm"
                      >
                        <span>
                          {b.peer.displayName}{' '}
                          <span className="text-xs text-[var(--text-secondary)]">
                            @{b.peer.username}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/relationships/${b.peer.id}`, {
                              method: 'POST',
                              body: JSON.stringify({ action: 'unblock' }),
                            });
                            setBlockedUsers((prev) => prev.filter((x) => x.id !== b.id));
                          }}
                          className="text-xs text-emerald-500 hover:underline cursor-pointer"
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'sessions' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Every logged-in browser and device connected to your account.
                  </p>
                  <button
                    type="button"
                    onClick={handleRevokeAllOthers}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-500 text-xs font-semibold hover:bg-rose-500/20 cursor-pointer"
                  >
                    Sign Out All Other Devices
                  </button>
                </div>

                <div className="space-y-2.5">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                    >
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-[var(--bg-panel)] text-[var(--text-secondary)]">
                          {s.deviceType === 'mobile' ? (
                            <Smartphone className="w-5 h-5" />
                          ) : (
                            <Laptop className="w-5 h-5" />
                          )}
                        </div>
                        <div className="text-xs space-y-0.5">
                          <div className="flex items-center gap-2 font-semibold text-sm">
                            <span>{s.deviceName}</span>
                            {s.isCurrent && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px]">
                                This Device
                              </span>
                            )}
                            {s.revokedAt && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500 text-[10px]">
                                Revoked
                              </span>
                            )}
                          </div>
                          <p className="text-[var(--text-secondary)]">
                            {s.browser} • {s.os} • IP: {s.ipMasked}
                            {s.country ? ` (${s.city ? `${s.city}, ` : ''}${s.country})` : ''}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            Last active: {new Date(s.lastActiveAt).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      {!s.revokedAt && !s.isCurrent && (
                        <button
                          type="button"
                          onClick={() => handleRevokeSession(s.id)}
                          className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-500 text-xs font-medium hover:bg-rose-500/10 cursor-pointer"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'activity' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Immutable chronological history of security, profile, and account actions.
                  </p>
                  <select
                    value={auditFilter}
                    onChange={(e) => setAuditFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs"
                  >
                    <option value="">All Events</option>
                    {AUDIT_EVENT_TYPES.map((ev) => (
                      <option key={ev} value={ev}>
                        {ev.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs flex items-start justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <span className="inline-block font-semibold uppercase tracking-wide text-emerald-500">
                          {log.eventType.replace(/_/g, ' ')}
                        </span>
                        {Object.keys(log.changesSummary).length > 0 && (
                          <p className="text-[var(--text-primary)] font-mono text-[11px]">
                            {JSON.stringify(log.changesSummary)}
                          </p>
                        )}
                        <p className="text-[var(--text-secondary)]">
                          {log.userAgentSummary || 'Device'} • IP: {log.ipMasked || 'masked'}
                        </p>
                      </div>
                      <span className="text-[var(--text-secondary)] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'storage' && (
              <div className="space-y-5">
                <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold">Local IndexedDB Message Cache</h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {cachedMessageCount} decrypted message(s) cached locally for instant scroll &
                      offline search.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await clearAllLocalCaches();
                      setCachedMessageCount(0);
                      setFeedback('Local message cache cleared (server encrypted data intact).');
                    }}
                    className="px-3 py-2 rounded-xl border border-rose-500/40 text-rose-500 text-xs font-medium flex items-center gap-1.5 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" /> Clear Cache
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold">Download Your Information</h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Export your complete profile, session logs, audit history, and decrypted
                      messages directly in your browser.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleExportAccount('json')}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-4 h-4" /> Export Full JSON
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleExportAccount('txt')}
                      className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-4 h-4" /> Export Readable TXT
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
