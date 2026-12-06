import type { FastifyInstance } from 'fastify';
import { isDatabaseConfigured } from '../config.js';
import { getPool } from '../db/index.js';

export async function healthRoutes(app: FastifyInstance) {
  app.get('/health', async () => {
    let dbStatus: 'connected' | 'unconfigured' | 'error' = 'unconfigured';
    if (isDatabaseConfigured()) {
      try {
        await getPool().query('SELECT 1');
        dbStatus = 'connected';
      } catch {
        dbStatus = 'error';
      }
    }

    return {
      status: 'ok',
      service: 'chatme-realtime-api',
      dbStatus,
      timestamp: new Date().toISOString(),
    };
  });
}
