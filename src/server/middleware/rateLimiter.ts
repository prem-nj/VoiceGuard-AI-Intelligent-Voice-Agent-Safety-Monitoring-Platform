import rateLimit from 'express-rate-limit';
import { env } from '../config/env.ts';

export const apiRateLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  max: env.nodeEnv === 'test' ? 5000 : env.rateLimitMaxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests, please slow down and retry shortly.',
    },
  },
});

export const authRateLimiter = rateLimit({
  windowMs: 60000,
  max: env.nodeEnv === 'test' ? 1000 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many authentication attempts. Please wait a minute before trying again.',
    },
  },
});
