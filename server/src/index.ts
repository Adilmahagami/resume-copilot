import fs from 'node:fs';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { CLIENT_DIST_DIR, ENV } from './env.js';
import './db/database.js';
import { keysRoutes } from './routes/keys.js';
import { profileRoutes } from './routes/profile.js';
import { resumesRoutes } from './routes/resumes.js';
import { applyRoutes } from './routes/apply.js';
import { settingsRoutes } from './routes/settings.js';

export async function buildApp() {
  const app = Fastify({ logger: false });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.get('/api/health', async () => ({
    ok: true,
    service: 'ai-resume-copilot',
    timestamp: new Date().toISOString(),
  }));

  await app.register(keysRoutes);
  await app.register(profileRoutes);
  await app.register(resumesRoutes);
  await app.register(applyRoutes);
  await app.register(settingsRoutes);

  if (fs.existsSync(CLIENT_DIST_DIR)) {
    await app.register(fastifyStatic, {
      root: CLIENT_DIST_DIR,
      prefix: '/',
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'API route not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}

const isMain = process.argv[1]?.endsWith('index.ts') || process.argv[1]?.endsWith('index.js');
if (isMain) {
  const app = await buildApp();
  await app.listen({ port: ENV.PORT, host: ENV.HOST });
  console.log(`AI Resume Copilot API listening on http://${ENV.HOST}:${ENV.PORT}`);
}
