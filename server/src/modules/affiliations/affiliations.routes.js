import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../common/middleware/validate.js';
import { objectId, text } from '../../common/validation.js';
import { ORG_TYPES, PERMISSIONS } from '../../common/permissions.js';
import { orgAccess } from '../organizations/orgAccess.middleware.js';
import { recordAudit } from '../audit/audit.service.js';
import * as service from './affiliations.service.js';

/** Mounted at /api/organizations/:orgId/affiliations (hospital side). */
export const orgAffiliationsRouter = Router({ mergeParams: true });
const hospitalAccess = orgAccess(PERMISSIONS.HOSPITAL_AFFILIATIONS_MANAGE, { types: [ORG_TYPES.HOSPITAL] });

orgAffiliationsRouter.get(
  '/',
  validate({ query: z.object({ status: z.enum(['invited', 'requested', 'active', 'declined', 'ended']).optional() }) }),
  hospitalAccess,
  async (req, res) => {
    res.json({ data: await service.listForOrganization(req.org, req.query) });
  },
);

orgAffiliationsRouter.post(
  '/',
  validate({ body: z.object({ practitionerProfileId: objectId, department: text(120).optional(), title: text(80).optional(), message: text(500).optional() }) }),
  hospitalAccess,
  async (req, res) => {
    const aff = await service.inviteDoctor(req.org, req.auth.userId, req.body);
    await recordAudit(req, { action: 'hospital.affiliation.invite', resourceType: 'affiliation', resourceId: aff.id, organization: req.org._id });
    res.status(201).json({ data: aff });
  },
);

orgAffiliationsRouter.post(
  '/:affiliationId/:action',
  validate({ params: z.object({ orgId: objectId, affiliationId: objectId, action: z.enum(['accept', 'decline', 'end']) }) }),
  hospitalAccess,
  async (req, res) => {
    const aff = await service.respondAsOrganization(req.org, req.auth.userId, req.params.affiliationId, req.params.action);
    await recordAudit(req, { action: `hospital.affiliation.${req.params.action}`, resourceType: 'affiliation', resourceId: aff.id, organization: req.org._id });
    res.json({ data: aff });
  },
);
