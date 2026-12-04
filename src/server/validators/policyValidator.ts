import { z } from 'zod';
import { POLICY_CATEGORIES, SEVERITY_LEVELS } from '../models/Policy.ts';

function isValidRegexPattern(pattern: string): boolean {
  if (!pattern || pattern.length > 300) return false;
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

const regexPatternSchema = z
  .string()
  .trim()
  .min(1, 'Pattern cannot be empty')
  .max(300, 'Pattern too long')
  .refine(isValidRegexPattern, { message: 'Invalid regular expression syntax' });

export const createPolicySchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{3,50}$/, 'Code must be 3-50 uppercase letters, digits, or underscores'),
  category: z.enum(POLICY_CATEGORIES),
  severity: z.enum(SEVERITY_LEVELS),
  description: z.string().trim().min(5).max(1000),
  patterns: z.array(regexPatternSchema).max(30).default([]),
  guidance: z.string().trim().max(1000).optional().default(''),
  enabled: z.boolean().optional().default(true),
});

export const updatePolicySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    category: z.enum(POLICY_CATEGORIES).optional(),
    severity: z.enum(SEVERITY_LEVELS).optional(),
    description: z.string().trim().min(5).max(1000).optional(),
    patterns: z.array(regexPatternSchema).max(30).optional(),
    guidance: z.string().trim().max(1000).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const togglePolicySchema = z.object({
  enabled: z.boolean().optional(),
});

export const listPoliciesQuerySchema = z.object({
  category: z.enum(POLICY_CATEGORIES).optional(),
  severity: z.enum(SEVERITY_LEVELS).optional(),
  enabled: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
