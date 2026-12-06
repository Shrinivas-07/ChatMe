import { KeyRound, LockKeyhole, LogOut } from 'lucide-react';
import { useState } from 'react';
import { useAuthStore } from '../../stores/auth.store';

export function UnlockKeysModal() {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { profile, unlockKeysWithPin, signOut } = useAuthStore();

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await unlockKeysWithPin(pin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock keys');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-2xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <LockKeyhole className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Unlock Encrypted Chats</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Signed in as @{profile?.username}. Enter your Recovery PIN to restore keys on this
              browser.
            </p>
          </div>
        </div>

        <form onSubmit={handleUnlock} className="space-y-4">
          <div className="relative">
            <KeyRound className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              type="password"
              required
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter Recovery PIN"
              className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Decrypting Key Backup...' : 'Unlock Messages'}
            </button>
            <button
              type="button"
              onClick={() => signOut()}
              className="px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
