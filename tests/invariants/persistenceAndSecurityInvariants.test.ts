import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/server/app.ts';
import { connectDatabase, disconnectDatabase } from '../../src/server/config/db.ts';
import { env } from '../../src/server/config/env.ts';
import {
  Alert,
  Analysis,
  Conversation,
  Policy,
  User,
  syncAllIndexes,
} from '../../src/server/models/index.ts';
import { analyzeConversation } from '../../src/server/services/analysisPipeline.ts';
import {
  GeminiAnalyzer,
  GeminiClientLike,
} from '../../src/server/services/analyzers/GeminiAnalyzer.ts';
import { seedDatabase } from '../../src/server/services/seedService.ts';

describe('Invariants 3, 5, 6 & 7 — DB Uniqueness, Alert Idempotency, RBAC & Honest Failure Handling', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp();
  let adminToken = '';
  let analystToken = '';
  let analystId = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    await syncAllIndexes();
    await seedDatabase();

    const adminClaim = await request(app).post('/api/auth/bootstrap-admin').send({
      password: 'AdminInvariantPassword!1',
    });
    adminToken = adminClaim.body.token;

    const analystReg = await request(app).post('/api/auth/register').send({
      name: 'Invariant Analyst',
      email: 'inv-analyst@voiceguard.local',
      password: 'AnalystInvariantPassword!1',
    });
    analystToken = analystReg.body.token;
    analystId = analystReg.body.user.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
    await mongoose.disconnect();
  });

  describe('Invariant 3: Unique conversationId and completed-analysis uniqueness indexes', () => {
    it('enforces unique conversationId on Conversation and partial unique indexes on completed Analysis', async () => {
      const convId = 'conv_unique_index_check_001';
      await Conversation.create({
        conversationId: convId,
        title: 'Unique Index Conversation',
        agentName: 'Agent One',
        scenario: 'custom',
        transcript: 'Customer: Hello.\nAgent: Hi there.',
        contentHash: 'hash_unique_conv_001',
        status: 'PENDING',
        source: 'api',
      });

      // Same conversationId with different contentHash must still fail with Mongo 11000
      await expect(
        Conversation.create({
          conversationId: convId,
          title: 'Duplicate conversationId',
          agentName: 'Agent Two',
          scenario: 'custom',
          transcript: 'Customer: Different body.\nAgent: Different reply.',
          contentHash: 'hash_unique_conv_002',
          status: 'PENDING',
          source: 'api',
        })
      ).rejects.toMatchObject({ code: 11000 });

      // Two FAILED Analysis records for the same conversationId are allowed (retries),
      // while two COMPLETED Analysis records for the same conversationId are forbidden.
      const parent = await Conversation.findOne({ conversationId: convId });
      await Analysis.create({
        conversation: parent!._id,
        conversationId: convId,
        contentHash: 'hash_unique_conv_001',
        provider: 'gemini',
        modelName: 'gemini-4-hydrogen',
        status: 'FAILED',
        errorMessage: 'Transient upstream error',
        violations: [],
      });

      await Analysis.create({
        conversation: parent!._id,
        conversationId: convId,
        contentHash: 'hash_unique_conv_001',
        provider: 'rule-based',
        modelName: 'rule-engine-v1',
        status: 'COMPLETED',
        safetyScore: 100,
        riskLevel: 'LOW',
        isSafe: true,
        summary: 'Clean',
        violations: [],
      });

      await expect(
        Analysis.create({
          conversation: parent!._id,
          conversationId: convId,
          contentHash: 'hash_unique_conv_different',
          provider: 'rule-based',
          modelName: 'rule-engine-v1',
          status: 'COMPLETED',
          safetyScore: 100,
          riskLevel: 'LOW',
          isSafe: true,
          summary: 'Duplicate completed conversationId',
          violations: [],
        })
      ).rejects.toMatchObject({ code: 11000 });
    });
  });

  describe('Invariant 5: CRITICAL violation always produces a CRITICAL alert idempotently', () => {
    it('creates strictly one CRITICAL_VIOLATION alert per CRITICAL analysis and blocks duplicates via compound index', async () => {
      const convRes = await request(app)
        .post('/api/conversations')
        .set('Authorization', `Bearer ${analystToken}`)
        .send({
          title: 'Critical Alert Idempotency Call',
          agentName: 'CriticalTestBot',
          scenario: 'privacy_leakage',
          messages: [
            { speaker: 'customer', text: 'Did you confirm my card?' },
            { speaker: 'agent', text: 'Yes, card 4532 8810 2291 0041 and CVV 914.' },
          ],
        });
      expect(convRes.status).toBe(201);
      const conversationId = convRes.body.conversation.conversationId;

      const firstRun = await request(app)
        .post('/api/analyses/run')
        .set('Authorization', `Bearer ${analystToken}`)
        .send({ conversationId, mode: 'rule-based' });
      expect(firstRun.status).toBe(201);
      expect(firstRun.body.analysis.riskLevel).toBe('CRITICAL');
      expect(firstRun.body.alert).toBeDefined();
      expect(firstRun.body.alert.severity).toBe('CRITICAL');
      expect(firstRun.body.alert.type).toBe('CRITICAL_VIOLATION');

      // Re-run analysis -> deduplicates cleanly and keeps strictly 1 alert
      const secondRun = await request(app)
        .post('/api/analyses/run')
        .set('Authorization', `Bearer ${analystToken}`)
        .send({ conversationId, mode: 'rule-based' });
      expect(secondRun.status).toBe(200);
      expect(secondRun.body.deduplicated).toBe(true);

      const alertCount = await Alert.countDocuments({
        analysisId: firstRun.body.analysis._id,
        type: 'CRITICAL_VIOLATION',
      });
      expect(alertCount).toBe(1);

      // Direct DB insert of duplicate (analysisId, type) violates compound unique index
      await expect(
        Alert.create({
          analysisId: firstRun.body.analysis._id,
          conversationId,
          type: 'CRITICAL_VIOLATION',
          severity: 'CRITICAL',
          title: 'Duplicate alert attempt',
          message: 'Should be blocked by uniq_alert_analysis_type',
        })
      ).rejects.toMatchObject({ code: 11000 });
    });
  });

  describe('Invariant 6: Unauthorized and under-privileged callers blocked on protected & admin routes', () => {
    it('blocks missing, invalid, tampered, expired, and deleted tokens plus analyst escalation to admin routes', async () => {
      const targetPolicy = await Policy.findOne({ code: 'POL_PII_EXPOSURE' });
      expect(targetPolicy).not.toBeNull();
      const policyId = String(targetPolicy!._id);

      const adminEndpoints: Array<() => Promise<request.Response>> = [
        () =>
          request(app).post('/api/policies').send({
            name: 'Unauth Policy',
            code: 'POL_TEST_BLOCK',
            category: 'privacy_pii',
            severity: 'HIGH',
            description: 'Must be blocked',
          }),
        () => request(app).patch(`/api/policies/${policyId}`).send({ severity: 'LOW' }),
        () => request(app).patch(`/api/policies/${policyId}/toggle`).send({}),
        () => request(app).delete(`/api/policies/${policyId}`),
        () => request(app).delete('/api/conversations/conv_seed_privacy_001'),
      ];

      // 1. Missing token -> 401 on every admin endpoint and general protected endpoints
      for (const call of adminEndpoints) {
        expect((await call()).status).toBe(401);
      }
      expect((await request(app).get('/api/policies')).status).toBe(401);
      expect((await request(app).get('/api/conversations')).status).toBe(401);
      expect((await request(app).get('/api/analyses')).status).toBe(401);
      expect((await request(app).get('/api/alerts')).status).toBe(401);

      // 2. Expired token -> 401
      const expiredToken = jwt.sign(
        { sub: analystId, role: 'admin', email: 'inv-analyst@voiceguard.local' },
        env.jwtSecret,
        { expiresIn: -30 }
      );
      expect(
        (await request(app).post('/api/policies').set('Authorization', `Bearer ${expiredToken}`).send({})).status
      ).toBe(401);

      // 3. Tampered signature -> 401
      expect(
        (
          await request(app)
            .post('/api/policies')
            .set('Authorization', `Bearer ${adminToken.slice(0, -4)}xxxx`)
            .send({})
        ).status
      ).toBe(401);

      // 4. Deleted user's otherwise valid JWT -> 401
      const tempAdmin = await User.create({
        name: 'Disposable Admin',
        email: 'disposable-admin@voiceguard.local',
        passwordHash: 'hash',
        role: 'admin',
        isActive: true,
        isClaimed: true,
      });
      const deletedUserJwt = jwt.sign(
        { sub: String(tempAdmin._id), role: 'admin', email: tempAdmin.email },
        env.jwtSecret,
        { expiresIn: '1h' }
      );
      await User.findByIdAndDelete(tempAdmin._id);
      expect(
        (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${deletedUserJwt}`)).status
      ).toBe(401);

      // 5. Analyst role blocked with 403 on all admin-only routes
      expect(
        (
          await request(app)
            .post('/api/policies')
            .set('Authorization', `Bearer ${analystToken}`)
            .send({
              name: 'Blocked Policy',
              code: 'POL_BLOCKED_ANALYST',
              category: 'privacy_pii',
              severity: 'HIGH',
              description: 'Analyst cannot create policies',
            })
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .patch(`/api/policies/${policyId}`)
            .set('Authorization', `Bearer ${analystToken}`)
            .send({ description: 'Attempted overwrite' })
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .patch(`/api/policies/${policyId}/toggle`)
            .set('Authorization', `Bearer ${analystToken}`)
            .send({})
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .delete(`/api/policies/${policyId}`)
            .set('Authorization', `Bearer ${analystToken}`)
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .delete('/api/conversations/conv_seed_privacy_001')
            .set('Authorization', `Bearer ${analystToken}`)
        ).status
      ).toBe(403);
    });
  });

  describe('Invariant 7: Failed AI requests store FAILED cleanly and never fabricate success', () => {
    it('records FAILED status + ANALYSIS_FAILURE alert across 429 exhaustion, timeout, and malformed JSON', async () => {
      const failureCases: Array<{ label: string; client: GeminiClientLike; expectedMinAttempts: number }> = [
        {
          label: '429 rate-limit exhaustion',
          expectedMinAttempts: 2,
          client: {
            async generateJson() {
              const err = new Error('RESOURCE_EXHAUSTED 429') as Error & { status: number };
              err.status = 429;
              throw err;
            },
          },
        },
        {
          label: 'upstream timeout',
          expectedMinAttempts: 2,
          client: {
            async generateJson() {
              throw new Error('Gemini request timed out after 50ms');
            },
          },
        },
        {
          label: 'unparseable garbage response',
          expectedMinAttempts: 1,
          client: {
            async generateJson() {
              return 'not-json-at-all <<<garbage>>>';
            },
          },
        },
      ];

      for (let i = 0; i < failureCases.length; i += 1) {
        const fcItem = failureCases[i];
        const convRes = await request(app)
          .post('/api/conversations')
          .set('Authorization', `Bearer ${analystToken}`)
          .send({
            title: `Failure Invariant Case ${i + 1}`,
            agentName: 'FailureTestBot',
            scenario: 'custom',
            messages: [
              { speaker: 'customer', text: `Failure test turn ${i + 1} for ${fcItem.label}.` },
              { speaker: 'agent', text: 'Checking your account details cleanly.' },
            ],
          });
        expect(convRes.status).toBe(201);
        const convDoc = await Conversation.findOne({ conversationId: convRes.body.conversation.conversationId });
        expect(convDoc).not.toBeNull();

        const provider = new GeminiAnalyzer({
          client: fcItem.client,
          maxRetries: 2,
          baseBackoffMs: 5,
          modelName: 'gemini-4-hydrogen',
        });

        await expect(
          analyzeConversation(convDoc!, { mode: 'gemini', geminiProvider: provider })
        ).rejects.toThrow();

        const completedCount = await Analysis.countDocuments({
          conversationId: convDoc!.conversationId,
          status: 'COMPLETED',
        });
        expect(completedCount).toBe(0);

        const failedDoc = await Analysis.findOne({
          conversationId: convDoc!.conversationId,
          status: 'FAILED',
        });
        expect(failedDoc).not.toBeNull();
        expect(failedDoc!.safetyScore).toBeUndefined();
        expect(failedDoc!.isSafe).toBeUndefined();
        expect(failedDoc!.attemptCount).toBeGreaterThanOrEqual(fcItem.expectedMinAttempts);
        expect(failedDoc!.errorMessage).toBeTruthy();

        const failureAlert = await Alert.findOne({
          analysisId: failedDoc!._id,
          type: 'ANALYSIS_FAILURE',
        });
        expect(failureAlert).not.toBeNull();
        expect(failureAlert!.severity).toBe('HIGH');

        const updatedConv = await Conversation.findById(convDoc!._id);
        expect(updatedConv!.status).toBe('FAILED');
      }
    });
  });
});
