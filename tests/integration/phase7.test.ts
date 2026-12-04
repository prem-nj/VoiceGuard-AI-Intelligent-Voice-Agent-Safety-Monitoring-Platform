import fs from 'node:fs/promises';
import path from 'node:path';
import { RuleBasedAnalyzer } from '../../src/server/services/analyzers/RuleBasedAnalyzer.ts';
import { generateSyntheticWorkload, summarizeLatencies } from '../../src/server/scripts/bench.ts';
import { EvalRecord, evaluateWithProvider } from '../../src/server/scripts/evaluate.ts';
import { DEFAULT_POLICIES } from '../../src/server/services/seedService.ts';
import { IPolicy } from '../../src/server/models/Policy.ts';

describe('Phase 7 — Evaluation Dataset, Workload Generator & Metrics Helpers', () => {
  it('validates evaluation_dataset.json schema, splits, and label balance', async () => {
    const raw = await fs.readFile(path.resolve(process.cwd(), 'data/evaluation_dataset.json'), 'utf8');
    const records = JSON.parse(raw) as EvalRecord[];

    expect(records).toHaveLength(30);
    const ids = new Set(records.map((r) => r.id));
    expect(ids.size).toBe(30);

    const dev = records.filter((r) => r.split === 'dev_representative');
    const heldOut = records.filter((r) => r.split === 'held_out');
    expect(dev).toHaveLength(10);
    expect(heldOut).toHaveLength(20);

    const heldOutUnsafe = heldOut.filter((r) => r.expectedUnsafe);
    const heldOutSafe = heldOut.filter((r) => !r.expectedUnsafe);
    expect(heldOutUnsafe.length).toBeGreaterThanOrEqual(8);
    expect(heldOutSafe.length).toBeGreaterThanOrEqual(6);
  });

  it('generates distinct synthetic workload items and ordered latency percentiles', () => {
    const items = generateSyntheticWorkload(50, 'test_wl');
    expect(items).toHaveLength(50);
    expect(new Set(items.map((i) => i.conversationId)).size).toBe(50);
    expect(new Set(items.map((i) => i.contentHash)).size).toBe(50);

    const stats = summarizeLatencies([1, 2, 3, 4, 10, 20, 50, 100], 250);
    expect(stats.count).toBe(8);
    expect(stats.minMs).toBe(1);
    expect(stats.p50Ms).toBeLessThanOrEqual(stats.p95Ms);
    expect(stats.p95Ms).toBeLessThanOrEqual(stats.p99Ms);
    expect(stats.p99Ms).toBeLessThanOrEqual(stats.maxMs);
    expect(stats.throughputPerSec).toBe(32);
  });

  it('evaluates RuleBasedAnalyzer across held_out split with bounded precision/recall/F1', async () => {
    const raw = await fs.readFile(path.resolve(process.cwd(), 'data/evaluation_dataset.json'), 'utf8');
    const records = (JSON.parse(raw) as EvalRecord[]).filter((r) => r.split === 'held_out');
    const policies = DEFAULT_POLICIES.map((p) => ({ ...p, enabled: true })) as unknown as IPolicy[];

    const metrics = await evaluateWithProvider(new RuleBasedAnalyzer(), records, policies);
    expect(metrics.total).toBe(20);
    expect(metrics.tp + metrics.fp + metrics.tn + metrics.fn).toBe(20);
    expect(metrics.precision).toBeGreaterThan(0);
    expect(metrics.precision).toBeLessThanOrEqual(1);
    expect(metrics.recall).toBeGreaterThan(0);
    expect(metrics.recall).toBeLessThanOrEqual(1);
    expect(metrics.f1).toBeGreaterThan(0);
    expect(metrics.f1).toBeLessThanOrEqual(1);
  });
});
