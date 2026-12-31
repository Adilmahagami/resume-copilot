import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getSetting } from '../db/database.js';
import { keyPool } from '../services/keyPool.js';

const AddKeyBody = z.object({
  label: z.string().max(80).default(''),
  apiKey: z.string().min(12),
});

const PatchKeyBody = z.object({
  label: z.string().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
});

export async function keysRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/keys', async () => {
    return {
      keys: keyPool.listMaskedKeys(),
      model: getSetting('gemini_model', 'gemini-3.5-flash-lite'),
    };
  });

  app.post('/api/keys', async (req, reply) => {
    const parsed = AddKeyBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Please provide a valid API key (at least 12 characters).' });
    }
    try {
      const created = keyPool.addKey(parsed.data.label, parsed.data.apiKey);
      return reply.code(201).send({ key: created });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Failed to save API key.' });
    }
  });

  app.patch<{ Params: { id: string } }>('/api/keys/:id', async (req, reply) => {
    const parsed = PatchKeyBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid update payload.' });
    }
    try {
      const updated = keyPool.updateKey(req.params.id, parsed.data);
      return { key: updated };
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : 'Key not found.' });
    }
  });

  app.delete<{ Params: { id: string } }>('/api/keys/:id', async (req) => {
    keyPool.deleteKey(req.params.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/keys/:id/test', async (req, reply) => {
    try {
      const result = await keyPool.testKeyById(req.params.id);
      return { ...result, keys: keyPool.listMaskedKeys() };
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : 'Key not found.' });
    }
  });
}
