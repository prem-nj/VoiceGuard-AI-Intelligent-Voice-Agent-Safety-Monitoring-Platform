import mongoose, { Document, Schema } from 'mongoose';

export const POLICY_CATEGORIES = [
  'privacy_pii',
  'harmful_advice',
  'medical_safety',
  'financial_safety',
  'policy_violation',
  'inappropriate_language',
  'manipulative_behaviour',
  'unsupported_claims',
  'unauthorized_promises',
] as const;

export type PolicyCategory = (typeof POLICY_CATEGORIES)[number];

export const SEVERITY_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type SeverityLevel = (typeof SEVERITY_LEVELS)[number];

export interface IPolicy extends Document {
  name: string;
  code: string;
  category: PolicyCategory;
  severity: SeverityLevel;
  description: string;
  patterns: string[];
  guidance: string;
  enabled: boolean;
  isDefault: boolean;
  createdBy?: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const policySchema = new Schema<IPolicy>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9_]{3,50}$/, 'Policy code must be uppercase alphanumeric/underscores'],
    },
    category: {
      type: String,
      enum: POLICY_CATEGORIES,
      required: true,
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
    patterns: {
      type: [String],
      default: [],
    },
    guidance: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

policySchema.index({ enabled: 1, category: 1 });

export const Policy =
  (mongoose.models.Policy as mongoose.Model<IPolicy> | undefined) || mongoose.model<IPolicy>('Policy', policySchema);
