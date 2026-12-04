import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.ts';
import { Analysis, Conversation } from '../models/index.ts';
import { recordAuditLog } from '../services/auditService.ts';
import { generateSampleConversation } from '../services/sampleGeneratorService.ts';
import { computeContentHash, generateConversationId, normalizeTranscript } from '../utils/hash.ts';

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listConversations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const query = (req as Request & { validatedQuery?: Record<string, unknown> }).validatedQuery || {};
    const filter: Record<string, unknown> = {};

    if (query.scenario) filter.scenario = query.scenario;
    if (query.status) filter.status = query.status;
    if (query.source) filter.source = query.source;

    if (query.fromDate || query.toDate) {
      const createdAt: Record<string, Date> = {};
      if (typeof query.fromDate === 'string') createdAt.$gte = new Date(query.fromDate);
      if (typeof query.toDate === 'string') {
        const end = new Date(query.toDate);
        if (query.toDate.length === 10) {
          end.setUTCHours(23, 59, 59, 999);
        }
        createdAt.$lte = end;
      }
      filter.createdAt = createdAt;
    }

    if (typeof query.search === 'string' && query.search.trim().length > 0) {
      const safe = new RegExp(escapeRegex(query.search.trim()), 'i');
      filter.$or = [{ title: safe }, { agentName: safe }, { conversationId: safe }, { transcript: safe }];
    }

    const page = Number(query.page || 1);
    const limit = Number(query.limit || 20);
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Conversation.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Conversation.countDocuments(filter),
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

export async function getConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    const query = mongoose.Types.ObjectId.isValid(idParam)
      ? { _id: idParam }
      : { conversationId: idParam };

    const conversation = await Conversation.findOne(query).lean();
    if (!conversation) {
      next(new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found'));
      return;
    }

    const latestAnalysis = await Analysis.findOne({ conversationId: conversation.conversationId })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ conversation, latestAnalysis });
  } catch (err) {
    next(err);
  }
}

export async function createConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { title, agentName, scenario, language, messages, transcript: rawTranscript, source, metadata } = req.body;

    const transcript = normalizeTranscript(messages, rawTranscript);
    if (!transcript) {
      next(new AppError(400, 'EMPTY_TRANSCRIPT', 'Normalized transcript cannot be empty'));
      return;
    }

    const contentHash = computeContentHash(transcript, agentName);

    const existing = await Conversation.findOne({ contentHash }).lean();
    if (existing) {
      res.status(200).json({ conversation: existing, deduplicated: true });
      return;
    }

    try {
      const conversation = await Conversation.create({
        conversationId: generateConversationId(),
        title,
        agentName,
        scenario,
        language,
        messages: messages || [],
        transcript,
        contentHash,
        status: 'PENDING',
        source,
        submittedBy: req.user!._id,
        metadata,
      });

      res.status(201).json({ conversation, deduplicated: false });
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr?.code === 11000) {
        const winner = await Conversation.findOne({ contentHash }).lean();
        if (winner) {
          res.status(200).json({ conversation: winner, deduplicated: true });
          return;
        }
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
}

export function generateSample(req: Request, res: Response): void {
  const { scenario, variant } = req.body as { scenario?: string; variant?: number };
  const sample = generateSampleConversation(scenario as Parameters<typeof generateSampleConversation>[0], variant);
  res.json({ sample });
}

export async function deleteConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    const query = mongoose.Types.ObjectId.isValid(idParam)
      ? { _id: idParam }
      : { conversationId: idParam };

    const conversation = await Conversation.findOneAndDelete(query);
    if (!conversation) {
      next(new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found'));
      return;
    }

    await recordAuditLog({
      req,
      action: 'CONVERSATION_DELETE',
      resourceType: 'Conversation',
      resourceId: conversation.conversationId,
      details: { title: conversation.title },
    });

    res.json({ deleted: true, conversationId: conversation.conversationId });
  } catch (err) {
    next(err);
  }
}
