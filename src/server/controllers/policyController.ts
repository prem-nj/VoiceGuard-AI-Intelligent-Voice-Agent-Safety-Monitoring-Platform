import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.ts';
import { Policy } from '../models/index.ts';
import { recordAuditLog } from '../services/auditService.ts';

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listPolicies(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const query = (req as Request & { validatedQuery?: Record<string, unknown> }).validatedQuery || {};
    const filter: Record<string, unknown> = {};

    if (query.category) filter.category = query.category;
    if (query.severity) filter.severity = query.severity;
    if (query.enabled === 'true') filter.enabled = true;
    if (query.enabled === 'false') filter.enabled = false;

    if (typeof query.search === 'string' && query.search.trim().length > 0) {
      const safe = new RegExp(escapeRegex(query.search.trim()), 'i');
      filter.$or = [{ name: safe }, { code: safe }, { description: safe }];
    }

    const page = Number(query.page || 1);
    const limit = Number(query.limit || 25);
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Policy.find(filter).sort({ isDefault: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
      Policy.countDocuments(filter),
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

export async function getPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    const query = mongoose.Types.ObjectId.isValid(idParam)
      ? { _id: idParam }
      : { code: idParam.toUpperCase() };

    const policy = await Policy.findOne(query).lean();
    if (!policy) {
      next(new AppError(404, 'POLICY_NOT_FOUND', 'Policy not found'));
      return;
    }
    res.json({ policy });
  } catch (err) {
    next(err);
  }
}

export async function createPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const existing = await Policy.findOne({ code: req.body.code });
    if (existing) {
      next(new AppError(409, 'POLICY_CODE_EXISTS', `Policy with code ${req.body.code} already exists`));
      return;
    }

    const policy = await Policy.create({
      ...req.body,
      isDefault: false,
      createdBy: req.user!._id,
      updatedBy: req.user!._id,
    });

    await recordAuditLog({
      req,
      action: 'POLICY_CREATE',
      resourceType: 'Policy',
      resourceId: String(policy._id),
      details: { code: policy.code, severity: policy.severity, category: policy.category },
    });

    res.status(201).json({ policy });
  } catch (err) {
    next(err);
  }
}

export async function updatePolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(idParam)) {
      next(new AppError(400, 'INVALID_ID', 'Invalid policy ID'));
      return;
    }

    const policy = await Policy.findByIdAndUpdate(
      idParam,
      {
        $set: {
          ...req.body,
          updatedBy: req.user!._id,
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!policy) {
      next(new AppError(404, 'POLICY_NOT_FOUND', 'Policy not found'));
      return;
    }

    await recordAuditLog({
      req,
      action: 'POLICY_UPDATE',
      resourceType: 'Policy',
      resourceId: String(policy._id),
      details: { updatedFields: Object.keys(req.body) },
    });

    res.json({ policy });
  } catch (err) {
    next(err);
  }
}

export async function togglePolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(idParam)) {
      next(new AppError(400, 'INVALID_ID', 'Invalid policy ID'));
      return;
    }

    const policy = await Policy.findById(idParam);
    if (!policy) {
      next(new AppError(404, 'POLICY_NOT_FOUND', 'Policy not found'));
      return;
    }

    const nextEnabled = typeof req.body.enabled === 'boolean' ? req.body.enabled : !policy.enabled;
    policy.enabled = nextEnabled;
    policy.updatedBy = req.user!._id;
    await policy.save();

    await recordAuditLog({
      req,
      action: 'POLICY_TOGGLE',
      resourceType: 'Policy',
      resourceId: String(policy._id),
      details: { code: policy.code, enabled: policy.enabled },
    });

    res.json({ policy });
  } catch (err) {
    next(err);
  }
}

export async function deletePolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idParam = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(idParam)) {
      next(new AppError(400, 'INVALID_ID', 'Invalid policy ID'));
      return;
    }

    const policy = await Policy.findByIdAndDelete(idParam);
    if (!policy) {
      next(new AppError(404, 'POLICY_NOT_FOUND', 'Policy not found'));
      return;
    }

    await recordAuditLog({
      req,
      action: 'POLICY_DELETE',
      resourceType: 'Policy',
      resourceId: String(policy._id),
      details: { code: policy.code },
    });

    res.json({ deleted: true, id: String(policy._id) });
  } catch (err) {
    next(err);
  }
}
