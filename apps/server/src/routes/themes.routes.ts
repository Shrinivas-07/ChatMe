import { ApplyChatThemeSchema, CreateThemeSchema } from '@chatme/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { extractRequestMeta } from '../middleware/request-meta.js';
import {
  applyThemeToConversation,
  createCustomTheme,
  deleteCustomTheme,
  listThemesForUser,
} from '../services/theme.service.js';
import { getIo } from '../sockets/gateway.js';

export async function themesRoutes(app: FastifyInstance) {
  app.get('/themes', { preHandler: requireAuth }, async (req) => {
    const themes = await listThemesForUser(req.authUser!.id);
    return { themes };
  });

  app.post('/themes', { preHandler: requireAuth }, async (req) => {
    const input = CreateThemeSchema.parse(req.body);
    const meta = extractRequestMeta(req);
    const theme = await createCustomTheme(req.authUser!.id, input, meta, req.authUser!.sessionId);
    return { theme };
  });

  app.delete('/themes/:themeId', { preHandler: requireAuth }, async (req, reply) => {
    const { themeId } = z.object({ themeId: z.string().uuid() }).parse(req.params);
    const deleted = await deleteCustomTheme(req.authUser!.id, themeId);
    if (!deleted) return reply.code(404).send({ error: 'Custom theme not found' });
    return { ok: true };
  });

  app.patch('/conversations/:conversationId/theme', { preHandler: requireAuth }, async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.params);
    const input = ApplyChatThemeSchema.parse(req.body);
    const meta = extractRequestMeta(req);
    const result = await applyThemeToConversation({
      userId: req.authUser!.id,
      conversationId,
      input,
      meta,
      sessionId: req.authUser!.sessionId,
    });

    if (input.syncForEveryone) {
      const io = getIo();
      for (const memberId of result.syncedMemberIds) {
        io?.to(`user:${memberId}`).emit('theme:updated', {
          conversationId,
          theme: result.theme,
          updatedBy: req.authUser!.id,
        });
      }
    }

    return { theme: result.theme };
  });
}
