import cors from 'cors';
import express, { Request, Response } from 'express';
import helmet from 'helmet';
import { getDatabaseStatus } from './config/db.ts';
import { env } from './config/env.ts';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.ts';
import { apiRateLimiter } from './middleware/rateLimiter.ts';
import { requestIdMiddleware } from './middleware/requestId.ts';
import alertRoutes from './routes/alertRoutes.ts';
import analysisRoutes from './routes/analysisRoutes.ts';
import analyticsRoutes from './routes/analyticsRoutes.ts';
import authRoutes from './routes/authRoutes.ts';
import conversationRoutes from './routes/conversationRoutes.ts';
import invariantsRoutes from './routes/invariantsRoutes.ts';
import monitoringRoutes from './routes/monitoringRoutes.ts';
import policyRoutes from './routes/policyRoutes.ts';

export function createApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);

  app.use(
    helmet({
      contentSecurityPolicy:
        env.nodeEnv === 'production'
          ? {
              directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
                imgSrc: ["'self'", 'data:', 'blob:'],
                connectSrc: ["'self'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                frameAncestors: ["'self'"],
                upgradeInsecureRequests: null,
              },
            }
          : false,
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
        if (
          allowedOrigins.has(origin) ||
          origin.endsWith('.run.app') ||
          origin.endsWith('.app.github.dev') ||
          origin.endsWith('.githubpreview.dev')
        ) {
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

  app.use('/api', apiRateLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/policies', policyRoutes);
  app.use('/api/conversations', conversationRoutes);
  app.use('/api/analyses', analysisRoutes);
  app.use('/api/alerts', alertRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/monitoring', monitoringRoutes);
  app.use('/api/invariants', invariantsRoutes);

  // API 404 handler (frontend routes are handled after Vite/static middleware in server/index.ts)
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
