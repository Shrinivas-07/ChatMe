import { describe, expect, it } from 'vitest';
import {
  UsernameSchema,
  buildDmPairCanonical,
  formatSafetyNumber,
  isMessageEditable,
  maskIpAddress,
  normalizeUsername,
} from './index.js';

describe('@chatme/shared schemas & utilities', () => {
  it('validates and normalizes usernames properly', () => {
    expect(normalizeUsername('  @John_Doe99  ')).toBe('john_doe99');
    expect(UsernameSchema.parse('Alice_01')).toBe('alice_01');
    expect(() => UsernameSchema.parse('ab')).toThrow();
    expect(() => UsernameSchema.parse('admin')).toThrow();
    expect(() => UsernameSchema.parse('bad-name!')).toThrow();
  });

  it('produces order-independent DM pair canonical string', () => {
    const a = '11111111-1111-4111-8111-111111111111';
    const b = '22222222-2222-4222-8222-222222222222';
    expect(buildDmPairCanonical(a, b)).toBe(buildDmPairCanonical(b, a));
  });

  it('formats 60-digit safety number from SHA-256 hex', () => {
    const hex = 'a'.repeat(64);
    const formatted = formatSafetyNumber(hex);
    expect(formatted.split(' ')).toHaveLength(12);
    expect(formatted.split(' ').every((g) => /^\d{5}$/.test(g))).toBe(true);
  });

  it('enforces 15-minute edit window', () => {
    const now = 1_700_000_000_000;
    const fiveMinAgo = new Date(now - 5 * 60 * 1000).toISOString();
    const twentyMinAgo = new Date(now - 20 * 60 * 1000).toISOString();
    expect(isMessageEditable(fiveMinAgo, now)).toBe(true);
    expect(isMessageEditable(twentyMinAgo, now)).toBe(false);
  });

  it('masks IPv4 and IPv6 addresses cleanly', () => {
    expect(maskIpAddress('::ffff:192.168.14.88')).toBe('192.168.xxx.xxx');
    expect(maskIpAddress('2001:0db8:85a3:0000:0000:8a2e:0370:7334')).toBe('2001:0db8:85a3:xxxx:xxxx');
  });
});
