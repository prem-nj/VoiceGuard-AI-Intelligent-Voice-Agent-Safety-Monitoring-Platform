import { connectDatabase, disconnectDatabase } from '../config/db.ts';
import { syncAllIndexes } from '../models/index.ts';
import { seedDatabase } from '../services/seedService.ts';
import { logger } from '../utils/logger.ts';

async function main(): Promise<void> {
  try {
    await connectDatabase();
    await syncAllIndexes();
    const result = await seedDatabase();
    console.log(JSON.stringify({ ok: true, result }, null, 2));
  } catch (error) {
    logger.error('Seed script failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

void main();
