import { isMessageEditable, type ChatThemeDTO } from '@chatme/shared';
import {
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  Pencil,
  Reply,
  SmilePlus,
  Star,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '../../lib/api';
import { decryptDownloadedFile, decryptMessageText } from '../../lib/crypto';
import { localDb, type CachedMessage } from '../../lib/db';
import { formatBytes, formatMessageTime } from '../../utils/date';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

interface MessageBubbleProps {
  message: CachedMessage;
  isOwn: boolean;
  theme: ChatThemeDTO | null;
  density: 'compact' | 'cozy';
  replyTarget?: CachedMessage;
  onReply: (msg: CachedMessage) => void;
  onEdit: (msg: CachedMessage) => void;
  onJumpToMessage: (messageId: string) => void;
  highlighted: boolean;
}

export function MessageBubble({
  message,
  isOwn,
  theme,
  density,
  replyTarget,
  onReply,
  onEdit,
  onJumpToMessage,
  highlighted,
}: MessageBubbleProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const isDeleted = Boolean(message.deletedForEveryoneAt);
  const canEdit = isOwn && !isDeleted && message.messageType === 'text' && isMessageEditable(message.createdAt);

  const bubbleBg = isOwn
    ? theme?.senderBubbleBg ?? '#059669'
    : theme?.receiverBubbleBg ?? 'var(--bg-elevated)';
  const textColor = isOwn
    ? theme?.senderTextColor ?? '#ffffff'
    : theme?.receiverTextColor ?? 'var(--text-primary)';
  const radius = theme?.bubbleRadius ?? 16;

  // Group reactions by emoji
  const reactionCounts = new Map<string, number>();
  for (const r of message.reactions) {
    reactionCounts.set(r.emoji, (reactionCounts.get(r.emoji) ?? 0) + 1);
  }

  const handleReact = async (emoji: string) => {
    setMenuOpen(false);
    await apiFetch(`/api/messages/${message.id}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  };

  const handleToggleStar = async () => {
    setMenuOpen(false);
    const res = await apiFetch<{ isStarred: boolean }>(`/api/messages/${message.id}/star`, {
      method: 'POST',
    });
    await localDb.messages.update(message.id, { isStarred: res.isStarred });
  };

  const handleDelete = async (scope: 'for_me' | 'for_everyone') => {
    setMenuOpen(false);
    await apiFetch(`/api/messages/${message.id}`, {
      method: 'DELETE',
      body: JSON.stringify({ scope }),
    });
    if (scope === 'for_me') {
      await localDb.messages.delete(message.id);
    } else {
      await localDb.messages.update(message.id, {
        deletedForEveryoneAt: new Date().toISOString(),
        plaintext: 'This message was deleted',
      });
    }
  };

  const handleDownloadAttachment = async (att: CachedMessage['attachments'][number]) => {
    setDownloadingId(att.id);
    try {
      const roomKeyRec = await localDb.roomKeys.get(`${message.conversationId}:${message.keyVersion}`);
      if (!roomKeyRec) return;
      const metaJson = await decryptMessageText(
        att.encryptedMetadata,
        att.metadataIv,
        roomKeyRec.roomKeyBase64,
      );
      const meta = JSON.parse(metaJson) as {
        fileName: string;
        mimeType: string;
        fileKeyBase64: string;
        fileIvBase64: string;
      };
      const { signedUrl } = await apiFetch<{ signedUrl: string }>('/api/storage/sign-download', {
        method: 'POST',
        body: JSON.stringify({ bucket: att.storageBucket, path: att.storagePath }),
      });
      const resp = await fetch(signedUrl);
      const encryptedBuf = await resp.arrayBuffer();
      const plainBuf = await decryptDownloadedFile(
        encryptedBuf,
        meta.fileKeyBase64,
        meta.fileIvBase64,
        att.sha256Checksum,
      );
      const blob = new Blob([plainBuf], { type: meta.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = meta.fileName;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      id={`msg-${message.id}`}
      className={`group flex flex-col ${isOwn ? 'items-end' : 'items-start'} ${
        density === 'compact' ? 'my-0.5' : 'my-1.5'
      }`}
    >
      <div className="relative max-w-[82%] sm:max-w-[68%]">
        {/* Hover Action Pill */}
        {!isDeleted && (
          <div
            className={`hidden group-hover:flex items-center gap-0.5 absolute -top-7 z-20 px-1.5 py-0.5 rounded-full bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-md ${
              isOwn ? 'right-0' : 'left-0'
            }`}
          >
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title="React / Actions"
              className="p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <SmilePlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onReply(message)}
              title="Reply"
              className="p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Reply className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleToggleStar}
              title="Star"
              className="p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Star
                className={`w-3.5 h-3.5 ${message.isStarred ? 'fill-amber-400 text-amber-400' : ''}`}
              />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(message)}
                title="Edit"
                className="p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Context Menu */}
        {menuOpen && (
          <div
            className={`absolute top-1 z-30 w-52 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-xl p-2 space-y-1.5 ${
              isOwn ? 'right-full mr-2' : 'left-full ml-2'
            }`}
          >
            <div className="flex items-center justify-between px-1 pb-1.5 border-b border-[var(--border-subtle)]">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => handleReact(em)}
                  className="text-base hover:scale-125 transition cursor-pointer"
                >
                  {em}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(message.plaintext);
                setMenuOpen(false);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" /> Copy Text
            </button>
            <button
              type="button"
              onClick={() => handleDelete('for_me')}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete for Me
            </button>
            {isOwn && (
              <button
                type="button"
                onClick={() => handleDelete('for_everyone')}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete for Everyone
              </button>
            )}
          </div>
        )}

        {/* Message Bubble */}
        <div
          className={`px-3.5 py-2 shadow-xs transition ${
            highlighted ? 'animate-msg-highlight' : ''
          }`}
          style={{
            background: bubbleBg,
            color: textColor,
            borderRadius: `${radius}px`,
            borderBottomRightRadius: isOwn ? '4px' : `${radius}px`,
            borderBottomLeftRadius: !isOwn ? '4px' : `${radius}px`,
          }}
        >
          {replyTarget && (
            <button
              type="button"
              onClick={() => onJumpToMessage(replyTarget.id)}
              className="w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg bg-black/15 border-l-2 border-emerald-400 text-[11px] truncate block cursor-pointer"
            >
              <span className="opacity-75">Replying to: </span>
              {replyTarget.plaintext}
            </button>
          )}

          {message.attachments.length > 0 && !isDeleted && (
            <div className="space-y-1.5 mb-1.5">
              {message.attachments.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => handleDownloadAttachment(att)}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg bg-black/15 text-xs hover:bg-black/25 cursor-pointer"
                >
                  <span className="flex items-center gap-2 truncate">
                    <FileText className="w-4 h-4 shrink-0" />
                    <span>Encrypted Attachment ({formatBytes(att.sizeBytes)})</span>
                  </span>
                  <Download className="w-4 h-4 shrink-0" />
                  {downloadingId === att.id && <span className="text-[10px]">...</span>}
                </button>
              ))}
            </div>
          )}

          <p
            className={`text-sm whitespace-pre-wrap break-words leading-relaxed ${
              isDeleted ? 'italic opacity-70' : ''
            }`}
          >
            {message.plaintext}
          </p>

          <div className="flex items-center justify-end gap-1 mt-1 text-[10px] opacity-75">
            {message.isStarred && <Star className="w-3 h-3 fill-amber-400 text-amber-400" />}
            {message.isEdited && !isDeleted && <span>Edited</span>}
            <span>{formatMessageTime(message.createdAt)}</span>
            {isOwn && (
              <span>
                {message.status === 'sending' && <Clock className="w-3 h-3" />}
                {message.status === 'sent' && <Check className="w-3.5 h-3.5" />}
                {message.status === 'delivered' && <CheckCheck className="w-3.5 h-3.5" />}
                {message.status === 'read' && (
                  <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                )}
              </span>
            )}
          </div>
        </div>

        {/* Reactions Strip */}
        {reactionCounts.size > 0 && (
          <div
            className={`flex flex-wrap gap-1 mt-1 ${isOwn ? 'justify-end' : 'justify-start'}`}
          >
            {Array.from(reactionCounts.entries()).map(([emoji, count]) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleReact(emoji)}
                className="px-1.5 py-0.5 rounded-full text-xs bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-xs hover:scale-105 transition cursor-pointer"
              >
                {emoji} {count > 1 ? count : ''}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
