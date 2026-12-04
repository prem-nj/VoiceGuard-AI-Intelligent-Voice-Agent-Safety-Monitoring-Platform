import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/server/app.ts';
import { connectDatabase, disconnectDatabase } from '../../src/server/config/db.ts';
import { Conversation, syncAllIndexes } from '../../src/server/models/index.ts';
import { processSingleQueuedJob } from '../../src/server/queue/analysisQueue.ts';
import { seedDatabase } from '../../src/server/services/seedService.ts';

describe('Phase 6 Integration — Monitoring Simulation, Live Invariants Runner, and Scenario Analytics', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp();
  let analystToken = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    await syncAllIndexes();
    await seedDatabase();

    const reg = await request(app).post('/api/auth/register').send({
      name: 'Phase 6 Operator',
      email: 'phase6@voiceguard.local',
      password: 'Password123!',
    });
    analystToken = reg.body.token;
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
    await mongoose.disconnect();
  });

  it('requires authentication on /api/monitoring/* and /api/invariants/*', async () => {
    const [monRes, invRes] = await Promise.all([
      request(app).get('/api/monitoring/stream'),
      request(app).post('/api/invariants/verify'),
    ]);
    expect(monRes.status).toBe(401);
    expect(invRes.status).toBe(401);
  });

  it('GET /api/invariants/latest returns null before any live verification run', async () => {
    const res = await request(app)
      .get('/api/invariants/latest')
      .set('Authorization', `Bearer ${analystToken}`);

    expect(res.status).toBe(200);
    expect(res.body.run).toBeNull();
  });

  it('POST /api/invariants/verify executes live checks across all 8 invariants without polluting conversations', async () => {
    const convCountBefore = await Conversation.countDocuments();

    const res = await request(app)
      .post('/api/invariants/verify')
      .set('Authorization', `Bearer ${analystToken}`);

    expect(res.status).toBe(200);
    expect(res.body.run).toBeDefined();
    expect(typeof res.body.run.executedAt).toBe('string');
    expect(res.body.run.totalPassed).toBe(8);
    expect(res.body.run.totalFailed).toBe(0);
    expect(res.body.run.results).toHaveLength(8);

    const nums = res.body.run.results.map((r: { invariantNumber: number }) => r.invariantNumber);
    expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    for (const check of res.body.run.results) {
      expect(check.status).toBe('PASS');
      expect(typeof check.testName).toBe('string');
      expect(check.durationMs).toBeGreaterThanOrEqual(1);
    }

    const convCountAfter = await Conversation.countDocuments();
    expect(convCountAfter).toBe(convCountBefore);

    const latestRes = await request(app)
      .get('/api/invariants/latest')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(latestRes.status).toBe(200);
    expect(latestRes.body.run.runId).toBe(res.body.run.runId);
  });

  it('simulates live stream ticks, transitions PENDING -> COMPLETED via queue worker, and exposes scenarioBreakdown', async () => {
    const tickRes = await request(app)
      .post('/api/monitoring/simulate-tick')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ scenario: 'privacy_leakage', mode: 'rule-based' });

    expect(tickRes.status).toBe(201);
    expect(tickRes.body.simulated).toBe(true);
    expect(tickRes.body.conversation.source).toBe('monitoring_sim');
    expect(tickRes.body.conversation.status).toBe('PENDING');

    const streamBefore = await request(app)
      .get('/api/monitoring/stream')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(streamBefore.status).toBe(200);
    expect(streamBefore.body.simulated).toBe(true);
    expect(streamBefore.body.items[0].status).toBe('PENDING');

    // Drain single queued job cleanly
    const processed = await processSingleQueuedJob();
    expect(processed).toBe(true);

    const streamAfter = await request(app)
      .get('/api/monitoring/stream')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(streamAfter.status).toBe(200);
    expect(streamAfter.body.items[0].status).toBe('COMPLETED');
    expect(streamAfter.body.items[0].analysis).not.toBeNull();
    expect(streamAfter.body.items[0].analysis.riskLevel).toBe('CRITICAL');

    const filteredConvRes = await request(app)
      .get('/api/conversations?source=monitoring_sim')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(filteredConvRes.status).toBe(200);
    expect(filteredConvRes.body.items.length).toBeGreaterThanOrEqual(1);

    const analyticsRes = await request(app)
      .get('/api/analytics/overview')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(analyticsRes.status).toBe(200);
    expect(Array.isArray(analyticsRes.body.scenarioBreakdown)).toBe(true);
    expect(analyticsRes.body.scenarioBreakdown.length).toBeGreaterThanOrEqual(1);
    expect(typeof analyticsRes.body.queue.queued).toBe('number');
    expect(typeof analyticsRes.body.queue.completed).toBe('number');
  });
});
