import type { MessageDTO } from '@chatme/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive,
  ArrowDown,
  BellOff,
  Calendar,
  Eraser,
  Lock,
  MoreVertical,
  Palette,
  Paperclip,
  Pin,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smile,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { encryptFileForUpload, encryptMessageText } from '../../lib/crypto';
import { localDb, type CachedMessage } from '../../lib/db';
import { getChatSocket } from '../../lib/socket';
import { useAuthStore } from '../../stores/auth.store';
import { useChatStore } from '../../stores/chat.store';
import { formatDateDividerLabel, formatLastSeen, getLocalDateKey } from '../../utils/date';
import { MessageBubble } from './MessageBubble';
import { SafetyNumberModal } from './SafetyNumberModal';

interface ChatViewportProps {
  onOpenThemeStudio: () => void;
}

const COMPOSER_EMOJIS = ['😀', '😂', '❤️', '🔥', '👍', '🎉', '🙏', '✨', '😎', '🤔'];

export function ChatViewport({ onOpenThemeStudio }: ChatViewportProps) {
  const { authUserId, settings, publicKeyBase64 } = useAuthStore();
  const {
    conversations,
    activeConversationId,
    typingByConversation,
    replyingTo,
    editingMessage,
    setReplyingTo,
    setEditingMessage,
    decryptAndCacheMessages,
    sendEncryptedMessage,
    loadConversations,
    ensureRoomKey,
    setActiveConversation,
  } = useChatStore();

  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? null;

  const [draft, setDraft] = useState('');
  const [hasOlder, setHasOlder] = useState(true);
  const [hasNewer, setHasNewer] = useState(false);
  const [loadingSlice, setLoadingSlice] = useState(false);
  const [stickyDateLabel, setStickyDateLabel] = useState<string>('');
  const [showJumpPicker, setShowJumpPicker] = useState(false);
  const [jumpDate, setJumpDate] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [localSearch, setLocalSearch] = useState('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);

  // Reactive read from IndexedDB sorted by seqNum
  const rawMessages = useLiveQuery(
    async () => {
      if (!activeConversationId) return [];
      const rows = await localDb.messages
        .where('[conversationId+seqNum]')
        .between([activeConversationId, 0], [activeConversationId, Number.MAX_SAFE_INTEGER])
        .toArray();
      return rows.sort((a, b) => a.seqNum - b.seqNum);
    },
    [activeConversationId],
    [] as CachedMessage[],
  );

  const visibleMessages = useMemo(() => {
    if (!localSearch.trim()) return rawMessages;
    const q = localSearch.trim().toLowerCase();
    return rawMessages.filter((m) => m.plaintext.toLowerCase().includes(q));
  }, [rawMessages, localSearch]);

  const messageMap = useMemo(() => new Map(rawMessages.map((m) => [m.id, m])), [rawMessages]);

  // Populate draft when editing a message
  useEffect(() => {
    if (editingMessage) {
      setDraft(editingMessage.plaintext);
    }
  }, [editingMessage]);

  // Initial fetch + mark read when conversation switches
  useEffect(() => {
    if (!activeConversationId) return;
    let cancelled = false;

    const loadInitial = async () => {
      setLoadingSlice(true);
      setHasNewer(false);
      setShowJumpPicker(false);
      setShowSearchBar(false);
      setLocalSearch('');

      try {
        const res = await apiFetch<{
          messages: MessageDTO[];
          hasOlder: boolean;
          hasNewer: boolean;
        }>(`/api/conversations/${activeConversationId}/messages?limit=40`);

        if (cancelled) return;
        await decryptAndCacheMessages(activeConversationId, res.messages);
        setHasOlder(res.hasOlder);
        setHasNewer(res.hasNewer);

        const latest = res.messages[res.messages.length - 1];
        const socket = getChatSocket();
        if (latest && socket?.connected) {
          socket.emit('message:read', {
            conversationId: activeConversationId,
            upToSeq: latest.seqNum,
          });
        }

        requestAnimationFrame(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }
        });
      } finally {
        if (!cancelled) setLoadingSlice(false);
      }
    };

    loadInitial();
    return () => {
      cancelled = true;
    };
  }, [activeConversationId, decryptAndCacheMessages]);

  const updateStickyDateFromScroll = () => {
    const el = scrollRef.current;
    if (!el) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 240 || hasNewer);

    const dividers = el.querySelectorAll<HTMLElement>('[data-date-divider]');
    let current = '';
    for (const div of dividers) {
      if (div.offsetTop <= el.scrollTop + 40) {
        current = div.dataset.dateDivider || '';
      } else {
        break;
      }
    }
    if (!current && dividers[0]) {
      current = dividers[0].dataset.dateDivider || '';
    }
    if (current) setStickyDateLabel(current);
  };

  const loadOlderHistory = async () => {
    if (!activeConversationId || loadingSlice || !hasOlder || rawMessages.length === 0) return;
    const oldestSeq = Math.floor(rawMessages[0]!.seqNum);
    if (oldestSeq <= 1) {
      setHasOlder(false);
      return;
    }

    const el = scrollRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const prevScrollTop = el?.scrollTop ?? 0;

    setLoadingSlice(true);
    try {
      const res = await apiFetch<{
        messages: MessageDTO[];
        hasOlder: boolean;
      }>(`/api/conversations/${activeConversationId}/messages?beforeSeq=${oldestSeq}&limit=40`);

      await decryptAndCacheMessages(activeConversationId, res.messages);
      setHasOlder(res.hasOlder);

      requestAnimationFrame(() => {
        if (el) {
          const delta = el.scrollHeight - prevScrollHeight;
          el.scrollTop = prevScrollTop + delta;
        }
      });
    } finally {
      setLoadingSlice(false);
    }
  };

  const loadNewerHistory = async () => {
    if (!activeConversationId || loadingSlice || !hasNewer || rawMessages.length === 0) return;
    const newestSeq = Math.floor(rawMessages[rawMessages.length - 1]!.seqNum);
    setLoadingSlice(true);
    try {
      const res = await apiFetch<{
        messages: MessageDTO[];
        hasNewer: boolean;
      }>(`/api/conversations/${activeConversationId}/messages?afterSeq=${newestSeq}&limit=40`);
      await decryptAndCacheMessages(activeConversationId, res.messages);
      setHasNewer(res.hasNewer);
    } finally {
      setLoadingSlice(false);
    }
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    updateStickyDateFromScroll();

    if (el.scrollTop < 120 && hasOlder && !loadingSlice) {
      loadOlderHistory();
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight < 120 && hasNewer && !loadingSlice) {
      loadNewerHistory();
    }
  };

  const handleJumpToDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversationId || !jumpDate) return;
    setLoadingSlice(true);
    setShowJumpPicker(false);

    try {
      const tzOffsetMinutes = new Date().getTimezoneOffset();
      const res = await apiFetch<{
        messages: MessageDTO[];
        anchorMessageId?: string;
        hasOlder: boolean;
        hasNewer: boolean;
      }>(
        `/api/conversations/${activeConversationId}/jump-to-date?date=${encodeURIComponent(
          jumpDate,
        )}&tzOffsetMinutes=${tzOffsetMinutes}`,
      );

      await decryptAndCacheMessages(activeConversationId, res.messages);
      setHasOlder(res.hasOlder);
      setHasNewer(res.hasNewer);

      if (res.anchorMessageId) {
        setTimeout(() => jumpToMessageElement(res.anchorMessageId!), 100);
      }
    } finally {
      setLoadingSlice(false);
    }
  };

  const jumpToMessageElement = (messageId: string) => {
    const target = document.getElementById(`msg-${messageId}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(messageId);
      setTimeout(() => setHighlightedMsgId(null), 1900);
    }
  };

  const scrollToLatestBottom = async () => {
    if (hasNewer && activeConversationId) {
      const res = await apiFetch<{ messages: MessageDTO[]; hasOlder: boolean; hasNewer: boolean }>(
        `/api/conversations/${activeConversationId}/messages?limit=40`,
      );
      await decryptAndCacheMessages(activeConversationId, res.messages);
      setHasOlder(res.hasOlder);
      setHasNewer(res.hasNewer);
    }
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    });
  };

  const emitTyping = (typing: boolean) => {
    if (!activeConversationId) return;
    const socket = getChatSocket();
    if (!socket?.connected) return;
    if (typing && !isTypingRef.current) {
      isTypingRef.current = true;
      socket.emit('typing:start', { conversationId: activeConversationId });
    } else if (!typing && isTypingRef.current) {
      isTypingRef.current = false;
      socket.emit('typing:stop', { conversationId: activeConversationId });
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    emitTyping(true);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => emitTyping(false), 1800);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeConversationId) return;
    const text = draft.trim();
    if (!text) return;

    emitTyping(false);
    setDraft('');

    if (editingMessage) {
      const conv = activeConv!;
      const roomKey = await ensureRoomKey(conv);
      if (!roomKey) return;
      const { ciphertext, iv } = await encryptMessageText(text, roomKey);
      await apiFetch(`/api/messages/${editingMessage.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ciphertext, iv }),
      });
      await localDb.messages.update(editingMessage.id, {
        plaintext: text,
        ciphertext,
        iv,
        isEdited: true,
        editedAt: new Date().toISOString(),
      });
      setEditingMessage(null);
      return;
    }

    const replyId = replyingTo?.id ?? null;
    setReplyingTo(null);
    await sendEncryptedMessage({
      conversationId: activeConversationId,
      plaintext: text,
      replyToMessageId: replyId,
    });
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    });
  };

  const handleAttachFile = async (file: File) => {
    if (!activeConv) return;
    setUploadingFile(true);
    try {
      const roomKey = await ensureRoomKey(activeConv);
      if (!roomKey) return;

      const buffer = await file.arrayBuffer();
      const { encryptedBlob, fileKeyBase64, fileIvBase64, sha256Checksum } =
        await encryptFileForUpload(buffer);

      const metaCipher = await encryptMessageText(
        JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileKeyBase64,
          fileIvBase64,
        }),
        roomKey,
      );

      const signed = await apiFetch<{ signedUrl: string; bucket: string; path: string }>(
        '/api/storage/sign-upload',
        {
          method: 'POST',
          body: JSON.stringify({ bucket: 'encrypted-media', extension: 'enc' }),
        },
      );

      await fetch(signed.signedUrl, {
        method: 'PUT',
        body: encryptedBlob,
        headers: { 'Content-Type': 'application/octet-stream' },
      });

      const msgType = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'file';

      await sendEncryptedMessage({
        conversationId: activeConv.id,
        plaintext: file.name,
        messageType: msgType,
        attachments: [
          {
            storageBucket: signed.bucket,
            storagePath: signed.path,
            encryptedMetadata: metaCipher.ciphertext,
            metadataIv: metaCipher.iv,
            sizeBytes: file.size,
            sha256Checksum,
          },
        ],
      });
    } finally {
      setUploadingFile(false);
    }
  };

  if (!activeConv) {
    return (
      <div className="flex-1 hidden md:flex flex-col items-center justify-center p-8 text-center bg-[var(--bg-app)]">
        <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mb-4">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold">Select a Chat or Search by @username</h2>
        <p className="text-sm text-[var(--text-secondary)] max-w-md mt-2">
          All messages are end-to-end encrypted in your browser before leaving your device.
          Customize each chat&apos;s theme, search history by date, and manage every account detail.
        </p>
      </div>
    );
  }

  const peer = activeConv.peer;
  const typingPeers = typingByConversation[activeConv.id] ?? [];
  const activeTheme = activeConv.customTheme;

  const wallpaperStyle: React.CSSProperties = activeTheme
    ? activeTheme.bgType === 'image'
      ? {
          backgroundImage: `url(${activeTheme.bgValue})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          filter: activeTheme.bgBlur > 0 ? `blur(${activeTheme.bgBlur}px)` : undefined,
          opacity: activeTheme.bgOpacity,
        }
      : { background: activeTheme.bgValue, opacity: activeTheme.bgOpacity }
    : {};

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full relative bg-[var(--bg-app)]">
      {/* Chat Header */}
      <header className="px-4 py-3 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActiveConversation(null)}
            className="md:hidden text-xs px-2 py-1 rounded-lg bg-[var(--bg-elevated)]"
          >
            Back
          </button>
          {peer?.avatarUrl ? (
            <img
              src={peer.avatarUrl}
              alt={peer.displayName}
              className="w-10 h-10 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-500 font-bold flex items-center justify-center shrink-0">
              {(peer?.displayName || activeConv.title || '?').slice(0, 1).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold text-sm truncate">
                {peer?.displayName || activeConv.title}
              </h2>
              <span className="text-[11px] text-[var(--text-secondary)]">
                @{peer?.username}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {typingPeers.length > 0 ? (
                <span className="text-emerald-500 font-medium">typing...</span>
              ) : peer?.isOnline ? (
                <span className="text-emerald-500">online</span>
              ) : (
                formatLastSeen(peer?.lastSeenAt ?? null)
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 relative">
          <button
            type="button"
            onClick={() => setShowSearchBar((v) => !v)}
            title="Search inside decrypted chat"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowJumpPicker((v) => !v)}
            title="Jump to Date"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Calendar className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenThemeStudio}
            title="Custom Chat Theme"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Palette className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-11 z-40 w-52 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-xl p-1.5 text-xs space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setSafetyOpen(true);
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-500" /> Verify Security Code
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/conversations/${activeConv.id}/flags`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isPinned: !activeConv.isPinned }),
                  });
                  await loadConversations();
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
              >
                <Pin className="w-4 h-4" /> {activeConv.isPinned ? 'Unpin Chat' : 'Pin Chat'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/conversations/${activeConv.id}/flags`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isMuted: !activeConv.isMuted }),
                  });
                  await loadConversations();
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
              >
                <BellOff className="w-4 h-4" /> {activeConv.isMuted ? 'Unmute' : 'Mute'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/conversations/${activeConv.id}/flags`, {
                    method: 'PATCH',
                    body: JSON.stringify({ isArchived: !activeConv.isArchived }),
                  });
                  await loadConversations();
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
              >
                <Archive className="w-4 h-4" />{' '}
                {activeConv.isArchived ? 'Unarchive Chat' : 'Archive Chat'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/conversations/${activeConv.id}/clear`, { method: 'POST' });
                  await localDb.messages.where('conversationId').equals(activeConv.id).delete();
                  await loadConversations();
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
              >
                <Eraser className="w-4 h-4" /> Clear Chat History (Me)
              </button>
              {peer && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/relationships/${peer.id}`, {
                      method: 'POST',
                      body: JSON.stringify({ action: 'block' }),
                    });
                    setMenuOpen(false);
                    await loadConversations();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center gap-2 cursor-pointer"
                >
                  <ShieldAlert className="w-4 h-4" /> Block @{peer.username}
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* In-Chat Search / Jump-to-Date Bar */}
      {showSearchBar && (
        <div className="px-4 py-2 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] flex items-center gap-2 z-20">
          <Search className="w-4 h-4 text-[var(--text-secondary)]" />
          <input
            autoFocus
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Search decrypted messages locally..."
            className="flex-1 bg-transparent text-xs focus:outline-none"
          />
          <button type="button" onClick={() => setLocalSearch('')} className="cursor-pointer">
            <X className="w-4 h-4 text-[var(--text-secondary)]" />
          </button>
        </div>
      )}

      {showJumpPicker && (
        <form
          onSubmit={handleJumpToDate}
          className="px-4 py-2.5 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 z-20"
        >
          <span className="text-xs text-[var(--text-secondary)]">Jump to chat history date:</span>
          <div className="flex items-center gap-2">
            <input
              type="date"
              required
              value={jumpDate}
              onChange={(e) => setJumpDate(e.target.value)}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs"
            />
            <button
              type="submit"
              className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              Jump
            </button>
          </div>
        </form>
      )}

      {/* Message Request Acceptance Banner */}
      {activeConv.memberStatus === 'request' && (
        <div className="px-4 py-2.5 bg-amber-500/15 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs z-20">
          <span>
            <strong>@{peer?.username}</strong> wants to message you. Accept to move this chat to
            your inbox.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await apiFetch(`/api/conversations/${activeConv.id}/accept`, { method: 'POST' });
                if (peer) {
                  await apiFetch(`/api/relationships/${peer.id}`, {
                    method: 'POST',
                    body: JSON.stringify({ action: 'accept' }),
                  });
                }
                await loadConversations();
              }}
              className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
            >
              Accept
            </button>
          </div>
        </div>
      )}

      {/* Message Viewport with Custom Theme Wallpaper */}
      <div className="flex-1 relative min-h-0 overflow-hidden">
        <div
          className={`absolute inset-0 pointer-events-none ${
            activeTheme?.patternId === 'whatsapp-doodle'
              ? 'chat-pattern-doodle'
              : activeTheme?.patternId === 'telegram-clouds'
                ? 'chat-pattern-clouds'
                : !activeTheme
                  ? 'chat-pattern-doodle'
                  : ''
          }`}
          style={wallpaperStyle}
        />

        {/* Sticky Floating Date Pill */}
        {stickyDateLabel && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
            <button
              type="button"
              onClick={() => setShowJumpPicker(true)}
              className="pointer-events-auto px-3 py-1 rounded-full bg-[var(--bg-panel)]/90 backdrop-blur-xs border border-[var(--border-subtle)] shadow-sm text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              {stickyDateLabel}
            </button>
          </div>
        )}

        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="relative z-0 h-full overflow-y-auto px-3 sm:px-6 pt-12 pb-4"
        >
          {loadingSlice && (
            <div className="text-center text-xs text-[var(--text-secondary)] py-2">
              Loading encrypted history...
            </div>
          )}

          {visibleMessages.map((msg, idx) => {
            const prev = visibleMessages[idx - 1];
            const showDateDivider =
              !prev || getLocalDateKey(prev.createdAt) !== getLocalDateKey(msg.createdAt);
            const dividerLabel = formatDateDividerLabel(msg.createdAt);

            return (
              <Fragment key={msg.id}>
                {showDateDivider && (
                  <div
                    data-date-divider={dividerLabel}
                    className="flex justify-center my-3"
                  >
                    <span className="px-3 py-1 rounded-full bg-[var(--bg-panel)]/85 border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] shadow-xs">
                      {dividerLabel}
                    </span>
                  </div>
                )}

                <MessageBubble
                  message={msg}
                  isOwn={msg.senderId === authUserId}
                  theme={activeTheme}
                  density={settings?.messageDensity ?? 'cozy'}
                  replyTarget={msg.replyToMessageId ? messageMap.get(msg.replyToMessageId) : undefined}
                  onReply={setReplyingTo}
                  onEdit={setEditingMessage}
                  onJumpToMessage={jumpToMessageElement}
                  highlighted={highlightedMsgId === msg.id}
                />
              </Fragment>
            );
          })}
        </div>

        {/* Scroll to Bottom FAB */}
        {showScrollBottom && (
          <button
            type="button"
            onClick={scrollToLatestBottom}
            className="absolute right-5 bottom-4 z-20 w-10 h-10 rounded-full bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-lg flex items-center justify-center hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <ArrowDown className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Reply / Edit Bar */}
      {(replyingTo || editingMessage) && (
        <div className="px-4 py-2 bg-[var(--bg-panel)] border-t border-[var(--border-subtle)] flex items-center justify-between text-xs z-20">
          <div className="border-l-2 border-emerald-500 pl-2.5 truncate">
            <p className="font-semibold text-emerald-500">
              {editingMessage ? 'Editing Message' : 'Replying to Message'}
            </p>
            <p className="text-[var(--text-secondary)] truncate">
              {(editingMessage || replyingTo)?.plaintext}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setReplyingTo(null);
              setEditingMessage(null);
              setDraft('');
            }}
            className="p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-3 sm:px-4 py-3 bg-[var(--bg-panel)] border-t border-[var(--border-subtle)] flex items-end gap-2 relative z-20"
      >
        {emojiOpen && (
          <div className="absolute bottom-16 left-4 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl shadow-xl p-2 flex gap-2">
            {COMPOSER_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  setDraft((d) => d + em);
                  setEmojiOpen(false);
                }}
                className="text-lg hover:scale-125 transition cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => setEmojiOpen((v) => !v)}
          className="p-2.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
        >
          <Smile className="w-5 h-5" />
        </button>

        <label
          title="Encrypt & attach file"
          className="p-2.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
        >
          <Paperclip className={`w-5 h-5 ${uploadingFile ? 'animate-pulse text-emerald-500' : ''}`} />
          <input
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleAttachFile(f);
              e.target.value = '';
            }}
          />
        </label>

        <textarea
          rows={1}
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && (settings?.enterToSend ?? true)) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder="Type an encrypted message..."
          className="flex-1 max-h-32 px-4 py-2.5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:border-emerald-500 resize-none"
        />

        <button
          type="submit"
          disabled={!draft.trim()}
          className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white transition cursor-pointer"
        >
          <Send className="w-5 h-5" />
        </button>
      </form>

      <SafetyNumberModal
        open={safetyOpen}
        onClose={() => setSafetyOpen(false)}
        peerName={peer?.displayName || 'User'}
        peerUsername={peer?.username || ''}
        myPublicKey={publicKeyBase64}
        peerPublicKey={peer?.publicIdentityKey ?? null}
      />
    </div>
  );
}
