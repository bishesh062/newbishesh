import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth.js';
import { authLimiter } from '../../common/middleware/rateLimit.js';
import { validate } from '../../common/middleware/validate.js';
import { ORG_TYPES, PERMISSIONS } from '../../common/permissions.js';
import { serializeUser } from '../users/user.model.js';
import { uploadSingle } from '../files/upload.middleware.js';
import { storeUpload } from '../files/files.service.js';
import { recordAudit } from '../audit/audit.service.js';
import { listAuditLogs } from '../audit/audit.service.js';
import { paginationQuery } from '../../common/validation.js';
import { orgAccess } from './orgAccess.middleware.js';
import * as service from './organizations.service.js';
import * as v from './organizations.validators.js';

export const organizationsRouter = Router();
const P = PERMISSIONS;

/** Public: register a hospital or pharmacy together with its administrator account. */
organizationsRouter.post('/register', authLimiter, validate({ body: v.registerOrganizationSchema }), async (req, res) => {
  const { user, organization } = await service.registerOrganizationWithAccount(req.body);
  res.status(201).json({
    data: {
      user: serializeUser(user),
      organization: service.serializeOrganization(organization),
      message:
        'Organization registered. Verify your email, sign in, complete the profile and upload registration documents, then submit it for verification.',
    },
  });
});

organizationsRouter.use(authenticate);

/** Signed-in user registers an additional organisation they will administer. */
organizationsRouter.post('/', validate({ body: v.createOrganizationSchema }), async (req, res) => {
  const org = await service.createOrganization(req.auth.userId, req.body);
  res.status(201).json({ data: service.serializeOrganization(org) });
});

organizationsRouter.get('/:orgId', validate({ params: v.orgParams }), orgAccess(), async (req, res) => {
  res.json({ data: await service.getOrganizationForMember(req.org, req.membership) });
});

organizationsRouter.patch(
  '/:orgId/profile',
  validate({ params: v.orgParams, body: v.updateOrganizationSchema }),
  orgAccess(P.ORG_PROFILE_MANAGE),
  async (req, res) => {
    const org = await service.updateOrganizationProfile(req.org, req.body);
    await recordAudit(req, { action: 'org.profile.update', resourceType: 'organization', resourceId: org._id, organization: org._id, metadata: { fields: Object.keys(req.body) } });
    res.json({ data: await service.getOrganizationForMember(org, req.membership) });
  },
);

organizationsRouter.patch(
  '/:orgId/hospital-details',
  validate({ params: v.orgParams, body: v.hospitalDetailsSchema }),
  orgAccess(P.HOSPITAL_DEPARTMENTS_MANAGE, { types: [ORG_TYPES.HOSPITAL] }),
  async (req, res) => {
    const org = await service.updateHospitalDetails(req.org, req.body);
    await recordAudit(req, { action: 'hospital.details.update', resourceType: 'organization', resourceId: org._id, organization: org._id, metadata: { fields: Object.keys(req.body) } });
    res.json({ data: await service.getOrganizationForMember(org, req.membership) });
  },
);

organizationsRouter.patch(
  '/:orgId/pharmacy-details',
  validate({ params: v.orgParams, body: v.pharmacyDetailsSchema }),
  orgAccess(P.ORG_PROFILE_MANAGE, { types: [ORG_TYPES.PHARMACY] }),
  async (req, res) => {
    const org = await service.updatePharmacyDetails(req.org, req.body);
    await recordAudit(req, { action: 'pharmacy.details.update', resourceType: 'organization', resourceId: org._id, organization: org._id, metadata: { fields: Object.keys(req.body) } });
    res.json({ data: await service.getOrganizationForMember(org, req.membership) });
  },
);

organizationsRouter.post(
  '/:orgId/documents',
  validate({ params: v.orgParams }),
  orgAccess(P.ORG_PROFILE_MANAGE),
  uploadSingle('file', { kinds: ['pdf', 'image'] }),
  async (req, res) => {
    const file = await storeUpload(req.file, { owner: req.auth.userId, purpose: 'organization_document', organization: req.org._id });
    const doc = await service.addVerificationDocument(req.org, file);
    await recordAudit(req, { action: 'org.document.upload', resourceType: 'file', resourceId: file._id, organization: req.org._id });
    res.status(201).json({ data: doc });
  },
);

