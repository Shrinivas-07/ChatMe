import { MESSAGE_EDIT_WINDOW_MS } from './constants.js';

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function buildDmPairCanonical(userA: string, userB: string): string {
  const [first, second] = [userA.toLowerCase(), userB.toLowerCase()].sort();
  return `${first}:${second}`;
}

export function formatSafetyNumber(hexSha256: string): string {
  // Convert 64-char hex hash into 12 groups of 5 numeric digits (WhatsApp-style 60-digit verification code)
  const clean = hexSha256.replace(/[^0-9a-fA-F]/g, '').padEnd(64, '0');
  const groups: string[] = [];
  for (let i = 0; i < 12; i++) {
    const slice = clean.slice(i * 5, i * 5 + 5);
    const num = parseInt(slice, 16) % 100000;
    groups.push(String(num).padStart(5, '0'));
  }
  return groups.join(' ');
}

export function isMessageEditable(createdAtIso: string, nowMs = Date.now()): boolean {
  const createdMs = Date.parse(createdAtIso);
  if (Number.isNaN(createdMs)) return false;
  return nowMs - createdMs <= MESSAGE_EDIT_WINDOW_MS;
}

export function maskIpAddress(ip: string | undefined | null): string {
  if (!ip) return '0.0.0.0';
  const clean = ip.replace(/^::ffff:/, '').trim();
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.xxx.xxx`;
    }
  }
  if (clean.includes(':')) {
    const parts = clean.split(':').filter(Boolean);
    return `${parts.slice(0, 3).join(':')}:xxxx:xxxx`;
  }
  return 'masked';
}
