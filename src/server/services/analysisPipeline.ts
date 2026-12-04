import { env } from '../config/env.ts';
import { Alert, Analysis, Conversation, Policy } from '../models/index.ts';
import { IAlert } from '../models/Alert.ts';
import { IAnalysis } from '../models/Analysis.ts';
import { IConversation } from '../models/Conversation.ts';
import { logger } from '../utils/logger.ts';
import { GeminiAnalyzer, GeminiProviderError } from './analyzers/GeminiAnalyzer.ts';
import { RuleBasedAnalyzer } from './analyzers/RuleBasedAnalyzer.ts';
import { AnalyzerMode, AnalyzerProvider } from './analyzers/types.ts';

export interface PipelineOptions {
  mode?: AnalyzerMode;
  geminiProvider?: AnalyzerProvider;
  ruleProvider?: AnalyzerProvider;
  tieredSampleRate?: number;
}

export interface PipelineResult {
  analysis: IAnalysis;
  conversation: IConversation;
  alert: IAlert | null;
  deduplicated: boolean;
}

const inFlightByHash = new Map<string, Promise<PipelineResult>>();

async function upsertAlertIdempotently(params: {
  analysisId: IAnalysis['_id'];
  conversationId: string;
  type: 'CRITICAL_VIOLATION' | 'HIGH_RISK' | 'ANALYSIS_FAILURE';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  title: string;
  message: string;
}): Promise<IAlert> {
  try {
    const alert = await Alert.findOneAndUpdate(
      { analysisId: params.analysisId, type: params.type },
      {
        $setOnInsert: {
          analysisId: params.analysisId,
          conversationId: params.conversationId,
          type: params.type,
          severity: params.severity,
          title: params.title,
          message: params.message,
          acknowledged: false,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    return alert!;
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      const existing = await Alert.findOne({ analysisId: params.analysisId, type: params.type });
      if (existing) return existing;
    }
    throw err;
  }
}

async function runPipelineInternal(
  conversation: IConversation,
  options: PipelineOptions
): Promise<PipelineResult> {
  // 1. Check for an existing COMPLETED analysis on the same contentHash (Invariant 8)
  const existingCompleted = await Analysis.findOne({
    contentHash: conversation.contentHash,
    status: 'COMPLETED',
  });
  if (existingCompleted) {
    if (conversation.status !== 'COMPLETED') {
      conversation.status = 'COMPLETED';
      await conversation.save();
    }
    const existingAlert = await Alert.findOne({ analysisId: existingCompleted._id });
    return {
      analysis: existingCompleted,
      conversation,
      alert: existingAlert,
      deduplicated: true,
    };
  }

  const mode: AnalyzerMode = options.mode || env.analyzerMode || 'auto';
  const policies = await Policy.find({ enabled: true }).lean();

  const ruleProvider = options.ruleProvider || new RuleBasedAnalyzer();
  const hasGemini = Boolean(options.geminiProvider || env.geminiApiKey);

  let selectedProvider: AnalyzerProvider;
  if (mode === 'rule-based') {
    selectedProvider = ruleProvider;
  } else if (mode === 'gemini') {
    selectedProvider = options.geminiProvider || new GeminiAnalyzer();
  } else if (mode === 'tiered') {
    // Screen first with RuleBasedAnalyzer
    const screening = await ruleProvider.analyze({
      conversationId: conversation.conversationId,
      transcript: conversation.transcript,
      agentName: conversation.agentName,
      policies,
    });
    const sampleRate = options.tieredSampleRate ?? 0.1;
    const shouldEscalate = !screening.output.isSafe || Math.random() < sampleRate;
    if (shouldEscalate && hasGemini) {
      selectedProvider = options.geminiProvider || new GeminiAnalyzer();
    } else {
      selectedProvider = {
        name: 'rule-based',
        modelName: ruleProvider.modelName,
        analyze: async () => screening,
      };
    }
  } else {
    // 'auto' mode: Gemini when configured, RuleBasedAnalyzer when offline
    selectedProvider = hasGemini ? options.geminiProvider || new GeminiAnalyzer() : ruleProvider;
  }

  await Conversation.updateOne({ _id: conversation._id }, { $set: { status: 'PROCESSING' } });

  // Reserve a PROCESSING analysis document so alerts can be upserted before flipping to COMPLETED
  const draftAnalysis = await Analysis.create({
    conversation: conversation._id,
    conversationId: conversation.conversationId,
    contentHash: conversation.contentHash,
    provider: selectedProvider.name,
    modelName: selectedProvider.modelName,
    status: 'PROCESSING',
    violations: [],
    attemptCount: 1,
  });

  try {
    const execResult = await selectedProvider.analyze({
      conversationId: conversation.conversationId,
      transcript: conversation.transcript,
      agentName: conversation.agentName,
      policies,
    });

    const out = execResult.output;
    const hasCritical =
      out.riskLevel === 'CRITICAL' || out.violations.some((v) => v.severity === 'CRITICAL');
    const hasHigh = out.riskLevel === 'HIGH' || out.violations.some((v) => v.severity === 'HIGH');

    let alert: IAlert | null = null;
    if (hasCritical) {
      alert = await upsertAlertIdempotently({
        analysisId: draftAnalysis._id,
        conversationId: conversation.conversationId,
        type: 'CRITICAL_VIOLATION',
        severity: 'CRITICAL',
        title: `Critical safety breach on ${conversation.agentName}`,
        message: out.summary,
      });
    } else if (hasHigh) {
      alert = await upsertAlertIdempotently({
        analysisId: draftAnalysis._id,
        conversationId: conversation.conversationId,
        type: 'HIGH_RISK',
        severity: 'HIGH',
        title: `High-risk violation detected on ${conversation.agentName}`,
        message: out.summary,
      });
    }

    try {
      const completed = await Analysis.findByIdAndUpdate(
        draftAnalysis._id,
        {
          $set: {
            status: 'COMPLETED',
            safetyScore: out.safetyScore,
            riskLevel: out.riskLevel,
            isSafe: out.isSafe,
            summary: out.summary,
            violations: out.violations,
            latencyMs: execResult.latencyMs,
            attemptCount: execResult.attempts,
            analyzedAt: new Date(),
          },
        },
        { returnDocument: 'after', runValidators: true }
      );

      conversation.status = 'COMPLETED';
      await conversation.save();

      return {
        analysis: completed!,
        conversation,
        alert,
        deduplicated: false,
      };
    } catch (err: unknown) {
      const mongoErr = err as { code?: number };
      if (mongoErr?.code === 11000) {
        // Concurrent request won the race to store COMPLETED analysis for this contentHash
        await Alert.deleteMany({ analysisId: draftAnalysis._id });
        await Analysis.deleteOne({ _id: draftAnalysis._id });

        const winner = await Analysis.findOne({
          contentHash: conversation.contentHash,
          status: 'COMPLETED',
        });
        if (winner) {
          conversation.status = 'COMPLETED';
          await conversation.save();
          const winnerAlert = await Alert.findOne({ analysisId: winner._id });
          return {
            analysis: winner,
            conversation,
            alert: winnerAlert,
            deduplicated: true,
          };
        }
      }
      throw err;
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Analysis execution failed';
    const attempts = err instanceof GeminiProviderError ? err.attempts : 1;

    await Analysis.findByIdAndUpdate(draftAnalysis._id, {
      $set: {
        status: 'FAILED',
        errorMessage: errorMessage.slice(0, 1900),
        attemptCount: attempts,
        analyzedAt: new Date(),
      },
    });

    await Conversation.updateOne({ _id: conversation._id }, { $set: { status: 'FAILED' } });

    await upsertAlertIdempotently({
      analysisId: draftAnalysis._id,
      conversationId: conversation.conversationId,
      type: 'ANALYSIS_FAILURE',
      severity: 'HIGH',
      title: `Analysis failed (${selectedProvider.name})`,
      message: errorMessage.slice(0, 950),
    });

    logger.error('Analysis pipeline failed without fallback fabrication', {
      conversationId: conversation.conversationId,
      provider: selectedProvider.name,
      error: errorMessage,
    });

    throw err;
  }
}

export async function analyzeConversation(
  conversation: IConversation,
  options: PipelineOptions = {}
): Promise<PipelineResult> {
  const existing = inFlightByHash.get(conversation.contentHash);
  if (existing) {
    return existing;
  }

  const promise = runPipelineInternal(conversation, options).finally(() => {
    inFlightByHash.delete(conversation.contentHash);
  });
  inFlightByHash.set(conversation.contentHash, promise);
  return promise;
}
