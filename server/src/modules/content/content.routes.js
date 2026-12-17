/**
 * /api/health-content       — published health information (no sign-in needed)
 * /api/admin/content        — drafting, clinician review, publishing and versions (Super Admin;
 *                             mounted by the admin router, which applies authentication)
 */
import { Router } from 'express';
import { validate } from '../../common/middleware/validate.js';
import { recordAudit } from '../audit/audit.service.js';
import * as service from './content.service.js';
import * as v from './content.validators.js';

export const healthContentRouter = Router();

healthContentRouter.get('/', validate({ query: v.publicListQuery }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  const { items, meta } = await service.listPublished(req.query);
  res.json({ data: items, meta });
});

healthContentRouter.get('/topics', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: await service.topicsWithCounts() });
});

healthContentRouter.get('/:slug', validate({ params: v.slugParams }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: await service.getPublished(req.params.slug) });
});

export const contentAdminRouter = Router();

const audit = (req, action, a, metadata = {}) =>
  recordAudit(req, { action: `admin.content.${action}`, resourceType: 'health_article', resourceId: a._id, metadata: { slug: a.slug, version: a.version, ...metadata } });

contentAdminRouter.get('/', validate({ query: v.adminListQuery }), async (req, res) => {
  const { items, meta } = await service.adminList(req.query);
  res.json({ data: items, meta });
});

contentAdminRouter.post('/', validate({ body: v.articleSchema }), async (req, res) => {
  const a = await service.createDraft(req.auth.userId, req.body);
  await audit(req, 'create', a);
  res.status(201).json({ data: await service.adminGet(a._id) });
});

contentAdminRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.adminGet(req.params.id) });
});

contentAdminRouter.put('/:id', validate({ params: v.idParams, body: v.articleSchema }), async (req, res) => {
  const a = await service.updateDraft(req.auth.userId, req.params.id, req.body);
  await audit(req, 'update', a);
  res.json({ data: await service.adminGet(a._id) });
});

contentAdminRouter.post('/:id/review', validate({ params: v.idParams, body: v.reviewSchema }), async (req, res) => {
  const a = await service.recordReview(req.auth.userId, req.params.id, req.body);
  await audit(req, 'review', a, { outcome: req.body.outcome, reviewerName: req.body.reviewerName, reviewerRegistration: req.body.reviewerRegistration });
  res.json({ data: await service.adminGet(a._id) });
});

contentAdminRouter.post('/:id/publish', validate({ params: v.idParams, body: v.publishSchema }), async (req, res) => {
  const { published, previousVersionId } = await service.publish(req.auth.userId, req.params.id);
  await audit(req, 'publish', published, { previousVersionId });
  res.json({ data: await service.adminGet(published._id) });
});

contentAdminRouter.post('/:id/revise', validate({ params: v.idParams }), async (req, res) => {
  const a = await service.revise(req.auth.userId, req.params.id);
  await audit(req, 'revise', a, { fromVersionId: req.params.id });
  res.status(201).json({ data: await service.adminGet(a._id) });
});

contentAdminRouter.post('/:id/archive', validate({ params: v.idParams, body: v.archiveSchema }), async (req, res) => {
  const a = await service.archive(req.auth.userId, req.params.id, req.body);
  await audit(req, 'archive', a, { reason: req.body.reason });
  res.json({ data: await service.adminGet(a._id) });
});

contentAdminRouter.post('/:id/verified', validate({ params: v.idParams, body: v.verifiedSchema }), async (req, res) => {
  const a = await service.markVerified(req.auth.userId, req.params.id, req.body);
  await audit(req, 'verified', a, { verifiedOn: req.body.verifiedOn.toISOString().slice(0, 10) });
  res.json({ data: await service.adminGet(a._id) });
});

contentAdminRouter.delete('/:id', validate({ params: v.idParams }), async (req, res) => {
  const a = await service.deleteDraft(req.params.id);
  await audit(req, 'delete_draft', a);
  res.status(204).end();
});
