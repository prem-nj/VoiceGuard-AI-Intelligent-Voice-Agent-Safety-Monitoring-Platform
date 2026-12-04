import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createApp } from './app.ts';
import { connectDatabase, disconnectDatabase } from './config/db.ts';
import { env } from './config/env.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import { syncAllIndexes } from './models/index.ts';
import { startAnalysisQueueWorker, stopAnalysisQueueWorker } from './queue/analysisQueue.ts';
import { seedDatabase } from './services/seedService.ts';
import { logger } from './utils/logger.ts';

async function bootstrap(): Promise<void> {
  await connectDatabase();
  await syncAllIndexes();
  await seedDatabase();
  startAnalysisQueueWorker();

  const app = createApp();

  if (env.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage))',
          '/* HMR WebSocket disabled */ void 0'
        );
        res.setHeader('Content-Type', 'application/javascript');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use(errorHandler);

  const server = app.listen(env.port, '0.0.0.0', () => {
    logger.info('VoiceGuard AI server listening', {
      port: env.port,
      nodeEnv: env.nodeEnv,
      url: `http://0.0.0.0:${env.port}`,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info('Shutting down gracefully', { signal });
    stopAnalysisQueueWorker();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Fatal server startup error', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
