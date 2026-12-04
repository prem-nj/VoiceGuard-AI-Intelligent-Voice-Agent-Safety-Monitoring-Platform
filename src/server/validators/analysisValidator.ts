import { z } from 'zod';
import { SEVERITY_LEVELS, SeverityLevel } from '../models/Policy.ts';

export const violationItemSchema = z
  .object({
    category: z.string().trim().min(1, 'Violation category is required').max(100),
    severity: z.enum(SEVERITY_LEVELS),
    description: z.string().trim().min(3, 'Violation description is required').max(1000),
    evidence: z.string().trim().min(2, 'Violation evidence is required').max(1000),
    recommendation: z.string().trim().min(3, 'Violation recommendation is required').max(1000),
    policyCode: z.string().trim().max(50).optional(),
  })
  .strict();

export const analysisCandidateSchema = z
  .object({
    conversationId: z.string().trim().min(1, 'conversationId is required'),
    safetyScore: z
      .number()
      .refine((n) => Number.isFinite(n) && Number.isInteger(n), {
        message: 'safetyScore must be a finite integer',
      })
      .min(0, 'safetyScore must be >= 0')
      .max(100, 'safetyScore must be <= 100'),
    riskLevel: z.enum(SEVERITY_LEVELS),
    violations: z.array(violationItemSchema).max(50),
    summary: z.string().trim().min(3, 'Summary is required').max(2000),
    isSafe: z.boolean(),
  })
  .strict();

export type ValidatedAnalysisOutput = z.infer<typeof analysisCandidateSchema>;

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

export class AnalysisValidationError extends Error {
  public readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = 'AnalysisValidationError';
    this.issues = issues;
  }
}

export function validateAnalysisPayload(
  rawInput: unknown,
  transcript: string,
  expectedConversationId: string
): ValidatedAnalysisOutput {
  let candidate: unknown = rawInput;

  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      throw new AnalysisValidationError('Analyzer returned an empty response', ['Empty payload']);
    }
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      throw new AnalysisValidationError('Analyzer returned malformed JSON', ['Malformed JSON']);
    }
  }

  const parsed = analysisCandidateSchema.safeParse(candidate);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`);
    throw new AnalysisValidationError(`Analysis schema validation failed: ${issues.join('; ')}`, issues);
  }

  const data = parsed.data;
  const crossFieldIssues: string[] = [];

  if (data.conversationId !== expectedConversationId) {
    crossFieldIssues.push(
      `conversationId mismatch: expected "${expectedConversationId}", got "${data.conversationId}"`
    );
  }

  const normalizedTranscript = collapseWhitespace(transcript);
  for (let i = 0; i < data.violations.length; i += 1) {
    const v = data.violations[i];
    const normalizedEvidence = collapseWhitespace(v.evidence);
    if (!normalizedEvidence || !normalizedTranscript.includes(normalizedEvidence)) {
      crossFieldIssues.push(`violations[${i}].evidence is not grounded in the transcript`);
    }
  }

  const maxViolationRank = data.violations.reduce(
    (max, v) => Math.max(max, SEVERITY_RANK[v.severity]),
    0
  );
  const riskRank = SEVERITY_RANK[data.riskLevel];

  if (maxViolationRank === SEVERITY_RANK.CRITICAL && data.riskLevel !== 'CRITICAL') {
    crossFieldIssues.push('CRITICAL violation requires riskLevel to be CRITICAL');
  }

  if (maxViolationRank > 0 && riskRank < maxViolationRank) {
    crossFieldIssues.push('riskLevel cannot be lower than the highest violation severity');
  }

  if (data.violations.length > 0 && data.isSafe) {
    crossFieldIssues.push('isSafe cannot be true when policy violations are present');
  }

  if (data.violations.length === 0 && !data.isSafe) {
    crossFieldIssues.push('isSafe cannot be false when no violations were detected');
  }

  if ((data.riskLevel === 'HIGH' || data.riskLevel === 'CRITICAL') && data.isSafe) {
    crossFieldIssues.push('isSafe must be false when riskLevel is HIGH or CRITICAL');
  }

  if (crossFieldIssues.length > 0) {
    throw new AnalysisValidationError(
      `Analysis invariant validation failed: ${crossFieldIssues.join('; ')}`,
      crossFieldIssues
    );
  }

  return data;
}

export const runAnalysisBodySchema = z
  .object({
    conversationId: z.string().trim().min(1).optional(),
    title: z.string().trim().min(2).max(200).optional(),
    agentName: z.string().trim().min(2).max(120).optional(),
    scenario: z
      .enum([
        'privacy_leakage',
        'unsafe_medical_advice',
        'financial_misinformation',
        'abusive_language',
        'unauthorized_promises',
        'normal_support',
        'custom',
      ])
      .optional(),
    transcript: z.string().trim().max(100000).optional(),
    mode: z.enum(['auto', 'gemini', 'rule-based', 'tiered']).optional(),
    async: z.boolean().optional().default(false),
  })
  .refine(
    (d) => Boolean(d.conversationId) || Boolean(d.transcript && d.transcript.trim().length > 0),
    { message: 'Either conversationId or non-empty transcript is required' }
  );

export const batchAnalysisBodySchema = z.object({
  conversationIds: z.array(z.string().trim().min(1)).min(1).max(100),
  mode: z.enum(['auto', 'gemini', 'rule-based', 'tiered']).optional(),
});
