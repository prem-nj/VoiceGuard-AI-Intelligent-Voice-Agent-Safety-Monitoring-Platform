import crypto from 'node:crypto';
import { env } from '../config/env.ts';
import { AnalysisJob, Conversation } from '../models/index.ts';
import { IAnalysisJob } from '../models/AnalysisJob.ts';
import { analyzeConversation } from '../services/analysisPipeline.ts';
import { AnalyzerMode } from '../services/analyzers/types.ts';
import { logger } from '../utils/logger.ts';

const workerId = `worker_${crypto.randomBytes(4).toString('hex')}`;
let pollTimer: NodeJS.Timeout | null = null;
let activeCount = 0;
let isRunning = false;

export async function enqueueAnalysisJob(
  conversationId: string,
  requestedMode: AnalyzerMode = env.analyzerMode
): Promise<{ job: IAnalysisJob; alreadyQueued: boolean }> {
  const conversation = await Conversation.findOne({ conversationId });
  if (!conversation) {
    throw new Error(`Conversation ${conversationId} not found`);
  }

  const existing = await AnalysisJob.findOne({
    conversationId,
    status: { $in: ['QUEUED', 'PROCESSING'] },
  });
  if (existing) {
    return { job: existing, alreadyQueued: true };
  }

  const job = await AnalysisJob.create({
    conversation: conversation._id,
    conversationId: conversation.conversationId,
    contentHash: conversation.contentHash,
    requestedMode,
    status: 'QUEUED',
  });

  return { job, alreadyQueued: false };
}

export async function enqueueBatchJobs(
  conversationIds: string[],
  requestedMode: AnalyzerMode = env.analyzerMode
): Promise<{ queued: number; deduplicated: number; missing: string[]; jobIds: string[] }> {
  let queued = 0;
  let deduplicated = 0;
  const missing: string[] = [];
  const jobIds: string[] = [];

  for (const cid of conversationIds) {
    const conv = await Conversation.findOne({ conversationId: cid }).lean();
    if (!conv) {
      missing.push(cid);
      continue;
    }
    const res = await enqueueAnalysisJob(cid, requestedMode);
    jobIds.push(String(res.job._id));
    if (res.alreadyQueued) {
      deduplicated += 1;
    } else {
      queued += 1;
    }
  }

  return { queued, deduplicated, missing, jobIds };
}

export async function processSingleQueuedJob(): Promise<boolean> {
  const staleCutoff = new Date(Date.now() - 2 * 60 * 1000);
  await AnalysisJob.updateMany(
    { status: 'PROCESSING', lockedAt: { $lt: staleCutoff } },
    { $set: { status: 'QUEUED' }, $unset: { lockedAt: 1, workerId: 1 } }
  );

  const job = await AnalysisJob.findOneAndUpdate(
    { status: 'QUEUED' },
    {
      $set: { status: 'PROCESSING', lockedAt: new Date(), workerId },
      $inc: { attempts: 1 },
    },
    { sort: { createdAt: 1 }, returnDocument: 'after' }
  );

  if (!job) {
    return false;
  }

  try {
    const conversation = await Conversation.findOne({ conversationId: job.conversationId });
    if (!conversation) {
      await AnalysisJob.findByIdAndUpdate(job._id, {
        $set: {
          status: 'FAILED',
          lastError: 'Conversation record not found',
          completedAt: new Date(),
        },
      });
      return true;
    }

    await analyzeConversation(conversation, { mode: job.requestedMode });

    await AnalysisJob.findByIdAndUpdate(job._id, {
      $set: {
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Job execution failed';
    const shouldRequeue = job.attempts < job.maxAttempts;
    await AnalysisJob.findByIdAndUpdate(job._id, {
      $set: {
        status: shouldRequeue ? 'QUEUED' : 'FAILED',
        lastError: message.slice(0, 1000),
        ...(shouldRequeue ? {} : { completedAt: new Date() }),
      },
      $unset: { lockedAt: 1, workerId: 1 },
    });
  }

  return true;
}

async function pollOnce(): Promise<void> {
  if (!isRunning) return;
  while (isRunning && activeCount < env.queueConcurrency) {
    activeCount += 1;
    try {
      const processed = await processSingleQueuedJob();
      if (!processed) {
        activeCount -= 1;
        break;
      }
    } catch (err) {
      logger.error('Queue worker iteration error', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      activeCount = Math.max(0, activeCount - 1);
    }
  }
}

export function startAnalysisQueueWorker(): void {
  if (isRunning) return;
  isRunning = true;
  pollTimer = setInterval(() => {
    void pollOnce();
  }, env.queuePollIntervalMs);
  if (typeof pollTimer.unref === 'function') {
    pollTimer.unref();
  }
  logger.info('Analysis job queue worker started', {
    workerId,
    concurrency: env.queueConcurrency,
    pollIntervalMs: env.queuePollIntervalMs,
  });
}

export function stopAnalysisQueueWorker(): void {
  isRunning = false;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export async function getQueueStats(): Promise<{
  queued: number;
  processing: number;
  completed: number;
  failed: number;
  concurrency: number;
  workerRunning: boolean;
}> {
  const [queued, processing, completed, failed] = await Promise.all([
    AnalysisJob.countDocuments({ status: 'QUEUED' }),
    AnalysisJob.countDocuments({ status: 'PROCESSING' }),
    AnalysisJob.countDocuments({ status: 'COMPLETED' }),
    AnalysisJob.countDocuments({ status: 'FAILED' }),
  ]);

  return {
    queued,
    processing,
    completed,
    failed,
    concurrency: env.queueConcurrency,
    workerRunning: isRunning,
  };
}
