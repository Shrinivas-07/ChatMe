import { AuditLogFilterSchema } from '@chatme/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { extractRequestMeta } from '../middleware/request-meta.js';
import { listAuditLogs } from '../services/audit.service.js';
import { generateAccountExport } from '../services/export.service.js';
import { getUsernameHistory } from '../services/users.service.js';

export async function accountRoutes(app: FastifyInstance) {
  app.get('/account/audit-logs', { preHandler: requireAuth }, async (req) => {
    const query = AuditLogFilterSchema.parse(req.query);
    return listAuditLogs({
      userId: req.authUser!.id,
      eventType: query.eventType,
      limit: query.limit,
      cursor: query.cursor,
    });
  });

  app.get('/account/username-history', { preHandler: requireAuth }, async (req) => {
    const history = await getUsernameHistory(req.authUser!.id);
    return { history };
  });

  app.post('/account/export', { preHandler: requireAuth }, async (req) => {
    const { format } = z.object({ format: z.enum(['json', 'txt']).default('json') }).parse(req.body ?? {});
    const meta = extractRequestMeta(req);
    const archive = await generateAccountExport(
      req.authUser!.id,
      format,
      meta,
      req.authUser!.sessionId,
    );
    return { archive };
  });
}
