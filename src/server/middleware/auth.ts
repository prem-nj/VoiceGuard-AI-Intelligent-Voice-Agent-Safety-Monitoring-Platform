import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.ts';
import { User } from '../models/index.ts';
import { IUser, UserRole } from '../models/User.ts';
import { AppError } from './errorHandler.ts';

export interface AuthJwtPayload {
  sub: string;
  role: UserRole;
  email: string;
  iat?: number;
  exp?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: IUser;
    }
  }
}

export function signAccessToken(user: IUser): string {
  const payload: AuthJwtPayload = {
    sub: String(user._id),
    role: user.role,
    email: user.email,
  };
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new AppError(401, 'UNAUTHORIZED', 'Missing or malformed Authorization header'));
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      next(new AppError(401, 'UNAUTHORIZED', 'Empty bearer token'));
      return;
    }

    let decoded: AuthJwtPayload;
    try {
      decoded = jwt.verify(token, env.jwtSecret) as AuthJwtPayload;
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        next(new AppError(401, 'TOKEN_EXPIRED', 'Authentication token has expired'));
        return;
      }
      next(new AppError(401, 'INVALID_TOKEN', 'Invalid authentication token'));
      return;
    }

    if (!decoded?.sub) {
      next(new AppError(401, 'INVALID_TOKEN', 'Token subject missing'));
      return;
    }

    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive || !user.isClaimed) {
      next(new AppError(401, 'UNAUTHORIZED', 'Account no longer exists or is inactive'));
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this action'));
      return;
    }
    next();
  };
}
