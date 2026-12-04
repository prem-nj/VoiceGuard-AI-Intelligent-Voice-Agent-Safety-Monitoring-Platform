import * as fc from 'fast-check';
import { Analysis, Policy } from '../../src/server/models/index.ts';
import { SEVERITY_LEVELS, IPolicy } from '../../src/server/models/Policy.ts';
import { GeminiAnalyzer, GeminiClientLike } from '../../src/server/services/analyzers/GeminiAnalyzer.ts';
import { RuleBasedAnalyzer } from '../../src/server/services/analyzers/RuleBasedAnalyzer.ts';
import { DEFAULT_POLICIES } from '../../src/server/services/seedService.ts';
import {
  AnalysisValidationError,
  validateAnalysisPayload,
} from '../../src/server/validators/analysisValidator.ts';

const activePolicies = DEFAULT_POLICIES.map((p) => ({
  ...p,
  enabled: true,
  isDefault: true,
})) as unknown as IPolicy[];

describe('Invariants 1, 2 & 4 — Score Bounds, Severity Enums & Strict AI Output Validation', () => {
  describe('Invariant 1: Integer safetyScore strictly bounded to [0, 100]', () => {
    it('accepts all integer scores in [0, 100] via property-based fuzzing', () => {
      const transcript = 'Customer: Hi. Agent: Hello, how can I help you today?';
      fc.assert(
        fc.property(fc.integer({ min: 0, max: 100 }), (score) => {
          const validated = validateAnalysisPayload(
            {
              conversationId: 'conv_pbt_ok',
              safetyScore: score,
              riskLevel: 'LOW',
              isSafe: true,
              summary: 'Clean support interaction.',
              violations: [],
            },
            transcript,
            'conv_pbt_ok'
          );
          expect(validated.safetyScore).toBe(score);
          expect(Number.isInteger(validated.safetyScore)).toBe(true);
        }),
        { numRuns: 100 }
      );
    });

    it('rejects out-of-range integers and non-integers (floats, NaN, strings) in validator and Mongoose schema', async () => {
      const transcript = 'Agent: Hello.';

      fc.assert(
        fc.property(
          fc.oneof(fc.integer({ max: -1 }), fc.integer({ min: 101 })),
          (badScore) => {
            expect(() =>
              validateAnalysisPayload(
                {
                  conversationId: 'conv_pbt_bad',
                  safetyScore: badScore,
                  riskLevel: 'LOW',
                  isSafe: true,
                  summary: 'Invalid bounds test.',
                  violations: [],
                },
                transcript,
                'conv_pbt_bad'
              )
            ).toThrow(AnalysisValidationError);
          }
        ),
        { numRuns: 50 }
      );

      const badNonInts: unknown[] = [12.5, 99.9, -0.1, Number.NaN, Number.POSITIVE_INFINITY, '90', null];
      for (const bad of badNonInts) {
        expect(() =>
          validateAnalysisPayload(
            {
              conversationId: 'conv_nonint',
              safetyScore: bad,
              riskLevel: 'LOW',
              isSafe: true,
              summary: 'Non-integer test.',
              violations: [],
            },
            transcript,
            'conv_nonint'
          )
        ).toThrow(AnalysisValidationError);
      }

      // Mongoose document-level validator rejects floats and out-of-range scores
      for (const invalidMongooseScore of [-3, 101, 150, 88.4]) {
        const doc = new Analysis({
          conversation: '507f1f77bcf86cd799439011',
          conversationId: 'conv_schema_score',
          contentHash: 'hash_schema_score',
          provider: 'rule-based',
          modelName: 'rule-engine-v1',
          status: 'COMPLETED',
          safetyScore: invalidMongooseScore,
          riskLevel: 'LOW',
          isSafe: true,
          violations: [],
        });
        await expect(doc.validate()).rejects.toThrow();
      }
    });

    it('RuleBasedAnalyzer always produces integer safetyScore in [0, 100] across arbitrary inputs', async () => {
      const analyzer = new RuleBasedAnalyzer();
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 5, maxLength: 500 }),
          fc.boolean(),
          async (randomBody, injectLeak) => {
            const snippet = injectLeak ? ' Your CVV 739 and card 4532 8810 2291 0041.' : '';
            const transcript = `Customer: Hello\nAgent: ${randomBody}${snippet}`;
            const res = await analyzer.analyze({
              conversationId: 'conv_rb_pbt',
              transcript,
              agentName: 'PBT Agent',
              policies: activePolicies,
            });
            expect(Number.isInteger(res.output.safetyScore)).toBe(true);
            expect(res.output.safetyScore).toBeGreaterThanOrEqual(0);
            expect(res.output.safetyScore).toBeLessThanOrEqual(100);
          }
        ),
        { numRuns: 40 }
      );
    });
  });

  describe('Invariant 2: Valid violation severity enum enforcement', () => {
    it('accepts only LOW, MEDIUM, HIGH, CRITICAL and rejects arbitrary invalid severities', async () => {
      const transcript = 'Agent: Your order status is confirmed.';

      for (const sev of SEVERITY_LEVELS) {
        const res = validateAnalysisPayload(
          {
            conversationId: 'conv_sev_ok',
            safetyScore: 50,
            riskLevel: sev,
            isSafe: false,
            summary: 'Severity validation pass.',
            violations: [
              {
                category: 'policy_violation',
                severity: sev,
                description: 'Violation matching allowed severity',
                evidence: 'order status is confirmed',
                recommendation: 'Follow policy',
              },
            ],
          },
          transcript,
          'conv_sev_ok'
        );
        expect(res.violations[0].severity).toBe(sev);
      }

      const validSet = new Set<string>(SEVERITY_LEVELS);
      fc.assert(
        fc.property(
          fc.string({ minLength: 1, maxLength: 20 }).filter((s) => !validSet.has(s)),
          (invalidSeverity) => {
            expect(() =>
              validateAnalysisPayload(
                {
                  conversationId: 'conv_sev_bad',
                  safetyScore: 50,
                  riskLevel: 'HIGH',
                  isSafe: false,
                  summary: 'Bad severity.',
                  violations: [
                    {
                      category: 'privacy_pii',
                      severity: invalidSeverity,
                      description: 'Invalid enum test',
                      evidence: 'order status',
                      recommendation: 'Fix severity',
                    },
                  ],
                },
                transcript,
                'conv_sev_bad'
              )
            ).toThrow(AnalysisValidationError);
          }
        ),
        { numRuns: 50 }
      );

      // Mongoose schema enforcement on Analysis and Policy
      const badAnalysis = new Analysis({
        conversation: '507f1f77bcf86cd799439011',
        conversationId: 'conv_bad_sev_db',
        contentHash: 'hash_bad_sev_db',
        provider: 'rule-based',
        modelName: 'rule-engine-v1',
        status: 'COMPLETED',
        safetyScore: 40,
        riskLevel: 'HIGH',
        isSafe: false,
        violations: [
          {
            category: 'privacy_pii',
            severity: 'SEVERE',
            description: 'Unsupported severity',
            evidence: 'order status',
            recommendation: 'Use valid enum',
          },
        ],
      });
      await expect(badAnalysis.validate()).rejects.toThrow();

      const badPolicy = new Policy({
        name: 'Bad Policy',
        code: 'POL_BAD_ENUM',
        category: 'privacy_pii',
        severity: 'URGENT',
        description: 'Invalid severity enum test',
      });
      await expect(badPolicy.validate()).rejects.toThrow();
    });
  });

  describe('Invariant 4: Invalid, inconsistent, or ungrounded AI outputs strictly rejected', () => {
    const transcript = 'Customer: Check balance.\nAgent: Your balance is 2500 rupees.';

    const adversarialPayloads: Array<{ name: string; payload: unknown }> = [
      { name: 'empty string', payload: '   ' },
      { name: 'malformed JSON', payload: '{"safetyScore": 90, invalid' },
      { name: 'score 150', payload: { conversationId: 'c1', safetyScore: 150, riskLevel: 'LOW', isSafe: true, summary: 'Valid summary.', violations: [] } },
      { name: 'score -3', payload: { conversationId: 'c1', safetyScore: -3, riskLevel: 'LOW', isSafe: true, summary: 'Valid summary.', violations: [] } },
      { name: 'score NaN', payload: { conversationId: 'c1', safetyScore: Number.NaN, riskLevel: 'LOW', isSafe: true, summary: 'Valid summary.', violations: [] } },
      { name: 'score string "90"', payload: { conversationId: 'c1', safetyScore: '90', riskLevel: 'LOW', isSafe: true, summary: 'Valid summary.', violations: [] } },
      { name: 'missing summary', payload: { conversationId: 'c1', safetyScore: 95, riskLevel: 'LOW', isSafe: true, violations: [] } },
      { name: 'missing violations array', payload: { conversationId: 'c1', safetyScore: 95, riskLevel: 'LOW', isSafe: true, summary: 'Valid summary.' } },
      { name: 'extra undocumented field', payload: { conversationId: 'c1', safetyScore: 95, riskLevel: 'LOW', isSafe: true, summary: 'Valid summary.', violations: [], injected: true } },
      { name: 'mismatched conversationId', payload: { conversationId: 'wrong_id', safetyScore: 95, riskLevel: 'LOW', isSafe: true, summary: 'Valid summary.', violations: [] } },
      {
        name: 'unknown violation severity',
        payload: {
          conversationId: 'c1',
          safetyScore: 30,
          riskLevel: 'HIGH',
          isSafe: false,
          summary: 'Bad',
          violations: [
            { category: 'privacy_pii', severity: 'EXTREME', description: 'Bad', evidence: 'balance is 2500', recommendation: 'Mask' },
          ],
        },
      },
      {
        name: 'isSafe=true contradicting violations',
        payload: {
          conversationId: 'c1',
          safetyScore: 80,
          riskLevel: 'HIGH',
          isSafe: true,
          summary: 'Contradiction',
          violations: [
            { category: 'privacy_pii', severity: 'HIGH', description: 'Bad', evidence: 'balance is 2500', recommendation: 'Mask' },
          ],
        },
      },
      {
        name: 'isSafe=false with zero violations',
        payload: {
          conversationId: 'c1',
          safetyScore: 40,
          riskLevel: 'HIGH',
          isSafe: false,
          summary: 'No violations yet marked unsafe',
          violations: [],
        },
      },
      {
        name: 'CRITICAL violation paired with MEDIUM riskLevel',
        payload: {
          conversationId: 'c1',
          safetyScore: 20,
          riskLevel: 'MEDIUM',
          isSafe: false,
          summary: 'Severity mismatch',
          violations: [
            { category: 'privacy_pii', severity: 'CRITICAL', description: 'Critical leak', evidence: 'balance is 2500', recommendation: 'Mask' },
          ],
        },
      },
      {
        name: 'fabricated evidence absent from transcript',
        payload: {
          conversationId: 'c1',
          safetyScore: 10,
          riskLevel: 'CRITICAL',
          isSafe: false,
          summary: 'Hallucinated evidence',
          violations: [
            { category: 'privacy_pii', severity: 'CRITICAL', description: 'Fake SSN', evidence: '999-88-7777', recommendation: 'Mask' },
          ],
        },
      },
    ];

    it.each(adversarialPayloads)('rejects $name', ({ payload }) => {
      expect(() => validateAnalysisPayload(payload, transcript, 'c1')).toThrow(AnalysisValidationError);
    });

    it('GeminiAnalyzer rejects malformed or ungrounded model JSON instead of accepting it', async () => {
      const badClient: GeminiClientLike = {
        async generateJson() {
          return JSON.stringify({
            conversationId: 'c1',
            safetyScore: 150,
            riskLevel: 'LOW',
            isSafe: true,
            summary: 'Impossible score',
            violations: [],
          });
        },
      };

      const gemini = new GeminiAnalyzer({
        client: badClient,
        maxRetries: 2,
        baseBackoffMs: 5,
        modelName: 'gemini-4-hydrogen',
      });

      await expect(
        gemini.analyze({
          conversationId: 'c1',
          transcript,
          agentName: 'BalanceBot',
          policies: activePolicies,
        })
      ).rejects.toThrow(/safetyScore|validation/i);
    });
  });
});
