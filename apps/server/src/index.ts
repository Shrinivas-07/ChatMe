import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { ZodError } from 'zod';
import { allowedOrigins, env } from './config.js';
import { closePool } from './db/index.js';
import { accountRoutes } from './routes/account.routes.js';
import { attachmentsRoutes } from './routes/attachments.routes.js';
import { authSessionRoutes } from './routes/auth-session.routes.js';
import { conversationsRoutes } from './routes/conversations.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { themesRoutes } from './routes/themes.routes.js';
import { usersRoutes } from './routes/users.routes.js';
import { attachSocketGateway } from './sockets/gateway.js';

export async function buildApp() {
  const app = Fastify({
    logger: env.NODE_ENV !== 'test',
    trustProxy: true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: error.issues[0]?.message ?? 'Validation error',
        issues: error.issues,
      });
    }
    const statusCode =
      typeof (error as { statusCode?: number }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    if (statusCode >= 500) {
      app.log.error(error);
    }
    const message = error instanceof Error ? error.message : 'Request failed';
    return reply.code(statusCode).send({
      error: statusCode >= 500 ? 'Internal server error' : message,
    });
  });

  await app.register(healthRoutes);
  await app.register(authSessionRoutes, { prefix: '/api' });
  await app.register(usersRoutes, { prefix: '/api' });
  await app.register(accountRoutes, { prefix: '/api' });
  await app.register(conversationsRoutes, { prefix: '/api' });
  await app.register(themesRoutes, { prefix: '/api' });
  await app.register(attachmentsRoutes, { prefix: '/api' });

  return app;
}

async function start() {
  const app = await buildApp();
  attachSocketGateway(app.server);

  const shutdown = async () => {
    await app.close();
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
}

if (process.env.NODE_ENV !== 'test') {
  start().catch((err) => {
    console.error('Failed to start ChatMe server:', err);
    process.exit(1);
  });
}
