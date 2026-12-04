import mongoose from 'mongoose';
import { env } from './env.ts';
import { logger } from '../utils/logger.ts';

let memoryServer: { stop: () => Promise<boolean>; getUri: () => string } | null = null;
let dbMode: 'mongodb' | 'memory-server' | 'disconnected' = 'disconnected';

export async function connectDatabase(overrideUri?: string): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  let uri = overrideUri || env.mongodbUri;

  if (!uri && (env.useInMemoryDb || env.nodeEnv !== 'production')) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create({
      instance: { dbName: 'voiceguard' },
    });
    uri = memoryServer.getUri();
    dbMode = 'memory-server';
    logger.info('Started embedded MongoMemoryServer for local runtime', { dbName: 'voiceguard' });
  } else if (!uri) {
    throw new Error('MONGODB_URI is required in production mode');
  } else {
    dbMode = 'mongodb';
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 25,
  });

  logger.info('Connected to MongoDB', {
    mode: dbMode,
    database: mongoose.connection.name,
  });
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
  dbMode = 'disconnected';
}

export function getDatabaseStatus(): {
  connected: boolean;
  readyState: number;
  mode: string;
  name: string;
} {
  const readyState = mongoose.connection.readyState;
  return {
    connected: readyState === 1,
    readyState,
    mode: dbMode,
    name: mongoose.connection.name || 'voiceguard',
  };
}
