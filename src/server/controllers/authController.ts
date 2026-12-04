import bcrypt from 'bcryptjs';
import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.ts';
import { signAccessToken } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { User } from '../models/index.ts';
import { IUser } from '../models/User.ts';
import { recordAuditLog } from '../services/auditService.ts';

function sanitizeUser(user: IUser) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    isClaimed: user.isClaimed,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export async function getSetupStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const claimedAdmin = await User.findOne({ role: 'admin', isClaimed: true }).lean();
    res.json({
      adminClaimed: Boolean(claimedAdmin),
      adminEmail: env.seedAdminEmail,
    });
  } catch (err) {
    next(err);
  }
}

export async function bootstrapAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (env.seedAdminPassword.trim().length >= 8) {
      next(new AppError(409, 'ADMIN_ALREADY_CONFIGURED', 'Admin credentials are configured via environment'));
      return;
    }

    const existingClaimed = await User.findOne({ role: 'admin', isClaimed: true });
    if (existingClaimed) {
      next(new AppError(409, 'ADMIN_ALREADY_CLAIMED', 'Initial admin account has already been claimed'));
      return;
    }

    const { email, password } = req.body as { email?: string; password: string };
    const passwordHash = await bcrypt.hash(password, 12);

    const targetEmail = (email || env.seedAdminEmail).toLowerCase();
    let admin = await User.findOneAndUpdate(
      { role: 'admin', isClaimed: false },
      {
        $set: {
          email: targetEmail,
          passwordHash,
          isClaimed: true,
          isActive: true,
          lastLoginAt: new Date(),
        },
      },
      { returnDocument: 'after' }
    );

    if (!admin) {
      const anyAdmin = await User.findOne({ role: 'admin' });
      if (anyAdmin) {
        next(new AppError(409, 'ADMIN_ALREADY_CLAIMED', 'Initial admin account has already been claimed'));
        return;
      }
      admin = await User.create({
        name: env.seedAdminName,
        email: targetEmail,
        passwordHash,
        role: 'admin',
        isActive: true,
        isClaimed: true,
        lastLoginAt: new Date(),
      });
    }

    await recordAuditLog({
      req,
      actorId: String(admin._id),
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'ADMIN_BOOTSTRAP_CLAIM',
      resourceType: 'User',
      resourceId: String(admin._id),
    });

    const token = signAccessToken(admin);
    res.status(200).json({ token, user: sanitizeUser(admin) });
  } catch (err) {
    next(err);
  }
}

export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, email, password } = req.body as { name: string; email: string; password: string };

    const existing = await User.findOne({ email });
    if (existing) {
      next(new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists'));
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: 'analyst',
      isActive: true,
      isClaimed: true,
      lastLoginAt: new Date(),
    });

    await recordAuditLog({
      req,
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: 'USER_REGISTER',
      resourceType: 'User',
      resourceId: String(user._id),
    });

    const token = signAccessToken(user);
    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, password } = req.body as { email: string; password: string };

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !user.isActive) {
      next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'));
      return;
    }

    if (!user.isClaimed || !user.passwordHash) {
      next(
        new AppError(
          409,
          'ADMIN_NOT_CLAIMED',
          'Initial admin password has not been claimed yet. Complete first-run admin setup.'
        )
      );
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      next(new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'));
      return;
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signAccessToken(user);
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
}

export function me(req: Request, res: Response): void {
  res.json({ user: sanitizeUser(req.user!) });
}
