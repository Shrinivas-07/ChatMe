import {
  ChangeUsernameSchema,
  OnboardingSchema,
  RelationshipActionSchema,
  UpdateProfileSchema,
  UserSettingsSchema,
  UsernameSchema,
  normalizeUsername,
} from '@chatme/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { extractRequestMeta } from '../middleware/request-meta.js';
import {
  changeUsername,
  checkUsernameAvailability,
  completeOnboarding,
  getFilteredProfile,
  getOwnAccountState,
  listRelationships,
  manageRelationship,
  searchUsersByUsername,
  updateProfile,
  updateUserSettings,
} from '../services/users.service.js';
import { getOnlineUserIds } from '../sockets/gateway.js';

export async function usersRoutes(app: FastifyInstance) {
  app.get('/users/username-available', async (req) => {
    const { username } = z.object({ username: z.string() }).parse(req.query);
    const parsed = UsernameSchema.safeParse(normalizeUsername(username));
    if (!parsed.success) {
      return {
        username: normalizeUsername(username),
        available: false,
        reason: parsed.error.issues[0]?.message ?? 'Invalid username',
      };
    }
    return checkUsernameAvailability(parsed.data);
  });

  app.get('/me', { preHandler: requireAuth }, async (req) => {
    const account = await getOwnAccountState(req.authUser!.id);
    if (!account) {
      return { onboarded: false, account: null };
    }
    return { onboarded: true, account };
  });

  app.post('/me/onboarding', { preHandler: requireAuth }, async (req) => {
    const input = OnboardingSchema.parse(req.body);
    const meta = extractRequestMeta(req);
    const account = await completeOnboarding(req.authUser!, input, meta);
    return { onboarded: true, account };
  });

  app.patch('/me/profile', { preHandler: requireAuth }, async (req) => {
    const input = UpdateProfileSchema.parse(req.body);
    const meta = extractRequestMeta(req);
    const profile = await updateProfile(req.authUser!.id, input, meta, req.authUser!.sessionId);
    return { profile };
  });

  app.patch('/me/username', { preHandler: requireAuth }, async (req) => {
    const { username } = ChangeUsernameSchema.parse(req.body);
    const meta = extractRequestMeta(req);
    const profile = await changeUsername(req.authUser!.id, username, meta, req.authUser!.sessionId);
    return { profile };
  });

  app.patch('/me/settings', { preHandler: requireAuth }, async (req) => {
    const input = UserSettingsSchema.parse(req.body);
    const meta = extractRequestMeta(req);
    const settings = await updateUserSettings(
      req.authUser!.id,
      input,
      meta,
      req.authUser!.sessionId,
    );
    return { settings };
  });

  app.get('/users/search', { preHandler: requireAuth }, async (req) => {
    const { q } = z.object({ q: z.string().default('') }).parse(req.query);
    const users = await searchUsersByUsername(req.authUser!.id, q);
    return { users };
  });

  app.get('/users/:userId', { preHandler: requireAuth }, async (req, reply) => {
    const { userId } = z.object({ userId: z.string().uuid() }).parse(req.params);
    const onlineIds = getOnlineUserIds();
    const profile = await getFilteredProfile(req.authUser!.id, userId, onlineIds.has(userId));
    if (!profile) return reply.code(404).send({ error: 'User not found' });
    return { user: profile };
  });

  app.get('/relationships', { preHandler: requireAuth }, async (req) => {
    const items = await listRelationships(req.authUser!.id);
    return { relationships: items };
  });

  app.post('/relationships/:targetUserId', { preHandler: requireAuth }, async (req) => {
    const { targetUserId } = z.object({ targetUserId: z.string().uuid() }).parse(req.params);
    const body = RelationshipActionSchema.parse(req.body);
    const meta = extractRequestMeta(req);
    return manageRelationship({
      userId: req.authUser!.id,
      targetUserId,
      action: body.action,
      customNickname: body.customNickname,
      meta,
      sessionId: req.authUser!.sessionId,
    });
  });
}
