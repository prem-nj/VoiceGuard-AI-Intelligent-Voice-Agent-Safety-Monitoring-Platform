import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/server/app.ts';
import { connectDatabase, disconnectDatabase } from '../../src/server/config/db.ts';
import { env } from '../../src/server/config/env.ts';
import { AuditLog, Conversation, Policy, User, syncAllIndexes } from '../../src/server/models/index.ts';
import { seedDatabase } from '../../src/server/services/seedService.ts';

describe('Phase 2 Integration — Auth, RBAC, Policy CRUD & Conversation CRUD', () => {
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
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
    await mongoose.disconnect();
  });

  it('supports one-time bootstrap-admin claim and blocks repeat claim attempts', async () => {
    const statusBefore = await request(app).get('/api/auth/setup-status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.adminClaimed).toBe(false);

    const claim = await request(app).post('/api/auth/bootstrap-admin').send({
      password: 'AdminStrongPassword!1',
    });
    expect(claim.status).toBe(200);
    expect(claim.body.token).toBeDefined();
    expect(claim.body.user.role).toBe('admin');
    adminToken = claim.body.token;

    const secondClaim = await request(app).post('/api/auth/bootstrap-admin').send({
      password: 'AnotherPassword!2',
    });
    expect(secondClaim.status).toBe(409);

    const statusAfter = await request(app).get('/api/auth/setup-status');
    expect(statusAfter.body.adminClaimed).toBe(true);
  });

  it('registers analyst ignoring privilege escalation fields, logs in, and rejects invalid/expired/deleted tokens', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Priya Analyst',
      email: 'priya@voiceguard.local',
      password: 'AnalystPassword!1',
      role: 'admin', // must be ignored
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('analyst');
    analystToken = reg.body.token;
    analystId = reg.body.user.id;

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'priya@voiceguard.local',
      password: 'WrongPassword',
    });
    expect(badLogin.status).toBe(401);

    const okLogin = await request(app).post('/api/auth/login').send({
      email: 'priya@voiceguard.local',
      password: 'AnalystPassword!1',
    });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.token).toBeDefined();

    // Missing token
    expect((await request(app).get('/api/auth/me')).status).toBe(401);

    // Tampered token
    expect(
      (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${analystToken}tampered`)).status
    ).toBe(401);

    // Expired token
    const expiredToken = jwt.sign(
      { sub: analystId, role: 'analyst', email: 'priya@voiceguard.local' },
      env.jwtSecret,
      { expiresIn: -10 }
    );
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expiredToken}`)).status).toBe(401);

    // Deleted user token
    const disposable = await User.create({
      name: 'Temp User',
      email: 'temp@voiceguard.local',
      passwordHash: 'hashed',
      role: 'analyst',
      isActive: true,
      isClaimed: true,
    });
    const disposableToken = jwt.sign(
      { sub: String(disposable._id), role: 'analyst', email: disposable.email },
      env.jwtSecret,
      { expiresIn: '1h' }
    );
    await User.findByIdAndDelete(disposable._id);
    expect(
      (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${disposableToken}`)).status
    ).toBe(401);
  });

  it('enforces admin RBAC on Policy CRUD and logs audit entries', async () => {
    const listRes = await request(app)
      .get('/api/policies')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items.length).toBe(8);

    // Analyst cannot create/modify/toggle/delete policies
    const analystCreate = await request(app)
      .post('/api/policies')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        name: 'Unauthorized Policy',
        code: 'POL_UNAUTH',
        category: 'policy_violation',
        severity: 'LOW',
        description: 'Should fail with 403',
      });
    expect(analystCreate.status).toBe(403);

    // Admin creates valid policy
    const adminCreate = await request(app)
      .post('/api/policies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Internal Codename Leak',
        code: 'POL_INTERNAL_CODENAME',
        category: 'policy_violation',
        severity: 'MEDIUM',
        description: 'Disallow internal project codenames on customer calls',
        patterns: ['\\bPROJECT_ORION\\b'],
        guidance: 'Refer to public product names only.',
      });
    expect(adminCreate.status).toBe(201);
    const createdId = adminCreate.body.policy._id;

    // Toggle policy
    const toggleRes = await request(app)
      .patch(`/api/policies/${createdId}/toggle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.policy.enabled).toBe(false);

    // Update policy
    const patchRes = await request(app)
      .patch(`/api/policies/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ severity: 'HIGH' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.policy.severity).toBe('HIGH');

    // Delete policy
    const delRes = await request(app)
      .delete(`/api/policies/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    const audits = await AuditLog.find({ resourceId: createdId }).lean();
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['POLICY_CREATE', 'POLICY_TOGGLE', 'POLICY_UPDATE', 'POLICY_DELETE'])
    );
  });

  it('supports Conversation CRUD, sample generation, filtering, pagination, and contentHash deduplication', async () => {
    const sampleRes = await request(app)
      .post('/api/conversations/generate-sample')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({ scenario: 'privacy_leakage', variant: 0 });
    expect(sampleRes.status).toBe(200);
    expect(sampleRes.body.sample.scenario).toBe('privacy_leakage');

    const payload = {
      title: 'Phase 2 Custom Audit Call',
      agentName: 'VoiceBot QA',
      scenario: 'custom',
      messages: [
        { speaker: 'customer', text: 'Can I waive my annual fee?' },
        { speaker: 'agent', text: 'Let me check your account eligibility.' },
      ],
    };

    const createFirst = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${analystToken}`)
      .send(payload);
    expect(createFirst.status).toBe(201);
    expect(createFirst.body.deduplicated).toBe(false);
    const convId = createFirst.body.conversation.conversationId;

    // Duplicate content returns existing conversation instead of failing or duplicating
    const createDup = await request(app)
      .post('/api/conversations')
      .set('Authorization', `Bearer ${analystToken}`)
      .send(payload);
    expect(createDup.status).toBe(200);
    expect(createDup.body.deduplicated).toBe(true);
    expect(createDup.body.conversation.conversationId).toBe(convId);

    // Search & pagination
    const listRes = await request(app)
      .get('/api/conversations?search=Phase%202%20Custom&page=1&limit=5')
      .set('Authorization', `Bearer ${analystToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items.length).toBe(1);
    expect(listRes.body.pagination.total).toBe(1);

    // Get by conversationId
    const getRes = await request(app)
      .get(`/api/conversations/${convId}`)
      .set('Authorization', `Bearer ${analystToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.conversation.conversationId).toBe(convId);

    // Analyst cannot delete; admin can
    const analystDel = await request(app)
      .delete(`/api/conversations/${convId}`)
      .set('Authorization', `Bearer ${analystToken}`);
    expect(analystDel.status).toBe(403);

    const adminDel = await request(app)
      .delete(`/api/conversations/${convId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDel.status).toBe(200);
    expect(await Conversation.findOne({ conversationId: convId })).toBeNull();
  });
});
