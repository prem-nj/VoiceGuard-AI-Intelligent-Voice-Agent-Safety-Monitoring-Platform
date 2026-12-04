import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.ts';
import { Alert } from '../models/index.ts';
import { recordAuditLog } from '../services/auditService.ts';

export async function listAlerts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filter: Record<string, unknown> = {};
    const { severity, acknowledged, type } = req.query;

    if (typeof severity === 'string' && severity) filter.severity = severity;
    if (typeof type === 'string' && type) filter.type = type;
    if (acknowledged === 'true') filter.acknowledged = true;
    if (acknowledged === 'false') filter.acknowledged = false;

    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '20'), 10) || 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Alert.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Alert.countDocuments(filter),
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

export async function acknowledgeAlert(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(idParam)) {
      next(new AppError(400, 'INVALID_ID', 'Invalid alert ID'));
      return;
    }

    const alert = await Alert.findByIdAndUpdate(
      idParam,
      {
        $set: {
          acknowledged: true,
          acknowledgedBy: req.user!._id,
          acknowledgedAt: new Date(),
        },
      },
      { returnDocument: 'after' }
    );

    if (!alert) {
      next(new AppError(404, 'ALERT_NOT_FOUND', 'Alert not found'));
      return;
    }

    await recordAuditLog({
      req,
      action: 'ALERT_ACKNOWLEDGE',
      resourceType: 'Alert',
      resourceId: String(alert._id),
      details: { conversationId: alert.conversationId, severity: alert.severity },
    });

    res.json({ alert });
  } catch (err) {
    next(err);
  }
}
