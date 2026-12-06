import { createHmac, createHash } from 'node:crypto';
import { maskIpAddress } from '@chatme/shared';
import type { FastifyRequest } from 'fastify';
import { UAParser } from 'ua-parser-js';
import { env } from '../config.js';

export interface RequestMeta {
  ipMasked: string;
  ipHash: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet' | 'unknown';
  browser: string;
  os: string;
  userAgentSummary: string;
  country: string | null;
  city: string | null;
}

export function hashTokenSha256(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function hashIpHmac(ip: string): string {
  return createHmac('sha256', env.IP_HASH_SECRET).update(ip).digest('hex');
}

export function extractRawIp(req: FastifyRequest | { headers: Record<string, unknown>; ip?: string }): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0]?.trim() || '0.0.0.0';
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.length > 0) {
    return realIp.trim();
  }
  return req.ip || '0.0.0.0';
}

export function extractRequestMeta(
  req: FastifyRequest | { headers: Record<string, unknown>; ip?: string },
): RequestMeta {
  const rawIp = extractRawIp(req);
  const uaString = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  const parsed = new UAParser(uaString).getResult();

  const browser = parsed.browser.name
    ? `${parsed.browser.name}${parsed.browser.version ? ` ${parsed.browser.version.split('.')[0]}` : ''}`
    : 'Unknown Browser';
  const os = parsed.os.name
    ? `${parsed.os.name}${parsed.os.version ? ` ${parsed.os.version}` : ''}`
    : 'Unknown OS';

  const rawDeviceType = parsed.device.type;
  const deviceType: RequestMeta['deviceType'] =
    rawDeviceType === 'mobile' || rawDeviceType === 'tablet'
      ? rawDeviceType
      : uaString
        ? 'desktop'
        : 'unknown';

  const deviceModel = [parsed.device.vendor, parsed.device.model].filter(Boolean).join(' ');
  const deviceName = deviceModel ? `${deviceModel} (${browser})` : `${browser} on ${os}`;

  const country =
    (typeof req.headers['cf-ipcountry'] === 'string' && req.headers['cf-ipcountry']) ||
    (typeof req.headers['x-vercel-ip-country'] === 'string' && req.headers['x-vercel-ip-country']) ||
    null;
  const city =
    (typeof req.headers['x-vercel-ip-city'] === 'string' &&
      decodeURIComponent(req.headers['x-vercel-ip-city'])) ||
    null;

  return {
    ipMasked: maskIpAddress(rawIp),
    ipHash: hashIpHmac(rawIp),
    deviceName,
    deviceType,
    browser,
    os,
    userAgentSummary: `${browser} / ${os}`,
    country,
    city,
  };
}
