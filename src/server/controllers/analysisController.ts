import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.ts';
import { Alert, Analysis, Conversation } from '../models/index.ts';
import { enqueueAnalysisJob, enqueueBatchJobs, getQueueStats } from '../queue/analysisQueue.ts';
import { analyzeConversation } from '../services/analysisPipeline.ts';
import { computeContentHash, generateConversationId, normalizeTranscript } from '../utils/hash.ts';

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function runAnalysis(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const {
      conversationId,
      title,
      agentName = 'Autonomous Voice Agent',
      scenario = 'custom',
      transcript: rawTranscript,
      mode,
      async: runAsync,
    } = req.body;

    let conversation = conversationId
      ? await Conversation.findOne({ conversationId })
      : null;

    if (conversationId && !conversation) {
      next(new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation ${conversationId} not found`));
      return;
    }

    if (!conversation) {
      const transcript = normalizeTranscript(undefined, rawTranscript);
      if (!transcript) {
        next(new AppError(400, 'EMPTY_TRANSCRIPT', 'Transcript cannot be empty'));
        return;
      }
      const contentHash = computeContentHash(transcript, agentName);
      conversation = await Conversation.findOne({ contentHash });

      if (!conversation) {
        try {
          conversation = await Conversation.create({
            conversationId: generateConversationId(),
            title: title || 'Inline Safety Audit',
            agentName,
            scenario,
            language: 'en',
            messages: [],
            transcript,
            contentHash,
            status: 'PENDING',
            source: 'api',
            submittedBy: req.user!._id,
          });
        } catch (err: unknown) {
          const mongoErr = err as { code?: number };
          if (mongoErr?.code === 11000) {
            conversation = await Conversation.findOne({ contentHash });
          } else {
            throw err;
          }
        }
      }
    }

    if (!conversation) {
      next(new AppError(500, 'CONVERSATION_CREATE_FAILED', 'Failed to resolve conversation'));
      return;
    }

    if (runAsync) {
      const queued = await enqueueAnalysisJob(conversation.conversationId, mode);
      res.status(202).json({
        queued: true,
        alreadyQueued: queued.alreadyQueued,
        jobId: String(queued.job._id),
        conversationId: conversation.conversationId,
      });
      return;
    }

    try {
      const result = await analyzeConversation(conversation, { mode });
      res.status(result.deduplicated ? 200 : 201).json({
        analysis: result.analysis,
        conversation: result.conversation,
        alert: result.alert,
        deduplicated: result.deduplicated,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Analysis failed';
      next(new AppError(502, 'ANALYZER_FAILED', message));
    }
  } catch (err) {
    next(err);
  }
}

export async function runBatchAnalysis(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { conversationIds, mode } = req.body as {
      conversationIds: string[];
      mode?: 'auto' | 'gemini' | 'rule-based' | 'tiered';
    };

    const result = await enqueueBatchJobs(conversationIds, mode);
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
}

export async function listAnalyses(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filter: Record<string, unknown> = {};
    const { riskLevel, status, provider, isSafe, fromDate, toDate, search } = req.query;

    if (typeof riskLevel === 'string' && riskLevel) filter.riskLevel = riskLevel;
    if (typeof status === 'string' && status) filter.status = status;
    if (typeof provider === 'string' && provider) filter.provider = provider;
    if (isSafe === 'true') filter.isSafe = true;
    if (isSafe === 'false') filter.isSafe = false;

    if (typeof fromDate === 'string' || typeof toDate === 'string') {
      const createdAt: Record<string, Date> = {};
      if (typeof fromDate === 'string' && fromDate) createdAt.$gte = new Date(fromDate);
      if (typeof toDate === 'string' && toDate) {
        const end = new Date(toDate);
        if (toDate.length === 10) end.setUTCHours(23, 59, 59, 999);
        createdAt.$lte = end;
      }
      filter.createdAt = createdAt;
    }

    if (typeof search === 'string' && search.trim().length > 0) {
      const safe = new RegExp(escapeRegex(search.trim()), 'i');
      const matchedConversations = await Conversation.find({
        $or: [
          { conversationId: safe },
          { title: safe },
          { agentName: safe },
          { transcript: safe },
        ],
      })
        .select('conversationId')
        .lean();
      const matchedIds = matchedConversations.map((c) => c.conversationId);
      const orClauses: Array<Record<string, unknown>> = [
        { conversationId: safe },
        { summary: safe },
        { 'violations.evidence': safe },
        { 'violations.description': safe },
      ];
      if (matchedIds.length > 0) {
        orClauses.push({ conversationId: { $in: matchedIds } });
      }
      filter.$or = orClauses;
    }

    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '20'), 10) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Analysis.find(filter)
        .populate('conversation', 'title agentName scenario createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Analysis.countDocuments(filter),
    ]);

    res.json({
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getAnalysis(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    const query = mongoose.Types.ObjectId.isValid(idParam)
      ? { _id: idParam }
      : { conversationId: idParam };

    const analysis = await Analysis.findOne(query).sort({ createdAt: -1 }).lean();
    if (!analysis) {
      next(new AppError(404, 'ANALYSIS_NOT_FOUND', 'Analysis not found'));
      return;
    }

    const [conversation, alerts] = await Promise.all([
      Conversation.findOne({ conversationId: analysis.conversationId }).lean(),
      Alert.find({ analysisId: analysis._id }).lean(),
    ]);

    res.json({ analysis, conversation, alerts });
  } catch (err) {
    next(err);
  }
}

export async function queueStats(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const stats = await getQueueStats();
    res.json(stats);
  } catch (err) {
    next(err);
  }
}
