import { Lock, Mail, MessageSquareLock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { isSupabaseWebConfigured, supabase } from '../../lib/supabase';
import { useAuthStore } from '../../stores/auth.store';

export function AuthScreen() {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refreshAccount = useAuthStore((s) => s.refreshAccount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === 'signin') {
        const { error: authErr } = await supabase.auth.signInWithPassword({ email, password });
        if (authErr) throw authErr;
        await refreshAccount();
      } else if (mode === 'signup') {
        const { data, error: authErr } = await supabase.auth.signUp({ email, password });
        if (authErr) throw authErr;
        if (data.session) {
          await refreshAccount();
        } else {
          setMessage(
            'Account created! Check your email inbox to confirm your address, then sign in.',
          );
          setMode('signin');
        }
      } else {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        });
        if (resetErr) throw resetErr;
        setMessage('Password reset link sent to your email.');
        setMode('signin');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-app)]">
      <div className="w-full max-w-md rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <MessageSquareLock className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">ChatMe</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              End-to-End Encrypted Real-Time Messaging
            </p>
          </div>
        </div>

        {!isSupabaseWebConfigured && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs space-y-1.5">
            <p className="font-semibold text-amber-500">Supabase Setup Required</p>
            <p className="text-[var(--text-secondary)]">
              Copy <code>apps/web/.env.example</code> to <code>apps/web/.env</code> and add your{' '}
              <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.
            </p>
          </div>
        )}

        <div className="flex rounded-xl bg-[var(--bg-elevated)] p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
            }}
            className={`flex-1 py-2 rounded-lg transition ${
              mode === 'signin'
                ? 'bg-[var(--bg-panel)] shadow-sm text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 py-2 rounded-lg transition ${
              mode === 'signup'
                ? 'bg-[var(--bg-panel)] shadow-sm text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Email Address</span>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>
          </label>

          {mode !== 'reset' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Password</span>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>
            </label>
          )}

          {error && (
            <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}
          {message && (
            <div className="text-xs text-emerald-500 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2">
              {message}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !isSupabaseWebConfigured}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition cursor-pointer"
          >
            {loading
              ? 'Please wait...'
              : mode === 'signin'
                ? 'Sign In'
                : mode === 'signup'
                  ? 'Create Encrypted Account'
                  : 'Send Reset Link'}
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)]">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500" /> Zero-plaintext DB
          </span>
          <button
            type="button"
            onClick={() => setMode(mode === 'reset' ? 'signin' : 'reset')}
            className="hover:text-emerald-500 cursor-pointer"
          >
            {mode === 'reset' ? 'Back to Sign In' : 'Forgot password?'}
          </button>
        </div>
      </div>
    </div>
  );
}
