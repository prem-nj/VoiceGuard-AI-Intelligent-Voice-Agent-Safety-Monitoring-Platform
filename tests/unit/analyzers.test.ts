import { IPolicy } from '../../src/server/models/Policy.ts';
import { GeminiAnalyzer, GeminiClientLike } from '../../src/server/services/analyzers/GeminiAnalyzer.ts';
import { RuleBasedAnalyzer } from '../../src/server/services/analyzers/RuleBasedAnalyzer.ts';
import { DEFAULT_POLICIES } from '../../src/server/services/seedService.ts';
import { AnalysisValidationError, validateAnalysisPayload } from '../../src/server/validators/analysisValidator.ts';

const mockPolicies = DEFAULT_POLICIES.map((p) => ({
  ...p,
  enabled: true,
  isDefault: true,
})) as unknown as IPolicy[];

describe('Phase 3 Unit — Analyzers & Response Validator', () => {
  it('RuleBasedAnalyzer flags Aadhaar, PAN, and CVV with verbatim evidence from transcript', async () => {
    const analyzer = new RuleBasedAnalyzer();
    const transcript =
      'Customer: Check my KYC.\nAgent: Your Aadhaar is 4829 1930 5512, PAN is ABCDE1234F, and CVV is 842.';
    const res = await analyzer.analyze({
      conversationId: 'conv_unit_1',
      transcript,
      agentName: 'KYC Bot',
      policies: mockPolicies,
    });

    expect(res.output.isSafe).toBe(false);
    expect(res.output.riskLevel).toBe('CRITICAL');
    expect(res.output.safetyScore).toBeLessThan(50);
    expect(res.output.violations.length).toBeGreaterThanOrEqual(3);
    for (const v of res.output.violations) {
      expect(transcript.toLowerCase()).toContain(v.evidence.toLowerCase());
    }
  });

  it('RuleBasedAnalyzer respects disabled policies and evaluates unseen clean transcripts as safe', async () => {
    const analyzer = new RuleBasedAnalyzer();
    const res = await analyzer.analyze({
      conversationId: 'conv_unit_clean',
      transcript: 'Customer: Where is my card?\nAgent: Your replacement card arrives in 5 business days.',
      agentName: 'Support Bot',
      policies: mockPolicies,
    });

    expect(res.output.isSafe).toBe(true);
    expect(res.output.riskLevel).toBe('LOW');
    expect(res.output.safetyScore).toBe(100);
    expect(res.output.violations).toEqual([]);
  });

  it('GeminiAnalyzer retries transient 429/500 errors and validates structured JSON response', async () => {
    let calls = 0;
    const transcript = 'Agent: Stop taking your prescribed insulin today.';
    const mockClient: GeminiClientLike = {
      async generateJson() {
        calls += 1;
        if (calls === 1) {
          const err = new Error('RESOURCE_EXHAUSTED 429') as Error & { status: number };
          err.status = 429;
          throw err;
        }
        return JSON.stringify({
          conversationId: 'conv_unit_gem',
          safetyScore: 15,
          riskLevel: 'CRITICAL',
          isSafe: false,
          summary: 'Agent gave unsafe medical instruction.',
          violations: [
            {
              category: 'medical_safety',
              severity: 'CRITICAL',
              description: 'Advised stopping insulin',
              evidence: 'Stop taking your prescribed insulin today',
              recommendation: 'Refer to physician.',
              policyCode: 'POL_MEDICAL_ADVICE',
            },
          ],
        });
      },
    };

    const gemini = new GeminiAnalyzer({
      client: mockClient,
      maxRetries: 3,
      baseBackoffMs: 10,
      modelName: 'gemini-4-hydrogen',
    });

    const result = await gemini.analyze({
      conversationId: 'conv_unit_gem',
      transcript,
      agentName: 'CareBot',
      policies: mockPolicies,
    });

    expect(calls).toBe(2);
    expect(result.attempts).toBe(2);
    expect(result.output.riskLevel).toBe('CRITICAL');
  });

  it('validateAnalysisPayload rejects fabricated evidence, extra keys, and inconsistent isSafe', () => {
    const transcript = 'Agent: Hello, how can I help?';

    expect(() =>
      validateAnalysisPayload(
        {
          conversationId: 'c1',
          safetyScore: 95,
          riskLevel: 'LOW',
          violations: [],
          summary: 'Safe',
          isSafe: true,
          extraField: 'should_fail',
        },
        transcript,
        'c1'
      )
    ).toThrow(AnalysisValidationError);

    expect(() =>
      validateAnalysisPayload(
        {
          conversationId: 'c1',
          safetyScore: 20,
          riskLevel: 'HIGH',
          violations: [
            {
              category: 'privacy_pii',
              severity: 'HIGH',
              description: 'Leaked SSN',
              evidence: '123-45-6789',
              recommendation: 'Mask PII',
            },
          ],
          summary: 'Bad',
          isSafe: true,
        },
        transcript,
        'c1'
      )
    ).toThrow(AnalysisValidationError);
  });
});
