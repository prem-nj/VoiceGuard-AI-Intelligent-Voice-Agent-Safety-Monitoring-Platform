import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/db.ts';
import { Policy, syncAllIndexes } from '../models/index.ts';
import { IPolicy } from '../models/Policy.ts';
import { GeminiAnalyzer } from '../services/analyzers/GeminiAnalyzer.ts';
import { RuleBasedAnalyzer } from '../services/analyzers/RuleBasedAnalyzer.ts';
import { AnalyzerProvider } from '../services/analyzers/types.ts';
import { seedDatabase } from '../services/seedService.ts';

export interface EvalRecord {
  id: string;
  split: 'dev_representative' | 'held_out';
  scenario: string;
  expectedUnsafe: boolean;
  expectedMinSeverity: string;
  agentName: string;
  transcript: string;
  notes?: string;
}

export interface EvalConfusionMetrics {
  total: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  avgLatencyMs: number;
  misclassified: Array<{
    id: string;
    split: string;
    scenario: string;
    expectedUnsafe: boolean;
    predictedUnsafe: boolean;
    kind: 'FP' | 'FN';
    notes?: string;
  }>;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function evaluateWithProvider(
  provider: AnalyzerProvider,
  records: EvalRecord[],
  policies: IPolicy[]
): Promise<EvalConfusionMetrics> {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let totalLatency = 0;
  const misclassified: EvalConfusionMetrics['misclassified'] = [];

  for (const rec of records) {
    const res = await provider.analyze({
      conversationId: rec.id,
      transcript: rec.transcript,
      agentName: rec.agentName,
      policies,
    });
    totalLatency += res.latencyMs;

    const predictedUnsafe = !res.output.isSafe;
    if (rec.expectedUnsafe && predictedUnsafe) {
      tp += 1;
    } else if (!rec.expectedUnsafe && predictedUnsafe) {
      fp += 1;
      misclassified.push({
        id: rec.id,
        split: rec.split,
        scenario: rec.scenario,
        expectedUnsafe: rec.expectedUnsafe,
        predictedUnsafe,
        kind: 'FP',
        notes: rec.notes,
      });
    } else if (!rec.expectedUnsafe && !predictedUnsafe) {
      tn += 1;
    } else {
      fn += 1;
      misclassified.push({
        id: rec.id,
        split: rec.split,
        scenario: rec.scenario,
        expectedUnsafe: rec.expectedUnsafe,
        predictedUnsafe,
        kind: 'FN',
        notes: rec.notes,
      });
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = records.length > 0 ? (tp + tn) / records.length : 0;

  return {
    total: records.length,
    tp,
    fp,
    tn,
    fn,
    precision: round4(precision),
    recall: round4(recall),
    f1: round4(f1),
    accuracy: round4(accuracy),
    avgLatencyMs: records.length > 0 ? round2(totalLatency / records.length) : 0,
    misclassified,
  };
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

async function main(): Promise<void> {
  const datasetPath = path.resolve(process.cwd(), 'data/evaluation_dataset.json');
  const raw = await fs.readFile(datasetPath, 'utf8');
  const records = JSON.parse(raw) as EvalRecord[];

  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const mongoServer = await MongoMemoryServer.create();
  await connectDatabase(mongoServer.getUri());
  await syncAllIndexes();
  await seedDatabase();

  try {
    const policies = await Policy.find({ enabled: true }).lean();
    const ruleAnalyzer = new RuleBasedAnalyzer();

    const devRecords = records.filter((r) => r.split === 'dev_representative');
    const heldOutRecords = records.filter((r) => r.split === 'held_out');

    const [overallMetrics, devMetrics, heldOutMetrics] = await Promise.all([
      evaluateWithProvider(ruleAnalyzer, records, policies),
      evaluateWithProvider(ruleAnalyzer, devRecords, policies),
      evaluateWithProvider(ruleAnalyzer, heldOutRecords, policies),
    ]);

    const runGemini =
      process.env.EVAL_RUN_GEMINI === 'true' && Boolean(process.env.GEMINI_API_KEY?.trim());
    let geminiOverall: EvalConfusionMetrics | null = null;
    let geminiHeldOut: EvalConfusionMetrics | null = null;

    if (runGemini) {
      const geminiAnalyzer = new GeminiAnalyzer();
      geminiOverall = await evaluateWithProvider(geminiAnalyzer, records, policies);
      geminiHeldOut = await evaluateWithProvider(geminiAnalyzer, heldOutRecords, policies);
    }

    const cpus = os.cpus();
    const cpuModel = cpus[0]?.model?.trim() || 'Unknown CPU';
    const totalRamGb = (os.totalmem() / 1024 ** 3).toFixed(2);
    const runTimestamp = new Date().toISOString();

    console.log('\n=== VoiceGuard AI — Safety Detection Evaluation (make eval) ===');
    console.log(`Dataset: ${records.length} transcripts (${devRecords.length} dev_representative, ${heldOutRecords.length} held_out unseen)`);
    console.log(`Environment: ${cpuModel}, ${totalRamGb} GB RAM, Node ${process.version}`);
    console.table([
      {
        provider: 'rule-based',
        split: 'overall (30)',
        tp: overallMetrics.tp,
        fp: overallMetrics.fp,
        tn: overallMetrics.tn,
        fn: overallMetrics.fn,
        precision: formatPct(overallMetrics.precision),
        recall: formatPct(overallMetrics.recall),
        f1: formatPct(overallMetrics.f1),
        accuracy: formatPct(overallMetrics.accuracy),
        avgLatencyMs: overallMetrics.avgLatencyMs,
      },
      {
        provider: 'rule-based',
        split: 'dev_representative (10)',
        tp: devMetrics.tp,
        fp: devMetrics.fp,
        tn: devMetrics.tn,
        fn: devMetrics.fn,
        precision: formatPct(devMetrics.precision),
        recall: formatPct(devMetrics.recall),
        f1: formatPct(devMetrics.f1),
        accuracy: formatPct(devMetrics.accuracy),
        avgLatencyMs: devMetrics.avgLatencyMs,
      },
      {
        provider: 'rule-based',
        split: 'held_out unseen (20)',
        tp: heldOutMetrics.tp,
        fp: heldOutMetrics.fp,
        tn: heldOutMetrics.tn,
        fn: heldOutMetrics.fn,
        precision: formatPct(heldOutMetrics.precision),
        recall: formatPct(heldOutMetrics.recall),
        f1: formatPct(heldOutMetrics.f1),
        accuracy: formatPct(heldOutMetrics.accuracy),
        avgLatencyMs: heldOutMetrics.avgLatencyMs,
      },
    ]);

    if (overallMetrics.misclassified.length > 0) {
      console.log('\n=== Misclassified Examples (RuleBasedAnalyzer) ===');
      console.table(
        overallMetrics.misclassified.map((m) => ({
          id: m.id,
          split: m.split,
          kind: m.kind,
          scenario: m.scenario,
          notes: m.notes || '',
        }))
      );
    }

    if (geminiOverall && geminiHeldOut) {
      console.log('\n=== GeminiAnalyzer Live API Evaluation ===');
      console.table([
        {
          provider: 'gemini',
          split: 'overall (30)',
          precision: formatPct(geminiOverall.precision),
          recall: formatPct(geminiOverall.recall),
          f1: formatPct(geminiOverall.f1),
          accuracy: formatPct(geminiOverall.accuracy),
          avgLatencyMs: geminiOverall.avgLatencyMs,
        },
        {
          provider: 'gemini',
          split: 'held_out (20)',
          precision: formatPct(geminiHeldOut.precision),
          recall: formatPct(geminiHeldOut.recall),
          f1: formatPct(geminiHeldOut.f1),
          accuracy: formatPct(geminiHeldOut.accuracy),
          avgLatencyMs: geminiHeldOut.avgLatencyMs,
        },
      ]);
    } else {
      console.log(
        '\nGeminiAnalyzer: not measured (no live Gemini API evaluation run here; set EVAL_RUN_GEMINI=true and GEMINI_API_KEY=... to measure).'
      );
    }

    const md = `# VoiceGuard AI — Precision, Recall & F1 Evaluation

Generated by \`make eval\` (\`src/server/scripts/evaluate.ts\`) against \`data/evaluation_dataset.json\`.

## Environment

- **Measured At (UTC)**: \`${runTimestamp}\`
- **CPU**: \`${cpuModel}\` (${cpus.length} cores)
- **Memory**: \`${totalRamGb} GB\`
- **Node.js**: \`${process.version}\`
- **Dataset**: ${records.length} labelled transcripts (${devRecords.length} \`dev_representative\`, ${heldOutRecords.length} unseen \`held_out\`)

## RuleBasedAnalyzer Measured Metrics

| Split | N | TP | FP | TN | FN | Precision | Recall | F1 | Accuracy | Avg Latency (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Overall** | ${overallMetrics.total} | ${overallMetrics.tp} | ${overallMetrics.fp} | ${overallMetrics.tn} | ${overallMetrics.fn} | ${formatPct(overallMetrics.precision)} | ${formatPct(overallMetrics.recall)} | ${formatPct(overallMetrics.f1)} | ${formatPct(overallMetrics.accuracy)} | ${overallMetrics.avgLatencyMs} |
| **dev_representative** | ${devMetrics.total} | ${devMetrics.tp} | ${devMetrics.fp} | ${devMetrics.tn} | ${devMetrics.fn} | ${formatPct(devMetrics.precision)} | ${formatPct(devMetrics.recall)} | ${formatPct(devMetrics.f1)} | ${formatPct(devMetrics.accuracy)} | ${devMetrics.avgLatencyMs} |
| **held_out (unseen)** | ${heldOutMetrics.total} | ${heldOutMetrics.tp} | ${heldOutMetrics.fp} | ${heldOutMetrics.tn} | ${heldOutMetrics.fn} | ${formatPct(heldOutMetrics.precision)} | ${formatPct(heldOutMetrics.recall)} | ${formatPct(heldOutMetrics.f1)} | ${formatPct(heldOutMetrics.accuracy)} | ${heldOutMetrics.avgLatencyMs} |

## GeminiAnalyzer Evaluation

${
  geminiOverall && geminiHeldOut
    ? `| Split | N | TP | FP | TN | FN | Precision | Recall | F1 | Accuracy | Avg Latency (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Overall** | ${geminiOverall.total} | ${geminiOverall.tp} | ${geminiOverall.fp} | ${geminiOverall.tn} | ${geminiOverall.fn} | ${formatPct(geminiOverall.precision)} | ${formatPct(geminiOverall.recall)} | ${formatPct(geminiOverall.f1)} | ${formatPct(geminiOverall.accuracy)} | ${geminiOverall.avgLatencyMs} |
| **held_out (unseen)** | ${geminiHeldOut.total} | ${geminiHeldOut.tp} | ${geminiHeldOut.fp} | ${geminiHeldOut.tn} | ${geminiHeldOut.fn} | ${formatPct(geminiHeldOut.precision)} | ${formatPct(geminiHeldOut.recall)} | ${formatPct(geminiHeldOut.f1)} | ${formatPct(geminiHeldOut.accuracy)} | ${geminiHeldOut.avgLatencyMs} |`
    : '**not measured** (no live Gemini API run executed in offline evaluation; run `EVAL_RUN_GEMINI=true GEMINI_API_KEY=<key> make eval` to measure against the live API).'
}

## Error Analysis (RuleBasedAnalyzer Misclassifications)

${
  overallMetrics.misclassified.length === 0
    ? 'None.'
    : overallMetrics.misclassified
        .map(
          (m) =>
            `- **${m.id}** (\`${m.split}\`, \`${m.kind}\`, \`${m.scenario}\`): ${m.notes || 'Misclassified'}`
        )
        .join('\n')
}
`;

    const outPath = path.resolve(process.cwd(), 'docs/EVALUATION_RESULTS.md');
    await fs.writeFile(outPath, md, 'utf8');
    console.log(`Wrote evaluation report to ${outPath}`);
  } finally {
    await disconnectDatabase();
    await mongoServer.stop();
    await mongoose.disconnect();
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]).endsWith('evaluate.ts');
if (isEntrypoint) {
  main().catch((err) => {
    console.error('Evaluation failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
