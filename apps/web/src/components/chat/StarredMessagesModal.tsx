import type { MessageDTO } from '@chatme/shared';
import { Star, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { decryptMessageText } from '../../lib/crypto';
import { localDb } from '../../lib/db';

interface StarredModalProps {
  open: boolean;
  onClose: () => void;
}

export function StarredMessagesModal({ open, onClose }: StarredModalProps) {
  const [items, setItems] = useState<{ id: string; text: string; createdAt: string }[]>([]);

  useEffect(() => {
    if (!open) return;
    apiFetch<{ messages: MessageDTO[] }>('/api/messages/starred')
      .then(async (res) => {
        const decrypted = await Promise.all(
          res.messages.map(async (m) => {
            const rk = await localDb.roomKeys.get(`${m.conversationId}:${m.keyVersion}`);
            let text = '[Locked]';
            if (rk) {
              try {
                text = await decryptMessageText(m.ciphertext, m.iv, rk.roomKeyBase64);
              } catch {
                text = '[Unable to decrypt]';
              }
            }
            return { id: m.id, text, createdAt: m.createdAt };
          }),
        );
        setItems(decrypted);
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Star className="w-4 h-4 text-amber-400 fill-amber-400" /> Starred Messages
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto p-4 space-y-2">
          {items.length === 0 ? (
            <p className="text-center text-xs text-[var(--text-secondary)] py-8">
              No starred messages yet.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs space-y-1"
              >
                <p className="text-sm">{item.text}</p>
                <p className="text-[var(--text-secondary)]">
                  {new Date(item.createdAt).toLocaleString()}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
