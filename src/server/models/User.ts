import mongoose, { Document, Schema } from 'mongoose';

export type UserRole = 'admin' | 'analyst';

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash?: string | null;
  role: UserRole;
  isActive: boolean;
  isClaimed: boolean;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Invalid email address'],
    },
    passwordHash: {
      type: String,
      default: null,
      select: false,
    },
    role: {
      type: String,
      enum: ['admin', 'analyst'],
      default: 'analyst',
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isClaimed: {
      type: Boolean,
      default: true,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

userSchema.index({ role: 1 });

export const User =
  (mongoose.models.User as mongoose.Model<IUser> | undefined) || mongoose.model<IUser>('User', userSchema);
