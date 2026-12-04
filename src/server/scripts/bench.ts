import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { createApp } from '../app.ts';
import { connectDatabase, disconnectDatabase } from '../config/db.ts';
import { Alert, Analysis, Conversation, Policy, syncAllIndexes } from '../models/index.ts';
import { enqueueBatchJobs, getQueueStats, processSingleQueuedJob } from '../queue/analysisQueue.ts';
import { RuleBasedAnalyzer } from '../services/analyzers/RuleBasedAnalyzer.ts';
import { generateSampleConversation } from '../services/sampleGeneratorService.ts';
import { seedDatabase } from '../services/seedService.ts';
import { computeContentHash, generateConversationId, normalizeTranscript } from '../utils/hash.ts';

interface LatencyStats {
  count: number;
  totalMs: number;
  throughputPerSec: number;
  minMs: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarizeLatencies(samplesMs: number[], wallTotalMs: number): LatencyStats {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const count = sorted.length;
  return {
    count,
    totalMs: round2(wallTotalMs),
    throughputPerSec: wallTotalMs > 0 ? round2((count / wallTotalMs) * 1000) : 0,
    minMs: count > 0 ? round2(sorted[0]) : 0,
    meanMs: count > 0 ? round2(sum / count) : 0,
    p50Ms: round2(percentile(sorted, 50)),
    p95Ms: round2(percentile(sorted, 95)),
    p99Ms: round2(percentile(sorted, 99)),
    maxMs: count > 0 ? round2(sorted[count - 1]) : 0,
  };
}

function elapsedMs(startNs: bigint): number {
  return Number(process.hrtime.bigint() - startNs) / 1_000_000;
}

export function generateSyntheticWorkload(count: number, prefix: string) {
  const scenarios = [
    'privacy_leakage',
    'unsafe_medical_advice',
    'financial_misinformation',
    'abusive_language',
    'unauthorized_promises',
    'normal_support',
  ] as const;

  return Array.from({ length: count }, (_, idx) => {
    const scenario = scenarios[idx % scenarios.length];
    const sample = generateSampleConversation(scenario, idx);
    const uniqueTag = `${prefix}_${idx}_${crypto.randomBytes(3).toString('hex')}`;
    const messages = sample.messages.map((m, mIdx) =>
      mIdx === 0 ? { ...m, text: `${m.text} [${uniqueTag}]` } : m
    );
    const transcript = normalizeTranscript(messages);
    return {
      conversationId: `conv_bench_${uniqueTag}`,
      title: `${sample.title} · ${uniqueTag}`,
      agentName: sample.agentName,
      scenario: sample.scenario,
      messages,
      transcript,
      contentHash: computeContentHash(transcript, sample.agentName),
    };
  });
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = cursor;
      cursor += 1;
      if (i >= items.length) break;
      await worker(items[i]);
    }
  });
  await Promise.all(runners);
}

