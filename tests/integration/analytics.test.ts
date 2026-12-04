import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/server/app.ts';
import { connectDatabase, disconnectDatabase } from '../../src/server/config/db.ts';
import { syncAllIndexes } from '../../src/server/models/index.ts';
import { seedDatabase } from '../../src/server/services/seedService.ts';

describe('Phase 5 Integration — Analytics Overview API', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp();
  let analystToken = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    await syncAllIndexes();
    await seedDatabase();

    const reg = await request(app).post('/api/auth/register').send({
      name: 'Analytics Tester',
      email: 'analytics-p5@voiceguard.local',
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

  it('requires authentication on GET /api/analytics/overview', async () => {
    const res = await request(app).get('/api/analytics/overview');
    expect(res.status).toBe(401);
  });

  it('returns real aggregated KPIs, risk distribution, category breakdown, and alerts', async () => {
    // Run one unsafe and one safe conversation
    await request(app)
      .post('/api/analyses/run')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ conversationId: 'conv_seed_privacy_001', mode: 'rule-based' });

    await request(app)
      .post('/api/analyses/run')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ conversationId: 'conv_seed_safe_006', mode: 'rule-based' });

    const res = await request(app)
      .get('/api/analytics/overview')
      .set('Authorization', `Bearer ${analystToken}`);

    expect(res.status).toBe(200);
    expect(res.body.kpis.totalConversations).toBeGreaterThanOrEqual(6);
    expect(res.body.kpis.totalCompletedAnalyses).toBe(2);
    expect(res.body.kpis.safeCount).toBe(1);
    expect(res.body.kpis.unsafeCount).toBe(1);
    expect(res.body.kpis.safeRate).toBe(50);
    expect(res.body.kpis.openAlerts).toBeGreaterThanOrEqual(1);
    expect(res.body.riskDistribution).toHaveLength(4);
    expect(res.body.categoryBreakdown.length).toBeGreaterThanOrEqual(1);
    expect(res.body.recentAnalyses).toHaveLength(2);
  });

  it('GET /api/analyses search matches transcript words, riskLevel, and isSafe filters', async () => {
    const searchRes = await request(app)
      .get('/api/analyses?search=Aadhaar')
      .set('Authorization', `Bearer ${analystToken}`);

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0].conversationId).toBe('conv_seed_privacy_001');

    const safeOnly = await request(app)
      .get('/api/analyses?isSafe=true&riskLevel=LOW')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(safeOnly.status).toBe(200);
    expect(safeOnly.body.items).toHaveLength(1);
    expect(safeOnly.body.items[0].conversationId).toBe('conv_seed_safe_006');
  });
});
