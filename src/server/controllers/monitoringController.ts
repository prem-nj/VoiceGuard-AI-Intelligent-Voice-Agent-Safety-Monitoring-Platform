import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.ts';
import { Alert, Analysis, Conversation } from '../models/index.ts';
import { SCENARIO_TYPES } from '../models/Conversation.ts';
import { enqueueAnalysisJob, getQueueStats } from '../queue/analysisQueue.ts';
import { AnalyzerMode } from '../services/analyzers/types.ts';
import { generateSampleConversation } from '../services/sampleGeneratorService.ts';
import { computeContentHash, generateConversationId, normalizeTranscript } from '../utils/hash.ts';

export const simulateTickBodySchema = z.object({
  scenario: z.enum(SCENARIO_TYPES).optional(),
  mode: z.enum(['auto', 'gemini', 'rule-based', 'tiered']).optional(),
});

export async function simulateMonitoringTick(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { scenario, mode } = req.body as {
      scenario?: (typeof SCENARIO_TYPES)[number];
      mode?: AnalyzerMode;
    };

    const resolvedScenario =
      scenario && scenario !== 'custom' ? scenario : undefined;
    const sample = generateSampleConversation(resolvedScenario);
    const uniqueSuffix = `Sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    const messages = sample.messages.map((m, idx) =>
      idx === 0 ? { ...m, text: `${m.text} [${uniqueSuffix}]` } : m
    );
    const transcript = normalizeTranscript(messages);
    const contentHash = computeContentHash(transcript, sample.agentName);

    const conversation = await Conversation.create({
      conversationId: generateConversationId(),
      title: `${sample.title} · ${uniqueSuffix}`,
      agentName: sample.agentName,
      scenario: sample.scenario,
      language: 'en',
      messages,
      transcript,
      contentHash,
      status: 'PENDING',
      source: 'monitoring_sim',
      submittedBy: req.user!._id,
      metadata: {
        simulated: true,
        simTag: uniqueSuffix,
      },
    });

    const requestedMode: AnalyzerMode = mode || env.analyzerMode || 'rule-based';
    const queued = await enqueueAnalysisJob(conversation.conversationId, requestedMode);

    res.status(201).json({
      simulated: true,
      simulationLabel: 'Simulated Call Stream (Synthetic Generator)',
      conversation,
      job: {
        id: String(queued.job._id),
        status: queued.job.status,
        requestedMode: queued.job.requestedMode,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getMonitoringStream(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const [queue, conversations, totalSimulatedCalls, openAlerts] = await Promise.all([
      getQueueStats(),
      Conversation.find({ source: 'monitoring_sim' })
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
      Conversation.countDocuments({ source: 'monitoring_sim' }),
      Alert.find({ acknowledged: false }).sort({ createdAt: -1 }).limit(8).lean(),
    ]);

    const conversationIds = conversations.map((c) => c.conversationId);
    const analyses =
      conversationIds.length > 0
        ? await Analysis.find({ conversationId: { $in: conversationIds } })
            .sort({ createdAt: -1 })
            .lean()
        : [];

    const latestByConvId = new Map<string, (typeof analyses)[number]>();
    for (const a of analyses) {
      if (!latestByConvId.has(a.conversationId)) {
        latestByConvId.set(a.conversationId, a);
      }
    }

    const items = conversations.map((conv) => {
      const analysis = latestByConvId.get(conv.conversationId);
      return {
        _id: String(conv._id),
        conversationId: conv.conversationId,
        title: conv.title,
        agentName: conv.agentName,
        scenario: conv.scenario,
        status: conv.status,
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
        analysis: analysis
          ? {
              _id: String(analysis._id),
              status: analysis.status,
              provider: analysis.provider,
              safetyScore: analysis.safetyScore,
              riskLevel: analysis.riskLevel,
              isSafe: analysis.isSafe,
              latencyMs: analysis.latencyMs,
              violationsCount: Array.isArray(analysis.violations) ? analysis.violations.length : 0,
              errorMessage: analysis.errorMessage,
              analyzedAt: analysis.analyzedAt,
            }
          : null,
      };
    });

    res.json({
      simulated: true,
      simulationLabel: 'Simulated Call Stream (Synthetic Generator)',
      totalSimulatedCalls,
      queue,
      items,
      openAlerts,
    });
  } catch (err) {
    next(err);
  }
}
