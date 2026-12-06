import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import { env } from '../config.js';
import { getDb } from '../db/index.js';
import { userSessions } from '../db/schema.js';
import { hashTokenSha256 } from './request-meta.js';

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  sessionId?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
}

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!env.SUPABASE_URL) return null;
  if (!cachedJwks) {
    cachedJwks = createRemoteJWKSet(
      new URL(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`),
    );
  }
  return cachedJwks;
}

export async function verifySupabaseJwt(token: string): Promise<AuthUser> {
  const header = decodeProtectedHeader(token);
  let payload: Record<string, unknown>;

  if (header.alg === 'HS256') {
    if (!env.SUPABASE_JWT_SECRET) {
      throw new Error('SUPABASE_JWT_SECRET is required to verify HS256 tokens');
    }
    const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET);
    const verified = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    payload = verified.payload as Record<string, unknown>;
  } else {
    const jwks = getJwks();
    if (!jwks) {
      throw new Error('SUPABASE_URL is required to verify asymmetric JWKS tokens');
    }
    const verified = await jwtVerify(token, jwks);
    payload = verified.payload as Record<string, unknown>;
  }

  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  const email = typeof payload.email === 'string' ? payload.email : '';
  if (!sub) {
    throw new Error('Token missing subject (sub)');
  }

  const userMetadata = payload.user_metadata as Record<string, unknown> | undefined;
  const emailVerified = Boolean(
    payload.email_verified ?? userMetadata?.email_verified ?? payload.email_confirmed_at ?? true,
  );

  return { id: sub, email, emailVerified };
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    await reply.code(401).send({ error: 'Missing or invalid Authorization header' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const authUser = await verifySupabaseJwt(token);

    // Optional strict session revocation check when client passes session identifier
    const clientSessionToken = req.headers['x-chatme-session'];
    if (typeof clientSessionToken === 'string' && clientSessionToken.length >= 16) {
      const db = getDb();
      const tokenHash = hashTokenSha256(clientSessionToken);
      const [sessionRow] = await db
        .select({ id: userSessions.id, revokedAt: userSessions.revokedAt })
        .from(userSessions)
        .where(eq(userSessions.sessionTokenHash, tokenHash))
        .limit(1);

      if (sessionRow?.revokedAt) {
        await reply.code(401).send({
          error: 'This device session was revoked. Please sign in again.',
          code: 'SESSION_REVOKED',
        });
        return;
      }
      if (sessionRow) {
        authUser.sessionId = sessionRow.id;
      }
    }

    req.authUser = authUser;
  } catch (err) {
    req.log.debug({ err }, 'JWT verification failed');
    await reply.code(401).send({ error: 'Invalid or expired authentication token' });
  }
}
