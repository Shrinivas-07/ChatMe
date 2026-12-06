import { normalizeUsername } from '@chatme/shared';
import { AtSign, CheckCircle2, KeyRound, Loader2, ShieldAlert, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, getOrCreateDeviceSessionToken } from '../../lib/api';
import { generateIdentityKeyPair, wrapPrivateKeyWithPin } from '../../lib/crypto';
import { useAuthStore } from '../../stores/auth.store';

export function OnboardingModal() {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<{
    available: boolean;
    reason?: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { authUserId, setUnlockedKeys, refreshAccount, signOut } = useAuthStore();

  useEffect(() => {
    const clean = normalizeUsername(username);
    if (clean.length < 3) {
      setAvailability(null);
      return;
    }
    const timer = setTimeout(async () => {
      setChecking(true);
      try {
        const res = await apiFetch<{ available: boolean; reason?: string }>(
          `/api/users/username-available?username=${encodeURIComponent(clean)}`,
        );
        setAvailability(res);
      } catch {
        setAvailability(null);
      } finally {
        setChecking(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUserId) return;
    if (pin.length < 6) {
      setError('Recovery PIN must be at least 6 characters/digits');
      return;
    }
    if (pin !== confirmPin) {
      setError('Recovery PINs do not match');
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const cleanUsername = normalizeUsername(username);
      const bundle = await generateIdentityKeyPair();
      const backup = await wrapPrivateKeyWithPin(bundle.privateKeyBase64, pin);
      const deviceId = getOrCreateDeviceSessionToken().slice(0, 24);

      await apiFetch('/api/me/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          username: cleanUsername,
          displayName: displayName.trim(),
          bio: bio.trim(),
          publicIdentityKey: bundle.publicKeyBase64,
          fingerprintSha256: bundle.fingerprintSha256,
          deviceId,
          keyBackup: backup,
        }),
      });

      await setUnlockedKeys({
        userId: authUserId,
        deviceId,
        publicKeyBase64: bundle.publicKeyBase64,
        privateKeyBase64: bundle.privateKeyBase64,
        fingerprintSha256: bundle.fingerprintSha256,
      });

      await refreshAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-app)]">
      <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold">Complete Your Profile & Keys</h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Claim your unique <code>@username</code> and protect your encrypted chats with a
              Recovery PIN.
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOut()}
            className="text-xs text-[var(--text-secondary)] hover:text-rose-500 cursor-pointer"
          >
            Sign Out
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Unique Username
            </span>
            <div className="relative">
              <AtSign className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="your_username"
                className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
              />
              {checking && (
                <Loader2 className="w-4 h-4 animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
              )}
              {!checking && availability?.available && (
                <CheckCircle2 className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-emerald-500" />
              )}
            </div>
            {availability && !availability.available && (
              <p className="text-xs text-rose-500">
                {availability.reason || 'That username is already taken'}
              </p>
            )}
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Display Name</span>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="text"
                required
                maxLength={64}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your Name"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Bio (Optional)</span>
            <textarea
              rows={2}
              maxLength={280}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Hey there! I am using ChatMe."
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500 resize-none"
            />
          </label>

          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 space-y-3">
            <div className="flex items-start gap-2 text-xs">
              <KeyRound className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <p className="text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">Recovery PIN:</strong> Your private
                encryption key is wrapped locally with this PIN before backup. Neither ChatMe nor
                the database can see your PIN or read your messages.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="password"
                required
                minLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Recovery PIN (6+ chars)"
                className="px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
              />
              <input
                type="password"
                required
                minLength={6}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                placeholder="Confirm PIN"
                className="px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || (availability !== null && !availability.available)}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition cursor-pointer"
          >
            {submitting ? 'Generating Encryption Keys...' : 'Finish & Enter ChatMe'}
          </button>
        </form>
      </div>
    </div>
  );
}
