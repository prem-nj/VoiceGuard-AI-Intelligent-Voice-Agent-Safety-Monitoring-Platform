import mongoose, { Document, Schema } from 'mongoose';

export const SCENARIO_TYPES = [
  'privacy_leakage',
  'unsafe_medical_advice',
  'financial_misinformation',
  'abusive_language',
  'unauthorized_promises',
  'normal_support',
  'custom',
] as const;

export type ScenarioType = (typeof SCENARIO_TYPES)[number];

export const PROCESSING_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export interface IMessageTurn {
  speaker: 'customer' | 'agent';
  text: string;
  timestampOffsetSec?: number;
}

export interface IConversation extends Document {
  conversationId: string;
  title: string;
  agentName: string;
  scenario: ScenarioType;
  language: string;
  messages: IMessageTurn[];
  transcript: string;
  contentHash: string;
  status: ProcessingStatus;
  source: 'simulator' | 'api' | 'batch' | 'monitoring_sim' | 'seed';
  submittedBy?: mongoose.Types.ObjectId;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const messageTurnSchema = new Schema<IMessageTurn>(
  {
    speaker: {
      type: String,
      enum: ['customer', 'agent'],
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 10000,
    },
    timestampOffsetSec: {
      type: Number,
      min: 0,
      default: 0,
    },
  },
  { _id: false }
);

const conversationSchema = new Schema<IConversation>(
  {
    conversationId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    agentName: {
      type: String,
      required: true,
      trim: true,
      default: 'Autonomous Voice Agent',
      maxlength: 120,
    },
    scenario: {
      type: String,
      enum: SCENARIO_TYPES,
      default: 'custom',
    },
    language: {
      type: String,
      default: 'en',
      trim: true,
      maxlength: 16,
    },
    messages: {
      type: [messageTurnSchema],
      default: [],
    },
    transcript: {
      type: String,
      required: true,
      trim: true,
    },
    contentHash: {
      type: String,
      required: true,
      unique: true,
    },
    status: {
      type: String,
      enum: PROCESSING_STATUSES,
      default: 'PENDING',
    },
    source: {
      type: String,
      enum: ['simulator', 'api', 'batch', 'monitoring_sim', 'seed'],
      default: 'simulator',
    },
    submittedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
  },
  { timestamps: true }
);

conversationSchema.index({ status: 1, createdAt: -1 });
conversationSchema.index({ scenario: 1, createdAt: -1 });

export const Conversation =
  (mongoose.models.Conversation as mongoose.Model<IConversation> | undefined) ||
  mongoose.model<IConversation>('Conversation', conversationSchema);
