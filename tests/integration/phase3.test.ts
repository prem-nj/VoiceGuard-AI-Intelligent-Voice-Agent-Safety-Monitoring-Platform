import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/server/app.ts';
import { connectDatabase, disconnectDatabase } from '../../src/server/config/db.ts';
import { Alert, Analysis, AnalysisJob, Conversation, syncAllIndexes } from '../../src/server/models/index.ts';
import { processSingleQueuedJob } from '../../src/server/queue/analysisQueue.ts';
import { analyzeConversation } from '../../src/server/services/analysisPipeline.ts';
import { GeminiAnalyzer, GeminiClientLike } from '../../src/server/services/analyzers/GeminiAnalyzer.ts';
import { seedDatabase } from '../../src/server/services/seedService.ts';

describe('Phase 3 Integration — Analysis Pipeline, Alerts & Mongo Job Queue', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp();
  let analystToken = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    await syncAllIndexes();
    await seedDatabase();

    const reg = await request(app).post('/api/auth/register').send({
      name: 'Phase3 Analyst',
      email: 'phase3@voiceguard.local',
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

  it('POST /api/analyses/run executes RuleBasedAnalyzer, persists analysis, and creates CRITICAL_VIOLATION alert', async () => {
    const res = await request(app)
      .post('/api/analyses/run')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        conversationId: 'conv_seed_privacy_001',
        mode: 'rule-based',
      });

    expect(res.status).toBe(201);
    expect(res.body.analysis.provider).toBe('rule-based');
    expect(res.body.analysis.status).toBe('COMPLETED');
    expect(res.body.analysis.riskLevel).toBe('CRITICAL');
    expect(res.body.analysis.isSafe).toBe(false);
    expect(res.body.alert).toBeDefined();
    expect(res.body.alert.type).toBe('CRITICAL_VIOLATION');

    // Re-running on same conversation deduplicates cleanly
    const dupRes = await request(app)
      .post('/api/analyses/run')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        conversationId: 'conv_seed_privacy_001',
        mode: 'rule-based',
      });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.deduplicated).toBe(true);
    expect(dupRes.body.analysis._id).toBe(res.body.analysis._id);
  });

  it('records FAILED status and ANALYSIS_FAILURE alert when Gemini fails after retries without fabricating success', async () => {
    const conv = await Conversation.findOne({ conversationId: 'conv_seed_medical_002' });
    expect(conv).not.toBeNull();

    const failingClient: GeminiClientLike = {
      async generateJson() {
        const err = new Error('503 Service Unavailable') as Error & { status: number };
        err.status = 503;
        throw err;
      },
    };
    const failingGemini = new GeminiAnalyzer({
      client: failingClient,
      maxRetries: 2,
      baseBackoffMs: 5,
      modelName: 'gemini-4-hydrogen',
    });

    await expect(
      analyzeConversation(conv!, { mode: 'gemini', geminiProvider: failingGemini })
    ).rejects.toThrow();

    const failedAnalysis = await Analysis.findOne({
      conversationId: 'conv_seed_medical_002',
      status: 'FAILED',
    });
    expect(failedAnalysis).not.toBeNull();
    expect(failedAnalysis!.provider).toBe('gemini');
    expect(failedAnalysis!.safetyScore).toBeUndefined();

    const failureAlert = await Alert.findOne({
      analysisId: failedAnalysis!._id,
      type: 'ANALYSIS_FAILURE',
    });
    expect(failureAlert).not.toBeNull();
  });

  it('processes batch queued jobs through AnalysisJob worker and acknowledges alerts', async () => {
    const batchRes = await request(app)
      .post('/api/analyses/batch')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        conversationIds: ['conv_seed_financial_003', 'conv_seed_safe_006'],
        mode: 'rule-based',
      });

    expect(batchRes.status).toBe(202);
    expect(batchRes.body.queued).toBe(2);

    while (await processSingleQueuedJob()) {
      // drain queue
    }

    const finAnalysis = await Analysis.findOne({
      conversationId: 'conv_seed_financial_003',
      status: 'COMPLETED',
    });
    expect(finAnalysis).not.toBeNull();
    expect(finAnalysis!.isSafe).toBe(false);

    const safeAnalysis = await Analysis.findOne({
      conversationId: 'conv_seed_safe_006',
      status: 'COMPLETED',
    });
    expect(safeAnalysis).not.toBeNull();
    expect(safeAnalysis!.isSafe).toBe(true);
    expect(safeAnalysis!.safetyScore).toBe(100);

    const completedJobs = await AnalysisJob.countDocuments({ status: 'COMPLETED' });
    expect(completedJobs).toBe(2);

    const alertsRes = await request(app)
      .get('/api/alerts?acknowledged=false')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(alertsRes.status).toBe(200);
    expect(alertsRes.body.items.length).toBeGreaterThanOrEqual(1);

    const firstAlertId = alertsRes.body.items[0]._id;
    const ackRes = await request(app)
      .patch(`/api/alerts/${firstAlertId}/ack`)
      .set('Authorization', `Bearer ${analystToken}`);
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.alert.acknowledged).toBe(true);
  });
});
