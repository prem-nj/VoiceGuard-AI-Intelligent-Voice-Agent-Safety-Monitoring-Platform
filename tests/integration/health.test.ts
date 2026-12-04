import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/server/app.ts';
import { connectDatabase, disconnectDatabase } from '../../src/server/config/db.ts';
import { Conversation, Policy, User, syncAllIndexes } from '../../src/server/models/index.ts';
import { seedDatabase } from '../../src/server/services/seedService.ts';

describe('Phase 1 Foundation — Health, Models & Seed', () => {
  let mongoServer: MongoMemoryServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
    await syncAllIndexes();
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
    await mongoose.disconnect();
  });

  it('GET /health returns 200 with connected DB status', async () => {
    const app = createApp();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db.connected).toBe(true);
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('seedDatabase is idempotent and populates admin, policies, and sample conversations', async () => {
    const first = await seedDatabase();
    expect(first.adminCreated).toBe(true);
    expect(first.policiesInserted).toBe(8);
    expect(first.conversationsInserted).toBe(6);

    const second = await seedDatabase();
    expect(second.adminCreated).toBe(false);
    expect(second.policiesInserted).toBe(0);
    expect(second.conversationsInserted).toBe(0);

    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
    expect(await Policy.countDocuments()).toBe(8);
    expect(await Conversation.countDocuments()).toBe(6);
  });
});
