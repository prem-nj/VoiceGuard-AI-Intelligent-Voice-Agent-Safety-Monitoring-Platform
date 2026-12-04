import { Request } from 'express';
import { AuditLog } from '../models/index.ts';
import { logger } from '../utils/logger.ts';

export interface AuditEventInput {
  req?: Request;
  actorId?: string;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  details?: Record<string, unknown>;
}

export async function recordAuditLog(input: AuditEventInput): Promise<void> {
  try {
    await AuditLog.create({
      actorId: input.actorId || input.req?.user?._id,
      actorEmail: input.actorEmail || input.req?.user?.email,
      actorRole: input.actorRole || input.req?.user?.role,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      details: input.details,
      requestId: input.req?.requestId,
      ipAddress: input.req?.ip,
    });
  } catch (err) {
    logger.warn('Failed to write audit log', {
      action: input.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