organizationsRouter.delete(
  '/:orgId/documents/:fileId',
  validate({ params: v.orgFileParams }),
  orgAccess(P.ORG_PROFILE_MANAGE),
  async (req, res) => {
    await service.removeVerificationDocument(req.org, req.params.fileId);
    await recordAudit(req, { action: 'org.document.delete', resourceType: 'file', resourceId: req.params.fileId, organization: req.org._id });
    res.status(204).end();
  },
);

organizationsRouter.post(
  '/:orgId/logo',
  validate({ params: v.orgParams }),
  orgAccess(P.ORG_PROFILE_MANAGE),
  uploadSingle('file', { kinds: ['image'] }),
  async (req, res) => {
    const file = await storeUpload(req.file, { owner: req.auth.userId, purpose: 'public_image', organization: req.org._id });
    const org = await service.setLogo(req.org, file);
    res.status(201).json({ data: await service.getOrganizationForMember(org, req.membership) });
  },
);

organizationsRouter.post(
  '/:orgId/submit-verification',
  validate({ params: v.orgParams }),
  orgAccess(P.ORG_PROFILE_MANAGE),
  async (req, res) => {
    const org = await service.submitForVerification(req.org);
    await recordAudit(req, { action: 'org.verification.submit', resourceType: 'organization', resourceId: org._id, organization: org._id });
    res.json({ data: await service.getOrganizationForMember(org, req.membership) });
  },
);

// ----- Staff -----

organizationsRouter.get('/:orgId/staff', validate({ params: v.orgParams }), orgAccess(P.ORG_STAFF_MANAGE), async (req, res) => {
  res.json({ data: await service.listStaff(req.org) });
});

organizationsRouter.post(
  '/:orgId/staff/invitations',
  validate({ params: v.orgParams, body: v.inviteStaffSchema }),
  orgAccess(P.ORG_STAFF_MANAGE),
  async (req, res) => {
    const invite = await service.inviteStaff(req.org, req.auth.userId, req.body);
    await recordAudit(req, { action: 'org.staff.invite', resourceType: 'membership', resourceId: invite.id, organization: req.org._id, metadata: { email: req.body.email, role: req.body.role } });
    res.status(201).json({ data: invite });
  },
);

organizationsRouter.patch(
  '/:orgId/staff/:membershipId',
  validate({ params: v.orgMemberParams, body: v.updateStaffSchema }),
  orgAccess(P.ORG_STAFF_MANAGE),
  async (req, res) => {
    const updated = await service.updateStaff(req.org, req.params.membershipId, req.body);
    await recordAudit(req, { action: 'org.staff.update', resourceType: 'membership', resourceId: updated.id, organization: req.org._id, metadata: { role: updated.role, permissions: updated.permissions } });
    res.json({ data: updated });
  },
);

organizationsRouter.delete(
  '/:orgId/staff/:membershipId',
  validate({ params: v.orgMemberParams }),
  orgAccess(P.ORG_STAFF_MANAGE),
  async (req, res) => {
    await service.removeStaff(req.org, req.params.membershipId, req.auth.userId);
    await recordAudit(req, { action: 'org.staff.remove', resourceType: 'membership', resourceId: req.params.membershipId, organization: req.org._id });
    res.status(204).end();
  },
);

organizationsRouter.post('/:orgId/leave', validate({ params: v.orgParams }), orgAccess(), async (req, res) => {
  await service.leaveOrganization(req.org, req.membership);
  res.status(204).end();
});

organizationsRouter.get(
  '/:orgId/audit-logs',
  validate({ params: v.orgParams, query: paginationQuery }),
  orgAccess(P.ORG_AUDIT_VIEW),
  async (req, res) => {
    const { items, meta } = await listAuditLogs({ organization: req.org._id }, req.query);
    res.json({ data: items, meta });
  },
);

// ----- Invitations addressed to the signed-in user -----

export const membershipsRouter = Router();
membershipsRouter.use(authenticate);

membershipsRouter.get('/invitations', async (req, res) => {
  res.json({ data: await service.listMyInvitations(req.auth.user) });
});

membershipsRouter.post('/:membershipId/accept', validate({ params: v.membershipParams }), async (req, res) => {
  const result = await service.acceptInvitation(req.auth.user, req.params.membershipId);
  await recordAudit(req, { action: 'org.invitation.accept', resourceType: 'membership', resourceId: req.params.membershipId, organization: result.organizationId });
  res.json({ data: result });
});

membershipsRouter.post('/:membershipId/decline', validate({ params: v.membershipParams }), async (req, res) => {
  await service.declineInvitation(req.auth.user, req.params.membershipId);
  res.status(204).end();
});
