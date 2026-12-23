/**
 * /api/site             — published site pages and contact settings (no sign-in needed)
 * /api/admin/site       — editing, publishing, versions and legal review (Super Admin; mounted by
 *                         the admin router, which applies authentication)
 */
import { Router } from 'express';
import { validate } from '../../common/middleware/validate.js';
import { recordAudit } from '../audit/audit.service.js';
import * as service from './site.service.js';
import * as v from './site.validators.js';

export const siteRouter = Router();

siteRouter.get('/settings', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  const { contactEmail, contactNote } = await service.getSettings();
  res.json({ data: { contactEmail, contactNote } });
});

siteRouter.get('/pages/:slug', validate({ params: v.slugParams }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: await service.getPublished(req.params.slug) });
});

export const siteAdminRouter = Router();

const audit = (req, action, metadata) => recordAudit(req, { action: `admin.site.${action}`, resourceType: 'site_page', resourceId: req.params.slug ?? 'settings', metadata });

siteAdminRouter.get('/pages', async (req, res) => {
  res.json({ data: await service.adminList() });
});

siteAdminRouter.get('/pages/:slug', validate({ params: v.slugParams }), async (req, res) => {
  res.json({ data: await service.adminGet(req.params.slug) });
});

siteAdminRouter.get('/pages/:slug/versions/:version', validate({ params: v.revisionParams }), async (req, res) => {
  res.json({ data: await service.getRevision(req.params.slug, req.params.version) });
});

siteAdminRouter.put('/pages/:slug/draft', validate({ params: v.slugParams, body: v.draftSchema }), async (req, res) => {
  await service.saveDraft(req.auth.userId, req.params.slug, req.body);
  await audit(req, 'draft_save');
  res.json({ data: await service.adminGet(req.params.slug) });
});

siteAdminRouter.delete('/pages/:slug/draft', validate({ params: v.slugParams }), async (req, res) => {
  await service.discardDraft(req.params.slug);
  await audit(req, 'draft_discard');
  res.json({ data: await service.adminGet(req.params.slug) });
});

siteAdminRouter.post('/pages/:slug/publish', validate({ params: v.slugParams, body: v.publishSchema }), async (req, res) => {
  const page = await service.publish(req.auth.userId, req.params.slug, req.body);
  await audit(req, 'publish', { version: page.published.version });
  res.json({ data: await service.adminGet(req.params.slug) });
});

siteAdminRouter.post('/pages/:slug/legal-review', validate({ params: v.slugParams, body: v.legalReviewSchema }), async (req, res) => {
  const page = await service.recordLegalReview(req.auth.userId, req.params.slug, req.body);
  await audit(req, 'legal_review', { version: page.legalReview.version, reviewerName: req.body.reviewerName });
  res.json({ data: await service.adminGet(req.params.slug) });
});

siteAdminRouter.get('/settings', async (req, res) => {
  res.json({ data: await service.getSettings() });
});

siteAdminRouter.put('/settings', validate({ body: v.settingsSchema }), async (req, res) => {
  const settings = await service.updateSettings(req.auth.userId, req.body);
  await audit(req, 'settings_update', { contactEmailSet: Boolean(settings.contactEmail) });
  res.json({ data: settings });
});