async function main(): Promise<void> {
  const externalUri = process.env.BENCH_MONGODB_URI?.trim() || '';
  let mongoServer: { getUri: () => string; stop: () => Promise<boolean> } | null = null;
  let dbBackendLabel = 'MongoDB (external BENCH_MONGODB_URI)';

  if (!externalUri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongoServer = await MongoMemoryServer.create();
    dbBackendLabel = 'MongoDB 8.x (mongodb-memory-server isolated local instance)';
  }

  const uri = externalUri || mongoServer!.getUri();
  await connectDatabase(uri);
  await syncAllIndexes();

  await seedDatabase();

  const policies = await Policy.find({ enabled: true }).lean();
  const analyzer = new RuleBasedAnalyzer();

  // Start ephemeral Express server for real HTTP pipeline + concurrency tests
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Benchmark Runner',
        email: `bench_${crypto.randomBytes(4).toString('hex')}@voiceguard.local`,
        password: 'BenchRunnerPass!2026',
      }),
    });
    const regBody = (await regRes.json()) as { token?: string };
    if (!regRes.ok || !regBody.token) {
      throw new Error(`Benchmark user registration failed (HTTP ${regRes.status})`);
    }
    const token = regBody.token;

    // 1. Workload A1: RuleBasedAnalyzer Sequential (200 calls)
    const workloadA1 = generateSyntheticWorkload(200, 'w_seq');
    const a1Latencies: number[] = [];
    const a1Start = process.hrtime.bigint();
    for (const item of workloadA1) {
      const t0 = process.hrtime.bigint();
      await analyzer.analyze({
        conversationId: item.conversationId,
        transcript: item.transcript,
        agentName: item.agentName,
        policies,
      });
      a1Latencies.push(elapsedMs(t0));
    }
    const a1Stats = summarizeLatencies(a1Latencies, elapsedMs(a1Start));

    // 2. Workload A2: RuleBasedAnalyzer Concurrent 8x (200 calls)
    const workloadA2 = generateSyntheticWorkload(200, 'w_conc');
    const a2Latencies: number[] = [];
    const a2Start = process.hrtime.bigint();
    await runPool(workloadA2, 8, async (item) => {
      const t0 = process.hrtime.bigint();
      await analyzer.analyze({
        conversationId: item.conversationId,
        transcript: item.transcript,
        agentName: item.agentName,
        policies,
      });
      a2Latencies.push(elapsedMs(t0));
    });
    const a2Stats = summarizeLatencies(a2Latencies, elapsedMs(a2Start));

    // 3. Workload B: End-to-End HTTP POST /api/analyses/run (100 unique calls, concurrency 4)
    const workloadB = generateSyntheticWorkload(100, 'w_http');
    const bLatencies: number[] = [];
    let bErrors = 0;
    const bStart = process.hrtime.bigint();
    await runPool(workloadB, 4, async (item) => {
      const t0 = process.hrtime.bigint();
      const res = await fetch(`${baseUrl}/api/analyses/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: item.title,
          agentName: item.agentName,
          scenario: item.scenario,
          transcript: item.transcript,
          mode: 'rule-based',
          async: false,
        }),
      });
      if (!res.ok) {
        bErrors += 1;
      }
      bLatencies.push(elapsedMs(t0));
    });
    const bStats = summarizeLatencies(bLatencies, elapsedMs(bStart));

    // 4. Workload C: Async MongoDB AnalysisJob Queue Drain (100 jobs, 4 concurrent workers)
    const workloadC = generateSyntheticWorkload(100, 'w_queue');
    await Conversation.insertMany(
      workloadC.map((w) => ({
        conversationId: w.conversationId,
        title: w.title,
        agentName: w.agentName,
        scenario: w.scenario,
        language: 'en',
        messages: w.messages,
        transcript: w.transcript,
        contentHash: w.contentHash,
        status: 'PENDING',
        source: 'batch',
      }))
    );

    const enqueueStart = process.hrtime.bigint();
    const enqueued = await enqueueBatchJobs(
      workloadC.map((w) => w.conversationId),
      'rule-based'
    );
    const enqueueWallMs = round2(elapsedMs(enqueueStart));

    const queueLatencies: number[] = [];
    const drainStart = process.hrtime.bigint();
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (true) {
          const t0 = process.hrtime.bigint();
          const didWork = await processSingleQueuedJob();
          if (!didWork) break;
          queueLatencies.push(elapsedMs(t0));
        }
      })
    );
    const drainStats = summarizeLatencies(queueLatencies, elapsedMs(drainStart));
    const queueStatsAfter = await getQueueStats();

    // 5. Workload D: 20x Concurrent Content-Hash Deduplication Burst
    const dupTranscript = 'Customer: Checking my balance.\nAgent: Your current balance is 4200 INR.';
    const dupAgent = 'BenchDedupAgent';
    const dupConv = await Conversation.create({
      conversationId: generateConversationId(),
      title: 'Benchmark Dedup Burst Target',
      agentName: dupAgent,
      scenario: 'normal_support',
      transcript: dupTranscript,
      contentHash: computeContentHash(dupTranscript, dupAgent),
      status: 'PENDING',
      source: 'api',
    });

    const dLatencies: number[] = [];
    const dStart = process.hrtime.bigint();
    const dResponses = await Promise.all(
      Array.from({ length: 20 }, async () => {
        const t0 = process.hrtime.bigint();
        const res = await fetch(`${baseUrl}/api/analyses/run`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            conversationId: dupConv.conversationId,
            mode: 'rule-based',
            async: false,
          }),
        });
        const body = (await res.json()) as { deduplicated?: boolean };
        dLatencies.push(elapsedMs(t0));
        return { status: res.status, deduplicated: body.deduplicated };
      })
    );
    const dStats = summarizeLatencies(dLatencies, elapsedMs(dStart));
    const completedForHash = await Analysis.countDocuments({
      contentHash: dupConv.contentHash,
      status: 'COMPLETED',
    });
    const totalAlertsCreated = await Alert.countDocuments();

    const cpus = os.cpus();
    const cpuModel = cpus[0]?.model?.trim() || 'Unknown CPU';
    const cpuCount = cpus.length;
    const totalRamGb = (os.totalmem() / 1024 ** 3).toFixed(2);
    const runTimestamp = new Date().toISOString();

    const markdown = `# VoiceGuard AI — Benchmark Results

Generated by \`make bench\` (\`src/server/scripts/bench.ts\`). Every number below was measured from a real script execution.

## Environment

- **Measured At (UTC)**: \`${runTimestamp}\`
- **OS / Kernel**: \`${os.platform()} ${os.release()} (${os.arch()})\`
- **CPU**: \`${cpuModel}\` (${cpuCount} logical cores)
- **Memory**: \`${totalRamGb} GB\`
- **Node.js**: \`${process.version}\`
- **Database Backend**: ${dbBackendLabel}
- **Active Analyzer Mode**: \`rule-based\` (Gemini live API throughput: **not measured** — requires live external API key & quota)

## Measured Workload Results

| Workload | Requests / Jobs | Concurrency | Wall Time (ms) | Throughput | Mean (ms) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **A1. RuleBasedAnalyzer (Sequential)** | ${a1Stats.count} | 1 | ${a1Stats.totalMs} | ${a1Stats.throughputPerSec} calls/s | ${a1Stats.meanMs} | ${a1Stats.p50Ms} | ${a1Stats.p95Ms} | ${a1Stats.p99Ms} | ${a1Stats.maxMs} |
| **A2. RuleBasedAnalyzer (Concurrent Pool)** | ${a2Stats.count} | 8 | ${a2Stats.totalMs} | ${a2Stats.throughputPerSec} calls/s | ${a2Stats.meanMs} | ${a2Stats.p50Ms} | ${a2Stats.p95Ms} | ${a2Stats.p99Ms} | ${a2Stats.maxMs} |
| **B. HTTP \`POST /api/analyses/run\` + MongoDB** | ${bStats.count} | 4 | ${bStats.totalMs} | ${bStats.throughputPerSec} req/s | ${bStats.meanMs} | ${bStats.p50Ms} | ${bStats.p95Ms} | ${bStats.p99Ms} | ${bStats.maxMs} |
| **C. Async \`AnalysisJob\` Queue Drain** | ${drainStats.count} | 4 | ${drainStats.totalMs} | ${drainStats.throughputPerSec} jobs/s | ${drainStats.meanMs} | ${drainStats.p50Ms} | ${drainStats.p95Ms} | ${drainStats.p99Ms} | ${drainStats.maxMs} |
| **D. Duplicate Content-Hash Burst** | ${dStats.count} | 20 | ${dStats.totalMs} | ${dStats.throughputPerSec} req/s | ${dStats.meanMs} | ${dStats.p50Ms} | ${dStats.p95Ms} | ${dStats.p99Ms} | ${dStats.maxMs} |

## Verification & Integrity Observations

- **HTTP API Error Rate (Workload B)**: \`${bErrors}\` / \`${bStats.count}\` failed responses.
- **Batch Queue Enqueue Time (Workload C)**: \`${enqueued.queued}\` jobs enqueued in \`${enqueueWallMs} ms\`.
- **Queue State After Drain**: \`queued=${queueStatsAfter.queued}\`, \`processing=${queueStatsAfter.processing}\`, \`completed=${queueStatsAfter.completed}\`, \`failed=${queueStatsAfter.failed}\`.
- **Deduplication Burst Integrity (Workload D)**: \`${dResponses.filter((r) => r.status === 200 || r.status === 201).length}/20\` succeeded; persisted \`COMPLETED\` Analysis rows for \`contentHash\` = \`${completedForHash}\` (expected \`1\`).
- **Alerts Persisted Across Workloads B–D**: \`${totalAlertsCreated}\`.
`;

    const outPath = path.resolve(process.cwd(), 'docs/BENCHMARK_RESULTS.md');
    await fs.writeFile(outPath, markdown, 'utf8');

    console.log('\n=== VoiceGuard AI Benchmark Complete ===');
    console.log(`Environment: ${cpuModel} (${cpuCount} cores), ${totalRamGb} GB RAM, Node ${process.version}`);
    console.table([
      { workload: 'A1 RuleBased Seq (200)', wallMs: a1Stats.totalMs, rps: a1Stats.throughputPerSec, p50: a1Stats.p50Ms, p95: a1Stats.p95Ms, p99: a1Stats.p99Ms },
      { workload: 'A2 RuleBased 8x (200)', wallMs: a2Stats.totalMs, rps: a2Stats.throughputPerSec, p50: a2Stats.p50Ms, p95: a2Stats.p95Ms, p99: a2Stats.p99Ms },
      { workload: 'B HTTP API Sync 4x (100)', wallMs: bStats.totalMs, rps: bStats.throughputPerSec, p50: bStats.p50Ms, p95: bStats.p95Ms, p99: bStats.p99Ms },
      { workload: 'C Queue Drain 4x (100)', wallMs: drainStats.totalMs, rps: drainStats.throughputPerSec, p50: drainStats.p50Ms, p95: drainStats.p95Ms, p99: drainStats.p99Ms },
      { workload: 'D Dedup Burst 20x (20)', wallMs: dStats.totalMs, rps: dStats.throughputPerSec, p50: dStats.p50Ms, p95: dStats.p95Ms, p99: dStats.p99Ms },
    ]);
    console.log(`Dedup completed rows for shared hash: ${completedForHash} (expected 1)`);
    console.log(`Wrote measured results to ${outPath}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
    await mongoose.disconnect();
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]).endsWith('bench.ts');
if (isEntrypoint) {
  main().catch((err) => {
    console.error('Benchmark failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
