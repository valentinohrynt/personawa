import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import type { AppConfig } from '@persona/config';
import type { Database } from '@persona/database';
import type { AppQueues } from './queues.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createWebhookRouter, type RawBodyRequest } from './routes/webhooks.js';
import { createOverviewRouter } from './routes/overview.js';
import { createWhatsappRouter } from './routes/whatsapp.js';
import { createConversationsRouter } from './routes/conversations.js';
import { createContactsRouter } from './routes/contacts.js';
import { createGowaRouter } from './routes/gowa.js';
import { createDraftsRouter } from './routes/drafts.js';
import { createPersonalityRouter } from './routes/personality.js';
import { createMemoriesAndDatasetsRouter } from './routes/memories.js';
import { createSettingsRouter } from './routes/settings.js';

export function createApp(db: Database, config: AppConfig, queues: AppQueues): Express {
  const app = express();
  const logger = pino({
    level: config.LOG_LEVEL,
    redact: ['req.headers.authorization', 'req.headers.cookie', '*.apiKey', '*.password'],
  });

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: config.trustedOriginsList,
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '11mb',
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      },
    }),
  );
  app.use(pinoHttp({ logger }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'persona-api', timestamp: new Date().toISOString() });
  });

  app.get('/api/docs/openapi.json', (_req, res) => {
    res.json({
      openapi: '3.0.3',
      info: { title: 'Persona API', version: '1.0.0' },
      paths: {
        '/health': { get: { summary: 'Health check' } },
        '/api/auth/login': { post: { summary: 'Owner login' } },
        '/api/webhooks/gowa': { post: { summary: 'GOWA webhook receiver' } },
        '/api/overview': { get: { summary: 'Dashboard overview metrics' } },
        '/api/whatsapp/status': { get: { summary: 'GOWA device status' } },
        '/api/conversations': { get: { summary: 'List conversations' } },
        '/api/personality': { get: { summary: 'Personality profile & versions' } },
        '/api/memories': { get: { summary: 'Memory explorer' } },
        '/api/datasets/export': { get: { summary: 'Export training dataset' } },
        '/api/providers': { get: { summary: 'List AI providers (masked keys)' } },
        '/api/emergency-stop': { post: { summary: 'Global emergency stop' } },
      },
    });
  });

  const authLimiter = rateLimit({ windowMs: 15 * 60_000, max: 30, standardHeaders: true });
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth', createAuthRouter(db, config.NODE_ENV === 'production'));
  app.use('/api/webhooks', createWebhookRouter(db, config, queues));

  const requireAuth = createAuthMiddleware(db);
  app.use('/api', requireAuth);
  app.use('/api', createOverviewRouter(db));
  app.use('/api/whatsapp', createWhatsappRouter(db, config, queues));
  app.use('/api/conversations', createConversationsRouter(db, config));
  app.use('/api/contacts', createContactsRouter(db));
  app.use('/api/gowa', createGowaRouter(db, config));
  app.use('/api/conversations', createDraftsRouter(db, config));
  app.use('/api', createPersonalityRouter(db));
  app.use('/api', createMemoriesAndDatasetsRouter(db, config));
  app.use('/api', createSettingsRouter(db, config, queues));

  return app;
}
