import cors from 'cors';
import express, { Request, Response } from 'express';
import helmet from 'helmet';
import { getDatabaseStatus } from './config/db.ts';
import { env } from './config/env.ts';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.ts';
import { requestIdMiddleware } from './middleware/requestId.ts';

export function createApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);

  app.use(
    helmet({
      contentSecurityPolicy: env.nodeEnv === 'production' ? undefined : false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );

  const allowedOrigins = new Set(
    [env.corsOrigin, env.appUrl, 'http://localhost:3000', 'http://127.0.0.1:3000']
      .flatMap((v) => v.split(','))
      .map((v) => v.trim())
      .filter(Boolean)
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.has(origin) || origin.endsWith('.run.app')) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  const healthHandler = (_req: Request, res: Response) => {
    const db = getDatabaseStatus();
    const healthy = db.connected;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'voiceguard-ai',
      version: '1.0.0',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      db: {
        connected: db.connected,
        mode: db.mode,
        name: db.name,
      },
      analyzer: {
        geminiConfigured: Boolean(env.geminiApiKey),
        defaultMode: env.analyzerMode,
        geminiModel: env.geminiModel,
      },
    });
  };

  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  // API 404 handler (frontend routes are handled after Vite/static middleware in server/index.ts)
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
