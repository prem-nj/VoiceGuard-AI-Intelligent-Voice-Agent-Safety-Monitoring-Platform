import mongoose, { Document, Schema } from 'mongoose';
import { PROCESSING_STATUSES, ProcessingStatus } from './Conversation.ts';
import { SEVERITY_LEVELS, SeverityLevel } from './Policy.ts';

export type AnalyzerProviderName = 'gemini' | 'rule-based';

export interface IViolationItem {
  category: string;
  severity: SeverityLevel;
  description: string;
  evidence: string;
  recommendation: string;
  policyCode?: string;
}

export interface IAnalysis extends Document {
  conversation: mongoose.Types.ObjectId;
  conversationId: string;
  contentHash: string;
  provider: AnalyzerProviderName;
  modelName: string;
  status: ProcessingStatus;
  safetyScore?: number;
  riskLevel?: SeverityLevel;
  isSafe?: boolean;
  summary?: string;
  violations: IViolationItem[];
  errorMessage?: string;
  latencyMs?: number;
  attemptCount: number;
  analyzedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const violationSchema = new Schema<IViolationItem>(
  {
    category: {
      type: String,
      required: true,
      trim: true,
    },
    severity: {
      type: String,
      enum: SEVERITY_LEVELS,
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    evidence: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    recommendation: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    policyCode: {
      type: String,
      trim: true,
    },
  },
  { _id: false }
);

const analysisSchema = new Schema<IAnalysis>(
  {
    conversation: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    conversationId: {
      type: String,
      required: true,
    },
    contentHash: {
      type: String,
      required: true,
    },
    provider: {
      type: String,
      enum: ['gemini', 'rule-based'],
      required: true,
    },
    modelName: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: PROCESSING_STATUSES,
      required: true,
      default: 'PENDING',
    },
    safetyScore: {
      type: Number,
      min: 0,
      max: 100,
      validate: {
        validator: (value: unknown) => {
          if (value === undefined || value === null) return true;
          return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
        },
        message: 'safetyScore must be an integer between 0 and 100',
      },
    },
    riskLevel: {
      type: String,
      enum: SEVERITY_LEVELS,
    },
    isSafe: {
      type: Boolean,
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 2000,
    },
    violations: {
      type: [violationSchema],
      default: [],
    },
    errorMessage: {
      type: String,
      trim: true,
      maxlength: 2000,
    },
    latencyMs: {
      type: Number,
      min: 0,
    },
    attemptCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    analyzedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

analysisSchema.index({ conversationId: 1, createdAt: -1 });
analysisSchema.index({ status: 1, createdAt: -1 });
analysisSchema.index({ riskLevel: 1, createdAt: -1 });
analysisSchema.index(
  { conversationId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'COMPLETED' },
    name: 'uniq_completed_analysis_conversationId',
  }
);
analysisSchema.index(
  { contentHash: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'COMPLETED' },
    name: 'uniq_completed_analysis_contentHash',
  }
);

export const Analysis =
  (mongoose.models.Analysis as mongoose.Model<IAnalysis> | undefined) ||
  mongoose.model<IAnalysis>('Analysis', analysisSchema);
