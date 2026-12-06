import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getSupabaseAdmin } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';

const UploadSignSchema = z.object({
  bucket: z.enum(['avatars', 'wallpapers', 'encrypted-media']),
  extension: z.string().regex(/^[a-z0-9]{1,8}$/).default('bin'),
});

const DownloadSignSchema = z.object({
  bucket: z.enum(['avatars', 'wallpapers', 'encrypted-media']),
  path: z.string().min(3).max(512),
});

export async function attachmentsRoutes(app: FastifyInstance) {
  app.post('/storage/sign-upload', { preHandler: requireAuth }, async (req, reply) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return reply.code(503).send({ error: 'Supabase Storage is not configured on server' });
    }
    const { bucket, extension } = UploadSignSchema.parse(req.body);
    const path = `${req.authUser!.id}/${Date.now()}-${randomUUID()}.${extension}`;

    const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data) {
      return reply.code(500).send({ error: error?.message ?? 'Failed to create upload URL' });
    }

    const publicUrl =
      bucket === 'avatars'
        ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
        : null;

    return {
      bucket,
      path,
      signedUrl: data.signedUrl,
      token: data.token,
      publicUrl,
    };
  });

  app.post('/storage/sign-download', { preHandler: requireAuth }, async (req, reply) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return reply.code(503).send({ error: 'Supabase Storage is not configured on server' });
    }
    const { bucket, path } = DownloadSignSchema.parse(req.body);
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
    if (error || !data) {
      return reply.code(500).send({ error: error?.message ?? 'Failed to create download URL' });
    }
    return { signedUrl: data.signedUrl };
  });
}
