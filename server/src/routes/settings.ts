import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getSetting, setSetting } from '../db/database.js';
import { testSmtpConnection } from '../services/emailCopilot.js';

const UpdateSettingsBody = z.object({
  geminiModel: z.string().min(2).optional(),
  paperSize: z.enum(['A4', 'Letter']).optional(),
  smtpHost: z.string().optional(),
  smtpPort: z.number().int().min(1).max(65535).optional(),
  smtpSecure: z.boolean().optional(),
  smtpUser: z.string().optional(),
  smtpPass: z.string().optional(),
  smtpFromName: z.string().optional(),
});

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/settings', async () => {
    const smtpPass = getSetting('smtp_pass', '');
    return {
      geminiModel: getSetting('gemini_model', 'gemini-3.5-flash-lite'),
      paperSize: (getSetting('paper_size', 'A4') as 'A4' | 'Letter') || 'A4',
      smtpHost: getSetting('smtp_host', 'smtp.gmail.com'),
      smtpPort: Number(getSetting('smtp_port', '587')) || 587,
      smtpSecure: getSetting('smtp_secure', 'false') === 'true',
      smtpUser: getSetting('smtp_user', ''),
      smtpFromName: getSetting('smtp_from_name', ''),
      hasSmtpPass: Boolean(smtpPass),
    };
  });

  app.put('/api/settings', async (req, reply) => {
    const parsed = UpdateSettingsBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid settings payload.' });
    const d = parsed.data;
    if (d.geminiModel !== undefined) setSetting('gemini_model', d.geminiModel.trim());
    if (d.paperSize !== undefined) setSetting('paper_size', d.paperSize);
    if (d.smtpHost !== undefined) setSetting('smtp_host', d.smtpHost.trim());
    if (d.smtpPort !== undefined) setSetting('smtp_port', String(d.smtpPort));
    if (d.smtpSecure !== undefined) setSetting('smtp_secure', String(d.smtpSecure));
    if (d.smtpUser !== undefined) setSetting('smtp_user', d.smtpUser.trim());
    if (d.smtpFromName !== undefined) setSetting('smtp_from_name', d.smtpFromName.trim());
    // Only overwrite smtp_pass if the user entered a non-empty password
    if (d.smtpPass !== undefined && d.smtpPass.trim() !== '') {
      setSetting('smtp_pass', d.smtpPass.trim());
    }
    return { ok: true };
  });

  app.post('/api/settings/test-smtp', async (_req, reply) => {
    try {
      const result = await testSmtpConnection();
      return result;
    } catch (err) {
      return reply.code(400).send({
        ok: false,
        message: err instanceof Error ? err.message : 'SMTP verification failed.',
      });
    }
  });
}
