import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { objectId, paginationQuery, requiredText, text } from '../../common/validation.js';
import { ALL_ORG_TYPES, ALL_ROLES, ALL_VERIFICATION_STATUSES, ROLES } from '../../common/permissions.js';
import { listAuditLogs, recordAudit } from '../audit/audit.service.js';
import * as service from './admin.service.js';
import * as symptoms from '../symptoms/symptoms.service.js';
import { reviewSchema } from '../symptoms/symptoms.validators.js';
import { emergencyAdminRouter } from '../emergency/emergency.routes.js';
import { medicinesAdminRouter } from '../medicines/medicines.routes.js';
import { contentAdminRouter } from '../content/content.routes.js';
import { siteAdminRouter } from '../site/site.routes.js';
import { specializationsAdminRouter } from '../specializations/specializations.routes.js';
import { announcementsAdminRouter } from '../announcements/announcements.routes.js';
import * as system from './system.service.js';
import { adminReset as resetUserMfa } from '../auth/mfa.service.js';

export const adminRouter = Router();
adminRouter.use(authenticate, requireRole(ROLES.SUPER_ADMIN));

const decisionSchema = z.object({ decision: z.enum(['verify', 'reject', 'suspend', 'reinstate']), notes: text(1000).optional() });

adminRouter.get('/stats', async (req, res) => {
  res.json({ data: await service.platformStats() });
});

adminRouter.get(
  '/verifications',
  validate({ query: paginationQuery.extend({ type: z.enum(['practitioner', 'organization', 'hospital', 'pharmacy']).default('practitioner'), status: z.enum(ALL_VERIFICATION_STATUSES).default('pending') }) }),
  async (req, res) => {
    const { items, meta } = await service.listVerificationQueue(req.query);
    res.json({ data: items, meta });
  },
);

adminRouter.get('/verifications/practitioners/:id', validate({ params: z.object({ id: objectId }) }), async (req, res) => {
  const data = await service.getPractitionerForReview(req.params.id);
  await recordAudit(req, { action: 'admin.practitioner.review', resourceType: 'practitioner', resourceId: req.params.id });
  res.json({ data });
});

adminRouter.get('/verifications/organizations/:id', validate({ params: z.object({ id: objectId }) }), async (req, res) => {
  const data = await service.getOrganizationForReview(req.params.id);
  await recordAudit(req, { action: 'admin.organization.review', resourceType: 'organization', resourceId: req.params.id, organization: req.params.id });
  res.json({ data });
});

adminRouter.post('/verifications/practitioners/:id/decision', validate({ params: z.object({ id: objectId }), body: decisionSchema }), async (req, res) => {
  const data = await service.decidePractitioner(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: `admin.practitioner.${req.body.decision}`, resourceType: 'practitioner', resourceId: req.params.id, metadata: { notes: req.body.notes } });
  res.json({ data });
});

adminRouter.post('/verifications/organizations/:id/decision', validate({ params: z.object({ id: objectId }), body: decisionSchema }), async (req, res) => {
  const data = await service.decideOrganization(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: `admin.organization.${req.body.decision}`, resourceType: 'organization', resourceId: req.params.id, organization: req.params.id, metadata: { notes: req.body.notes } });
  res.json({ data });
});

adminRouter.post(
  '/users/:id/mfa-reset',
  validate({ params: z.object({ id: objectId }), body: z.object({ reason: requiredText(500, 'Reason') }) }),
  async (req, res) => {
    const data = await resetUserMfa(req.params.id);
    await recordAudit(req, { action: 'admin.user.mfa_reset', resourceType: 'user', resourceId: req.params.id, metadata: { reason: req.body.reason } });
    res.json({ data });
  },
);

adminRouter.get(
  '/users',
  validate({ query: paginationQuery.extend({ q: z.string().trim().max(80).optional(), role: z.enum(ALL_ROLES).optional(), status: z.enum(['active', 'suspended', 'deactivated']).optional() }) }),
  async (req, res) => {
    const { items, meta } = await service.listUsers(req.query);
    res.json({ data: items, meta });
  },
);

adminRouter.patch(
  '/users/:id/status',
  validate({ params: z.object({ id: objectId }), body: z.object({ status: z.enum(['active', 'suspended', 'deactivated']), reason: text(500).optional() }) }),
  async (req, res) => {
    const data = await service.setUserStatus(req.auth.userId, req.params.id, req.body);
    await recordAudit(req, { action: `admin.user.${req.body.status}`, resourceType: 'user', resourceId: req.params.id, metadata: { reason: req.body.reason } });
    res.json({ data });
  },
);

adminRouter.get(
  '/organizations',
  validate({ query: paginationQuery.extend({ type: z.enum(ALL_ORG_TYPES).optional(), status: z.enum(ALL_VERIFICATION_STATUSES).optional(), q: z.string().trim().max(80).optional() }) }),
  async (req, res) => {
    const { items, meta } = await service.listOrganizations(req.query);
    res.json({ data: items, meta });
  },
);

adminRouter.get(
  '/audit-logs',
  validate({ query: paginationQuery.extend({ action: z.string().trim().max(80).optional(), actor: objectId.optional(), resourceType: z.string().trim().max(40).optional() }) }),
  async (req, res) => {
    const filter = {};
    if (req.query.action) filter.action = { $regex: `^${req.query.action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` };
    if (req.query.actor) filter.actor = req.query.actor;
    if (req.query.resourceType) filter.resourceType = req.query.resourceType;
    const { items, meta } = await listAuditLogs(filter, req.query);
    res.json({ data: items, meta });
  },
);

adminRouter.get('/symptom-rules', async (req, res) => {
  res.json({ data: await symptoms.getRulesForAdmin() });
});

/** Records a licensed clinician's review of the current rule-set version. */
adminRouter.post('/symptom-rules/reviews', validate({ body: reviewSchema }), async (req, res) => {
  const review = await symptoms.recordReview(req.auth.userId, req.body);
  await recordAudit(req, {
    action: 'admin.symptom_rules.review',
    resourceType: 'symptom_ruleset',
    resourceId: review._id,
    metadata: { version: review.version, outcome: review.outcome, reviewerName: review.reviewerName, reviewerRegistration: review.reviewerRegistration },
  });
  res.status(201).json({ data: await symptoms.getRulesForAdmin() });
});

// ----- System status -----

adminRouter.get('/system', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await system.systemStatus() });
});

adminRouter.post('/system/test-email', async (req, res) => {
  const data = await system.sendTestEmail(req.auth.user);
  await recordAudit(req, { action: 'admin.system.test_email', resourceType: 'job', resourceId: data.jobId, metadata: { provider: data.provider } });
  res.status(202).json({ data });
});

adminRouter.get('/system/jobs/:id', validate({ params: z.object({ id: objectId }) }), async (req, res) => {
  res.json({ data: await system.getJob(req.params.id) });
});

adminRouter.post('/system/jobs/:id/retry', validate({ params: z.object({ id: objectId }) }), async (req, res) => {
  const data = await system.retryJob(req.params.id);
  await recordAudit(req, { action: 'admin.system.retry_job', resourceType: 'job', resourceId: req.params.id, metadata: { type: data.type } });
  res.json({ data });
});

adminRouter.use('/emergency-contacts', emergencyAdminRouter);
adminRouter.use('/medicines', medicinesAdminRouter);
adminRouter.use('/content', contentAdminRouter);
adminRouter.use('/site', siteAdminRouter);
adminRouter.use('/specializations', specializationsAdminRouter);
adminRouter.use('/announcements', announcementsAdminRouter);
