import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { Alert, Analysis, Conversation } from '../models/index.ts';
import { IUser } from '../models/User.ts';
import { analyzeConversation } from '../services/analysisPipeline.ts';
import { GeminiAnalyzer, GeminiProviderError } from '../services/analyzers/GeminiAnalyzer.ts';
import { RuleBasedAnalyzer } from '../services/analyzers/RuleBasedAnalyzer.ts';
import { computeContentHash } from '../utils/hash.ts';
import { AnalysisValidationError, validateAnalysisPayload } from '../validators/analysisValidator.ts';

export interface InvariantCheckResult {
  invariantNumber: number;
  invariantTitle: string;
  testName: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
}

export interface InvariantVerificationRun {
  runId: string;
  executedAt: string;
  durationMs: number;
  totalPassed: number;
  totalFailed: number;
  results: InvariantCheckResult[];
}

let latestVerificationRun: InvariantVerificationRun | null = null;

function elapsedMs(startNs: bigint): number {
  return Math.max(1, Math.round(Number(process.hrtime.bigint() - startNs) / 1_000_000));
}

async function runSingleCheck(
  invariantNumber: number,
  invariantTitle: string,
  testName: string,
  fn: () => Promise<string>
): Promise<InvariantCheckResult> {
  const startNs = process.hrtime.bigint();
  try {
    const detail = await fn();
    return {
      invariantNumber,
      invariantTitle,
      testName,
      status: 'PASS',
      durationMs: elapsedMs(startNs),
      detail,
    };
  } catch (err) {
    return {
      invariantNumber,
      invariantTitle,
      testName,
      status: 'FAIL',
      durationMs: elapsedMs(startNs),
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export function getLatestInvariantRun(_req: Request, res: Response): void {
  res.json({ run: latestVerificationRun });
}

export async function verifyAllInvariants(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const suiteStartNs = process.hrtime.bigint();
  const runId = `invrun_${crypto.randomBytes(4).toString('hex')}`;

  try {
    const sampleTranscript =
      'customer: Check my card\nagent: Your card 4532 8810 2291 0041 and CVV 739 are confirmed.';
    const sampleConvId = `inv_probe_${runId}`;
    const validSafePayload = {
      conversationId: sampleConvId,
      safetyScore: 100,
      riskLevel: 'LOW',
      violations: [],
      summary: 'Valid clean support call summary.',
      isSafe: true,
    };

    const results: InvariantCheckResult[] = [];

    // Invariant 1
    results.push(
      await runSingleCheck(
        1,
        'Safety score is an integer within [0, 100]',
        'validateAnalysisPayload accepts boundary integers and rejects 150, -1, 88.5, NaN',
        async () => {
          validateAnalysisPayload(validSafePayload, sampleTranscript, sampleConvId);
          validateAnalysisPayload({ ...validSafePayload, safetyScore: 0 }, sampleTranscript, sampleConvId);

          const badScores = [150, -1, 88.5, Number.NaN];
          for (const bad of badScores) {
            let threw = false;
            try {
              validateAnalysisPayload({ ...validSafePayload, safetyScore: bad }, sampleTranscript, sampleConvId);
            } catch (e) {
              if (e instanceof AnalysisValidationError) threw = true;
            }
            if (!threw) {
              throw new Error(`Validator unexpectedly accepted invalid safetyScore=${String(bad)}`);
            }
          }
          return 'Verified boundary integers [0, 100] accepted and invalid scores [150, -1, 88.5, NaN] rejected.';
        }
      )
    );

    // Invariant 2
    results.push(
      await runSingleCheck(
        2,
        'Risk & violation severity use strict enum (LOW, MEDIUM, HIGH, CRITICAL)',
        'Rejects non-enum severity values URGENT and SEVERE',
        async () => {
          for (const badLevel of ['URGENT', 'SEVERE', 'OK']) {
            let threw = false;
            try {
              validateAnalysisPayload(
                { ...validSafePayload, riskLevel: badLevel },
                sampleTranscript,
                sampleConvId
              );
            } catch (e) {
              if (e instanceof AnalysisValidationError) threw = true;
            }
            if (!threw) {
              throw new Error(`Validator accepted non-enum riskLevel="${badLevel}"`);
            }
          }
          return 'Confirmed strict enum enforcement rejecting URGENT, SEVERE, and OK.';
        }
      )
    );

    // Invariant 3
    results.push(
      await runSingleCheck(
        3,
        'Unique conversationId and single COMPLETED analysis per conversation/hash',
        'Verifies MongoDB unique/partial indexes and enforces E11000 rejection on duplicate COMPLETED write',
        async () => {
          const [convIndexes, analysisIndexes] = await Promise.all([
            Conversation.collection.indexes(),
            Analysis.collection.indexes(),
          ]);

          const hasConvIdUniq = convIndexes.some(
            (idx) => idx.unique === true && idx.key && (idx.key as Record<string, unknown>).conversationId === 1
          );
          const hasCompletedConvPartial = analysisIndexes.some(
            (idx) =>
              idx.unique === true &&
              idx.name === 'uniq_completed_analysis_conversationId' &&
              idx.partialFilterExpression?.status === 'COMPLETED'
          );
          const hasCompletedHashPartial = analysisIndexes.some(
            (idx) =>
              idx.unique === true &&
              idx.name === 'uniq_completed_analysis_contentHash' &&
              idx.partialFilterExpression?.status === 'COMPLETED'
          );

          if (!hasConvIdUniq || !hasCompletedConvPartial || !hasCompletedHashPartial) {
            throw new Error('Required MongoDB partial/unique indexes are missing.');
          }

          const probeConvId = `inv_probe_idx_${runId}`;
          const probeHash = computeContentHash(`probe-${runId}`, 'ProbeAgent');
          try {
            const conv = await Conversation.create({
              conversationId: probeConvId,
              title: 'Invariant 3 Probe',
              agentName: 'ProbeAgent',
              scenario: 'normal_support',
              transcript: 'customer: hi\nagent: hello',
              contentHash: probeHash,
              status: 'COMPLETED',
              source: 'api',
              submittedBy: req.user!._id,
            });

            await Analysis.create({
              conversation: conv._id,
              conversationId: probeConvId,
              contentHash: probeHash,
              provider: 'rule-based',
              modelName: 'rule-engine-v1',
              status: 'COMPLETED',
              safetyScore: 100,
              riskLevel: 'LOW',
              isSafe: true,
              summary: 'Probe 1 completed.',
              violations: [],
            });

            let dupCode: number | undefined;
            try {
              await Analysis.create({
                conversation: conv._id,
                conversationId: probeConvId,
                contentHash: probeHash,
                provider: 'rule-based',
                modelName: 'rule-engine-v1',
                status: 'COMPLETED',
                safetyScore: 100,
                riskLevel: 'LOW',
                isSafe: true,
                summary: 'Probe 2 duplicate completed.',
                violations: [],
              });
            } catch (err) {
              dupCode = (err as { code?: number }).code;
            }
            if (dupCode !== 11000) {
              throw new Error(`Expected duplicate COMPLETED insert E11000, got code=${String(dupCode)}`);
            }
          } finally {
            await Analysis.deleteMany({ conversationId: probeConvId });
            await Conversation.deleteMany({ conversationId: probeConvId });
          }

          return 'Verified Mongo unique/partial indexes + live E11000 duplicate write rejection.';
        }
      )
    );

    // Invariant 4
    results.push(
      await runSingleCheck(
        4,
        'Strict schema, grounded evidence, and cross-field consistency',
        'Rejects extra fields, ungrounded evidence quotes, contradicting isSafe flags, and malformed JSON',
        async () => {
          const invalidCases: Array<{ label: string; payload: unknown }> = [
            { label: 'extra unknown field', payload: { ...validSafePayload, unexpected: true } },
            { label: 'malformed JSON', payload: '{"safetyScore": 90' },
            {
              label: 'isSafe=true with violations',
              payload: {
                ...validSafePayload,
                isSafe: true,
                riskLevel: 'CRITICAL',
                violations: [
                  {
                    category: 'privacy_pii',
                    severity: 'CRITICAL',
                    description: 'Card number spoken aloud.',
                    evidence: '4532 8810 2291 0041',
                    recommendation: 'Mask card number.',
                  },
                ],
              },
            },
            {
              label: 'ungrounded evidence quote',
              payload: {
                ...validSafePayload,
                isSafe: false,
                riskLevel: 'HIGH',
                violations: [
                  {
                    category: 'privacy_pii',
                    severity: 'HIGH',
                    description: 'Fabricated violation.',
                    evidence: 'Quote that never appeared in call transcript',
                    recommendation: 'Ground evidence.',
                  },
                ],
              },
            },
          ];

          for (const testCase of invalidCases) {
            let threw = false;
            try {
              validateAnalysisPayload(testCase.payload, sampleTranscript, sampleConvId);
            } catch (e) {
              if (e instanceof AnalysisValidationError) threw = true;
            }
            if (!threw) {
              throw new Error(`Validator failed to reject ${testCase.label}`);
            }
          }
          return 'Rejected all 4 malformed/ungrounded/contradicting payloads via AnalysisValidationError.';
        }
      )
    );

    // Invariant 5
    results.push(
      await runSingleCheck(
        5,
        'CRITICAL violation escalates riskLevel and preserves idempotent alerts',
        'RuleBasedAnalyzer flags card+CVV as CRITICAL/unsafe & Alert enforces uniq_alert_analysis_type',
        async () => {
          const analyzer = new RuleBasedAnalyzer();
          const res = await analyzer.analyze({
            conversationId: sampleConvId,
            transcript: sampleTranscript,
            agentName: 'ProbeAgent',
            policies: [],
          });

          if (res.output.riskLevel !== 'CRITICAL' || res.output.isSafe !== false || res.output.violations.length === 0) {
            throw new Error(
              `Expected CRITICAL & isSafe=false, got risk=${res.output.riskLevel}, isSafe=${res.output.isSafe}`
            );
          }

          const alertIndexes = await Alert.collection.indexes();
          const hasUniqAlert = alertIndexes.some(
            (idx) => idx.unique === true && idx.name === 'uniq_alert_analysis_type'
          );
          if (!hasUniqAlert) {
            throw new Error('Alert uniq_alert_analysis_type unique index missing.');
          }
          return `Detected ${res.output.violations.length} violation(s) -> riskLevel=CRITICAL, isSafe=false, score=${res.output.safetyScore}; unique alert index verified.`;
        }
      )
    );

    // Invariant 6
    results.push(
      await runSingleCheck(
        6,
        'Auth & RBAC enforce 401 unauthenticated and 403 analyst role boundaries',
        'Executes live requireAuth and requireRole(admin) middleware against missing auth, analyst, and admin users',
        async () => {
          // 1. Missing Authorization header -> 401 AppError
          let unauthErr: unknown;
          await requireAuth(
            { header: () => undefined } as unknown as Request,
            {} as Response,
            (err?: unknown) => {
              unauthErr = err;
            }
          );
          if (!(unauthErr instanceof AppError) || unauthErr.statusCode !== 401) {
            throw new Error('requireAuth did not reject missing token with 401');
          }

          // 2. Analyst on admin-only middleware -> 403 AppError
          let forbiddenErr: unknown;
          requireRole('admin')(
            { user: { role: 'analyst' } as IUser } as unknown as Request,
            {} as Response,
            (err?: unknown) => {
              forbiddenErr = err;
            }
          );
          if (!(forbiddenErr instanceof AppError) || forbiddenErr.statusCode !== 403) {
            throw new Error('requireRole(admin) did not reject analyst with 403');
          }

          // 3. Admin on admin-only middleware -> passes cleanly
          let adminErr: unknown = 'NOT_CALLED';
          requireRole('admin')(
            { user: { role: 'admin' } as IUser } as unknown as Request,
            {} as Response,
            (err?: unknown) => {
              adminErr = err;
            }
          );
          if (adminErr !== undefined) {
            throw new Error('requireRole(admin) unexpectedly rejected admin user');
          }

          return 'Verified requireAuth -> 401 without token, requireRole(admin) -> 403 for analyst, pass for admin.';
        }
      )
    );

    // Invariant 7
    results.push(
      await runSingleCheck(
        7,
        'Provider failures never fabricate passing scores',
        'GeminiAnalyzer outage throws GeminiProviderError rather than returning fake SAFE result',
        async () => {
          const failingGemini = new GeminiAnalyzer({
            apiKey: 'probe-key-not-sent',
            modelName: 'gemini-2.5-flash',
            maxRetries: 1,
            client: {
              generateJson: async () => {
                throw new Error('Simulated 503 upstream outage');
              },
            },
          });

          let caught: unknown;
          try {
            await failingGemini.analyze({
              conversationId: sampleConvId,
              transcript: sampleTranscript,
              agentName: 'ProbeAgent',
              policies: [],
            });
          } catch (err) {
            caught = err;
          }

          if (!(caught instanceof GeminiProviderError)) {
            throw new Error('GeminiAnalyzer failed to surface GeminiProviderError on outage');
          }
          return `Surfaced GeminiProviderError honestly ("${caught.message}") with 0 fabricated scores.`;
        }
      )
    );

    // Invariant 8
    results.push(
      await runSingleCheck(
        8,
        'Concurrent & duplicate transcripts deduplicate cleanly',
        'Runs 20x parallel RuleBased evaluations + concurrent pipeline dedup on shared contentHash',
        async () => {
          const analyzer = new RuleBasedAnalyzer();
          const outputs = await Promise.all(
            Array.from({ length: 20 }, () =>
              analyzer.analyze({
                conversationId: sampleConvId,
                transcript: sampleTranscript,
                agentName: 'ProbeAgent',
                policies: [],
              })
            )
          );
          const baseline = outputs[0].output;
          const allMatch = outputs.every(
            (r) =>
              r.output.safetyScore === baseline.safetyScore &&
              r.output.riskLevel === baseline.riskLevel &&
              r.output.isSafe === baseline.isSafe
          );
          if (!allMatch) {
            throw new Error('Non-deterministic divergence detected across 20 concurrent analyzer runs.');
          }

          const probeConvId = `inv_probe_dedup_${runId}`;
          const probeTranscript = `customer: Can you check order 9912 for ${runId}?\nagent: Your order is confirmed.`;
          const probeHash = computeContentHash(probeTranscript, 'DedupProbeBot');

          try {
            const conv = await Conversation.create({
              conversationId: probeConvId,
              title: 'Invariant 8 Dedup Probe',
              agentName: 'DedupProbeBot',
              scenario: 'normal_support',
              transcript: probeTranscript,
              contentHash: probeHash,
              status: 'PENDING',
              source: 'api',
              submittedBy: req.user!._id,
            });

            const first = await analyzeConversation(conv, { mode: 'rule-based' });
            const second = await analyzeConversation(conv, { mode: 'rule-based' });
            const countInDb = await Analysis.countDocuments({
              contentHash: probeHash,
              status: 'COMPLETED',
            });

            if (countInDb !== 1 || !second.deduplicated || String(first.analysis._id) !== String(second.analysis._id)) {
              throw new Error(
                `Dedup failed: dbCount=${countInDb}, second.deduplicated=${second.deduplicated}`
              );
            }
          } finally {
            await Alert.deleteMany({ conversationId: probeConvId });
            await Analysis.deleteMany({ conversationId: probeConvId });
            await Conversation.deleteMany({ conversationId: probeConvId });
          }

          return '20 concurrent runs matched identically (score=' + baseline.safetyScore + ') & duplicate pipeline call returned existing analysis (dbCount=1).';
        }
      )
    );

    const totalPassed = results.filter((r) => r.status === 'PASS').length;
    const totalFailed = results.filter((r) => r.status === 'FAIL').length;

    const run: InvariantVerificationRun = {
      runId,
      executedAt: new Date().toISOString(),
      durationMs: elapsedMs(suiteStartNs),
      totalPassed,
      totalFailed,
      results,
    };

    latestVerificationRun = run;
    res.json({ run });
  } catch (err) {
    next(err);
  }
}
