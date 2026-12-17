/**
 * /api/announcements        — active announcements for the viewer (visitors see "everyone" only)
 * /api/admin/announcements  — administrator management (mounted by the admin router)
 */
import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { isoDateTime, objectId, paginationQuery, requiredText } from '../../common/validation.js';
import { recordAudit } from '../audit/audit.service.js';
import { AUDIENCE_KEYS, SEVERITY_KEYS } from './announcement.model.js';
import * as service from './announcements.service.js';

export const announcementsRouter = Router();

announcementsRouter.get('/', optionalAuth, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await service.activeFor(req.auth) });
});

const optionalDateTime = z.union([z.literal('').transform(() => undefined), z.null().transform(() => undefined), isoDateTime]).optional();
const announcementSchema = z
  .object({
    title: requiredText(120, 'Title'),
    body: requiredText(2000, 'Message'),
    audience: z.enum(AUDIENCE_KEYS),
    severity: z.enum(SEVERITY_KEYS).default('info'),
    startsAt: optionalDateTime,
    endsAt: optionalDateTime,
  })
  .refine((a) => !a.startsAt || !a.endsAt || a.endsAt > a.startsAt, { path: ['endsAt'], message: 'The end must be after the start.' });

const idParams = z.object({ id: objectId });

export const announcementsAdminRouter = Router();

const audit = (req, action, a, metadata = {}) =>
  recordAudit(req, { action: `admin.announcement.${action}`, resourceType: 'announcement', resourceId: a._id, metadata: { audience: a.audience, ...metadata } });

announcementsAdminRouter.get(
  '/',
  validate({ query: paginationQuery.extend({ status: z.enum(['draft', 'published', 'archived']).optional(), q: z.string().trim().max(80).optional() }) }),
  async (req, res) => {
    const { items, meta } = await service.adminList(req.query);
    res.json({ data: items, meta });
  },
);

announcementsAdminRouter.post('/', validate({ body: announcementSchema }), async (req, res) => {
  const a = await service.create(req.auth.userId, req.body);
  await audit(req, 'create', a);
  res.status(201).json({ data: service.serializeAnnouncement(a, { admin: true }) });
});

announcementsAdminRouter.put('/:id', validate({ params: idParams, body: announcementSchema }), async (req, res) => {
  const a = await service.update(req.auth.userId, req.params.id, req.body);
  await audit(req, 'update', a);
  res.json({ data: service.serializeAnnouncement(a, { admin: true }) });
});

announcementsAdminRouter.post('/:id/publish', validate({ params: idParams, body: z.object({ notifyUsers: z.boolean().default(false) }) }), async (req, res) => {
  const a = await service.publish(req.auth.userId, req.params.id, req.body);
  await audit(req, 'publish', a, { notifyUsers: req.body.notifyUsers });
  res.json({ data: service.serializeAnnouncement(a, { admin: true }) });
});

announcementsAdminRouter.post('/:id/archive', validate({ params: idParams }), async (req, res) => {
  const a = await service.archive(req.auth.userId, req.params.id);
  await audit(req, 'archive', a);
  res.json({ data: service.serializeAnnouncement(a, { admin: true }) });
});

announcementsAdminRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  const a = await service.remove(req.params.id);
  await audit(req, 'delete', a);
  res.status(204).end();
});
