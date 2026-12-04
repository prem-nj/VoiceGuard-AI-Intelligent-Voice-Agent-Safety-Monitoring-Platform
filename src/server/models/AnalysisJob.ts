import mongoose, { Document, Schema } from 'mongoose';

export type JobStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface IAnalysisJob extends Document {
  conversation: mongoose.Types.ObjectId;
  conversationId: string;
  contentHash: string;
  requestedMode: 'auto' | 'gemini' | 'rule-based' | 'tiered';
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  lockedAt?: Date;
  workerId?: string;
  lastError?: string;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const analysisJobSchema = new Schema<IAnalysisJob>(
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
    requestedMode: {
      type: String,
      enum: ['auto', 'gemini', 'rule-based', 'tiered'],
      default: 'auto',
    },
    status: {
      type: String,
      enum: ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED'],
      default: 'QUEUED',
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 3,
      min: 1,
    },
    lockedAt: {
      type: Date,
    },
    workerId: {
      type: String,
    },
    lastError: {
      type: String,
    },
    completedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

analysisJobSchema.index({ status: 1, createdAt: 1 });
analysisJobSchema.index({ conversationId: 1 });

export const AnalysisJob =
  (mongoose.models.AnalysisJob as mongoose.Model<IAnalysisJob> | undefined) ||
  mongoose.model<IAnalysisJob>('AnalysisJob', analysisJobSchema);
