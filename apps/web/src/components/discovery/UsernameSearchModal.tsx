import type { UserPublicProfileDTO } from '@chatme/shared';
import { AtSign, Loader2, MessageSquarePlus, Search, UserPlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { generateRoomKey, wrapRoomKeyForPeer } from '../../lib/crypto';
import { localDb } from '../../lib/db';
import { useAuthStore } from '../../stores/auth.store';
import { useChatStore } from '../../stores/chat.store';

interface UsernameSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function UsernameSearchModal({ open, onClose }: UsernameSearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserPublicProfileDTO[]>([]);
  const [searching, setSearching] = useState(false);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { authUserId, privateKeyBase64, publicKeyBase64 } = useAuthStore();
  const { loadConversations, setActiveConversation } = useChatStore();

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim().replace(/^@+/, '');
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      setError(null);
      try {
        const res = await apiFetch<{ users: UserPublicProfileDTO[] }>(
          `/api/users/search?q=${encodeURIComponent(trimmed)}`,
        );
        setResults(res.users);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed');
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const handleStartChat = async (target: UserPublicProfileDTO) => {
    if (!authUserId || !privateKeyBase64 || !publicKeyBase64) {
      setError('Please unlock your encryption keys first.');
      return;
    }
    if (!target.publicIdentityKey) {
      setError('This user has not published encryption keys yet.');
      return;
    }

    setStartingUserId(target.id);
    setError(null);
    try {
      const roomKey = await generateRoomKey();
      const [wrappedForSelf, wrappedForPeer] = await Promise.all([
        wrapRoomKeyForPeer(roomKey, privateKeyBase64, publicKeyBase64),
        wrapRoomKeyForPeer(roomKey, privateKeyBase64, target.publicIdentityKey),
      ]);

      const { conversationId, created } = await apiFetch<{
        conversationId: string;
        created: boolean;
      }>('/api/conversations/dm', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: target.id,
          envelopes: [
            {
              userId: authUserId,
              wrappedRoomKey: wrappedForSelf,
              senderPublicKey: publicKeyBase64,
              keyVersion: 1,
            },
            {
              userId: target.id,
              wrappedRoomKey: wrappedForPeer,
              senderPublicKey: publicKeyBase64,
              keyVersion: 1,
            },
          ],
        }),
      });

      if (created) {
        await localDb.roomKeys.put({
          id: `${conversationId}:1`,
          conversationId,
          keyVersion: 1,
          roomKeyBase64: roomKey,
        });
      }

      await loadConversations();
      setActiveConversation(conversationId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start chat');
    } finally {
      setStartingUserId(null);
    }
  };

  const handleAddContact = async (targetUserId: string) => {
    try {
      await apiFetch(`/api/relationships/${targetUserId}`, {
        method: 'POST',
        body: JSON.stringify({ action: 'request' }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send request');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-base">Find People by @username</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Search unique handles to start an end-to-end encrypted chat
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

        <div className="p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type @username (at least 2 characters)..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500"
            />
            {searching && (
              <Loader2 className="w-4 h-4 animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
            )}
          </div>

          {error && (
            <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <div className="max-h-80 overflow-y-auto space-y-2">
            {results.length === 0 && query.trim().length >= 2 && !searching && (
              <p className="text-center text-xs text-[var(--text-secondary)] py-8">
                No searchable accounts matched &ldquo;{query}&rdquo;
              </p>
            )}

            {results.map((user) => (
              <div
                key={user.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {user.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.displayName}
                      className="w-10 h-10 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-500 font-semibold flex items-center justify-center shrink-0">
                      {user.displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{user.displayName}</p>
                    <p className="text-xs text-[var(--text-secondary)] flex items-center gap-0.5 truncate">
                      <AtSign className="w-3 h-3" />
                      {user.username}
                      {user.statusEmoji && <span className="ml-1">{user.statusEmoji}</span>}
                    </p>
                    {user.bio && (
                      <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                        {user.bio}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAddContact(user.id)}
                    title="Send contact request"
                    className="p-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={startingUserId === user.id}
                    onClick={() => handleStartChat(user)}
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <MessageSquarePlus className="w-4 h-4" />
                    {startingUserId === user.id ? 'Opening...' : 'Chat'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
