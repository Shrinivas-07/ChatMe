import {
  Archive,
  BellOff,
  LogOut,
  MessageSquarePlus,
  Pin,
  Search,
  Settings,
  Star,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import { useAuthStore } from '../../stores/auth.store';
import { useChatStore } from '../../stores/chat.store';
import { formatSidebarTime } from '../../utils/date';

interface SidebarProps {
  onOpenNewChat: () => void;
  onOpenSettings: () => void;
  onOpenStarred: () => void;
}

export function Sidebar({ onOpenNewChat, onOpenSettings, onOpenStarred }: SidebarProps) {
  const { profile, serverStatus, signOut } = useAuthStore();
  const {
    conversations,
    activeConversationId,
    setActiveConversation,
    socketConnected,
    typingByConversation,
  } = useChatStore();

  const [tab, setTab] = useState<'chats' | 'requests' | 'archived'>('chats');
  const [search, setSearch] = useState('');

  const requestCount = conversations.filter((c) => c.memberStatus === 'request').length;

  const filtered = conversations.filter((conv) => {
    if (tab === 'requests') return conv.memberStatus === 'request';
    if (tab === 'archived') return conv.memberStatus === 'active' && conv.isArchived;
    return conv.memberStatus === 'active' && !conv.isArchived;
  }).filter((conv) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      (conv.peer?.displayName ?? '').toLowerCase().includes(q) ||
      (conv.peer?.username ?? '').toLowerCase().includes(q) ||
      (conv.lastMessagePreview ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <aside
      className={`w-full md:w-88 lg:w-96 border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col h-full shrink-0 ${
        activeConversationId ? 'hidden md:flex' : 'flex'
      }`}
    >
      {/* Top Bar */}
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
        >
          {profile?.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={profile.displayName}
              className="w-9 h-9 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-500 font-bold flex items-center justify-center shrink-0">
              {profile?.displayName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold truncate">{profile?.displayName}</p>
            <p className="text-[11px] text-[var(--text-secondary)] truncate">
              @{profile?.username}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenNewChat}
            title="New Chat by @username"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-emerald-500 cursor-pointer"
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onOpenStarred}
            title="Starred Messages"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Star className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Account, Privacy & History"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => signOut()}
            title="Sign Out"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Connection / Render Warm-up Status Pill */}
      {(!socketConnected || serverStatus === 'warming') && (
        <div className="px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/25 text-[11px] flex items-center justify-between text-amber-500">
          <span className="flex items-center gap-1.5">
            {serverStatus === 'warming' ? (
              <>
                <Wifi className="w-3.5 h-3.5 animate-pulse" /> Waking real-time gateway...
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5" /> Reconnecting (messages queued locally)
              </>
            )}
          </span>
        </div>
      )}

      {/* Search */}
      <div className="p-3 space-y-2.5 border-b border-[var(--border-subtle)]">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter chats or previews..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="flex gap-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('chats')}
            className={`flex-1 py-1.5 rounded-lg cursor-pointer ${
              tab === 'chats'
                ? 'bg-emerald-500/15 text-emerald-500 font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            Chats
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`flex-1 py-1.5 rounded-lg cursor-pointer ${
              tab === 'requests'
                ? 'bg-emerald-500/15 text-emerald-500 font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            Requests {requestCount > 0 ? `(${requestCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('archived')}
            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer ${
              tab === 'archived'
                ? 'bg-emerald-500/15 text-emerald-500 font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]/50">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-secondary)] space-y-3">
            <p>No conversations here yet.</p>
            <button
              type="button"
              onClick={onOpenNewChat}
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold cursor-pointer"
            >
              Find Someone by @username
            </button>
          </div>
        ) : (
          filtered.map((conv) => {
            const selected = conv.id === activeConversationId;
            const isTyping = (typingByConversation[conv.id]?.length ?? 0) > 0;
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => setActiveConversation(conv.id)}
                className={`w-full px-4 py-3 flex items-center gap-3 text-left transition cursor-pointer ${
                  selected ? 'bg-[var(--bg-elevated)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="relative shrink-0">
                  {conv.peer?.avatarUrl ? (
                    <img
                      src={conv.peer.avatarUrl}
                      alt={conv.peer.displayName}
                      className="w-11 h-11 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-emerald-500/20 text-emerald-500 font-bold flex items-center justify-center">
                      {(conv.peer?.displayName || conv.title || '?').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  {conv.peer?.isOnline && (
                    <span className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-[var(--bg-panel)] absolute bottom-0 right-0" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">
                      {conv.peer?.displayName || conv.title}
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)] shrink-0">
                      {formatSidebarTime(conv.lastMessageAt)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {isTyping ? (
                        <span className="text-emerald-500 font-medium">typing...</span>
                      ) : (
                        conv.lastMessagePreview || `@${conv.peer?.username ?? ''}`
                      )}
                    </p>
                    <div className="flex items-center gap-1 shrink-0">
                      {conv.isPinned && <Pin className="w-3 h-3 text-[var(--text-secondary)]" />}
                      {conv.isMuted && <BellOff className="w-3 h-3 text-[var(--text-secondary)]" />}
                      {conv.unreadCount > 0 && (
                        <span className="px-1.5 min-w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
