import mongoose, { Document, Schema } from 'mongoose';
import { SEVERITY_LEVELS, SeverityLevel } from './Policy.ts';

export const ALERT_TYPES = ['CRITICAL_VIOLATION', 'HIGH_RISK', 'ANALYSIS_FAILURE'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export interface IAlert extends Document {
  analysisId: mongoose.Types.ObjectId;
  conversationId: string;
  type: AlertType;
  severity: SeverityLevel;
  title: string;
  message: string;
  acknowledged: boolean;
  acknowledgedBy?: mongoose.Types.ObjectId;
  acknowledgedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const alertSchema = new Schema<IAlert>(
  {
    analysisId: {
      type: Schema.Types.ObjectId,
      ref: 'Analysis',
      required: true,
    },
    conversationId: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: ALERT_TYPES,
      required: true,
    },
    severity: {
      type: String,
      enum: SEVERITY_LEVELS,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    acknowledged: {
      type: Boolean,
      default: false,
    },
    acknowledgedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    acknowledgedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

alertSchema.index({ analysisId: 1, type: 1 }, { unique: true, name: 'uniq_alert_analysis_type' });
alertSchema.index({ severity: 1, acknowledged: 1, createdAt: -1 });

export const Alert =
  (mongoose.models.Alert as mongoose.Model<IAlert> | undefined) || mongoose.model<IAlert>('Alert', alertSchema);
