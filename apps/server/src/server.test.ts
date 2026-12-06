import { describe, expect, it } from 'vitest';
import { buildApp } from './index.js';
import { extractRequestMeta, hashTokenSha256 } from './middleware/request-meta.js';
import { canSeeScopedField } from './services/users.service.js';

describe('@chatme/server core unit & route tests', () => {
  it('hashes tokens deterministically with SHA-256', () => {
    const a = hashTokenSha256('session-secret-123');
    const b = hashTokenSha256('session-secret-123');
    expect(a).toHaveLength(64);
    expect(a).toBe(b);
  });

  it('extracts masked IP, HMAC ipHash, and parsed User-Agent metadata', () => {
    const meta = extractRequestMeta({
      headers: {
        'x-forwarded-for': '203.0.113.42, 10.0.0.1',
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        'cf-ipcountry': 'IN',
      },
    });
    expect(meta.ipMasked).toBe('203.0.xxx.xxx');
    expect(meta.ipHash).toHaveLength(64);
    expect(meta.browser).toContain('Chrome');
    expect(meta.os).toContain('Windows');
    expect(meta.country).toBe('IN');
  });

  it('enforces WhatsApp-style privacy field visibility rules', () => {
    expect(canSeeScopedField('everyone', false, false)).toBe(true);
    expect(canSeeScopedField('contacts', false, false)).toBe(false);
    expect(canSeeScopedField('contacts', false, true)).toBe(true);
    expect(canSeeScopedField('nobody', false, true)).toBe(false);
    expect(canSeeScopedField('nobody', true, false)).toBe(true);
  });

  it('responds ok on GET /health via Fastify inject', async () => {
    const app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('chatme-realtime-api');
    await app.close();
  });
});
