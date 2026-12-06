import { ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { computePairSafetyNumber } from '../../lib/crypto';

interface SafetyNumberModalProps {
  open: boolean;
  onClose: () => void;
  peerName: string;
  peerUsername: string;
  myPublicKey: string | null;
  peerPublicKey: string | null;
}

export function SafetyNumberModal({
  open,
  onClose,
  peerName,
  peerUsername,
  myPublicKey,
  peerPublicKey,
}: SafetyNumberModalProps) {
  const [safetyNumber, setSafetyNumber] = useState<string>('');

  useEffect(() => {
    if (!open || !myPublicKey || !peerPublicKey) return;
    computePairSafetyNumber(myPublicKey, peerPublicKey).then(setSafetyNumber);
  }, [open, myPublicKey, peerPublicKey]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-emerald-500 font-bold text-sm">
            <ShieldCheck className="w-5 h-5" /> Verify End-to-End Security Code
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          Messages with <strong>{peerName}</strong> (<code>@{peerUsername}</code>) are encrypted
          with AES-256-GCM. Compare this SHA-256 safety number with them to verify zero
          interception:
        </p>

        <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono text-sm tracking-wider text-center leading-7 select-all">
          {safetyNumber || 'Keys unavailable'}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  );
}
