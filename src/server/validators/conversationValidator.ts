import { z } from 'zod';
import { PROCESSING_STATUSES, SCENARIO_TYPES } from '../models/Conversation.ts';

export const messageTurnSchema = z.object({
  speaker: z.enum(['customer', 'agent']),
  text: z.string().trim().min(1, 'Message text cannot be empty').max(10000),
  timestampOffsetSec: z.number().min(0).max(86400).optional().default(0),
});

export const createConversationSchema = z
  .object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
    agentName: z.string().trim().min(2).max(120).optional().default('Autonomous Voice Agent'),
    scenario: z.enum(SCENARIO_TYPES).optional().default('custom'),
    language: z.string().trim().min(2).max(16).optional().default('en'),
    messages: z.array(messageTurnSchema).max(500).optional(),
    transcript: z.string().trim().max(100000).optional(),
    source: z.enum(['simulator', 'api', 'batch', 'monitoring_sim']).optional().default('simulator'),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine(
    (data) =>
      (Array.isArray(data.messages) && data.messages.length > 0) ||
      (typeof data.transcript === 'string' && data.transcript.trim().length > 0),
    {
      message: 'Either non-empty messages array or non-empty transcript text is required',
    }
  );

export const generateSampleSchema = z.object({
  scenario: z.enum(SCENARIO_TYPES).optional(),
  variant: z.number().int().min(0).max(1000).optional(),
});

export const listConversationsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  scenario: z.enum(SCENARIO_TYPES).optional(),
  status: z.enum(PROCESSING_STATUSES).optional(),
  source: z.enum(['simulator', 'api', 'batch', 'monitoring_sim', 'seed']).optional(),
  fromDate: z.string().datetime({ offset: true }).optional().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  toDate: z.string().datetime({ offset: true }).optional().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
