/**
 * Writes audit entries. Failures are logged but never break the user's request — except that
 * callers performing a sensitive read should `await` this so the entry exists before data is
 * returned.
 */
import { AuditLog } from './auditLog.model.js';
import { logger } from '../../config/logger.js';
import { paginate } from '../../common/utils/pagination.js';

export async function recordAudit(req, entry) {
  try {
    await AuditLog.create({
      actor: req?.auth?.userId,
      actorRoles: req?.auth?.roles,
      ip: req?.ip,
      userAgent: req?.get?.('user-agent')?.slice(0, 300),
      requestId: req?.id,
      ...entry,
      resourceId: entry.resourceId != null ? String(entry.resourceId) : undefined,
    });
  } catch (err) {
    logger.error({ err, entry }, 'Failed to write audit log');
  }
}

export async function listAuditLogs(filter, pagination) {
  const { items, meta } = await paginate(AuditLog, filter, {
    ...pagination,
    populate: { path: 'actor', select: 'name email' },
  });
  return {
    items: items.map((e) => ({
      id: String(e._id),
      action: e.action,
      resourceType: e.resourceType,
      resourceId: e.resourceId ?? null,
      outcome: e.outcome,
      actor: e.actor ? { id: String(e.actor._id), name: e.actor.name, email: e.actor.email } : null,
      actorRoles: e.actorRoles,
      organization: e.organization ? String(e.organization) : null,
      subjectPatient: e.subjectPatient ? String(e.subjectPatient) : null,
      metadata: e.metadata ?? null,
      ip: e.ip ?? null,
      createdAt: e.createdAt,
    })),
    meta,
  };
}
