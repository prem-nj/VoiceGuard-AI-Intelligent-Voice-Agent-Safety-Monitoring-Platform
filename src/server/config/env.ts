import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const ephemeralJwtSecret = crypto.randomBytes(32).toString('hex');

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const env = {
  port: parsePositiveInt(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  corsOrigin: process.env.CORS_ORIGIN || '',
  mongodbUri: process.env.MONGODB_URI || '',
  useInMemoryDb: process.env.USE_IN_MEMORY_DB === 'true',
  jwtSecret: process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0
    ? process.env.JWT_SECRET.trim()
    : ephemeralJwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
  analyzerMode: (process.env.ANALYZER_MODE?.trim() || 'auto') as 'auto' | 'gemini' | 'rule-based' | 'tiered',
  geminiTimeoutMs: parsePositiveInt(process.env.GEMINI_TIMEOUT_MS, 15000),
  geminiMaxRetries: parsePositiveInt(process.env.GEMINI_MAX_RETRIES, 3),
  queueConcurrency: parsePositiveInt(process.env.QUEUE_CONCURRENCY, 4),
  queuePollIntervalMs: parsePositiveInt(process.env.QUEUE_POLL_INTERVAL_MS, 1000),
  rateLimitWindowMs: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 60000),
  rateLimitMaxRequests: parsePositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, 120),
  seedAdminName: process.env.SEED_ADMIN_NAME?.trim() || 'VoiceGuard Admin',
  seedAdminEmail: (process.env.SEED_ADMIN_EMAIL?.trim() || 'admin@voiceguard.local').toLowerCase(),
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || '',
  seedAnalystEmail: (process.env.SEED_ANALYST_EMAIL?.trim() || 'analyst@voiceguard.local').toLowerCase(),
  seedAnalystPassword: process.env.SEED_ANALYST_PASSWORD || '',
};
