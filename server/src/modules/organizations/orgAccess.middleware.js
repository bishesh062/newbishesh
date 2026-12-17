/**
 * Organisation-scoped access control (tenant isolation).
 *
 * Every route under /api/organizations/:orgId/... runs `orgAccess(...)`, which:
 *   1. finds the caller's *active* membership in exactly that organisation,
 *   2. checks the organisation type when the route is type-specific (pharmacy inventory...),
 *   3. checks the required permission,
 *   4. exposes req.org and req.membership to the handler.
 * Handlers must then always filter their queries by req.org._id — never by an id from the body.
 */
import mongoose from 'mongoose';
import { errors } from '../../common/errors.js';
import { Membership } from './membership.model.js';
import { Organization } from './organization.model.js';
import { effectivePermissions } from '../users/users.service.js';
import { recordAudit } from '../audit/audit.service.js';

export function orgAccess(permission, { types } = {}) {
  const middleware = async (req, res, next) => {
    const { orgId } = req.params;
    if (!mongoose.isValidObjectId(orgId)) throw errors.notFound('Organization');

    const [membership, org] = await Promise.all([
      Membership.findOne({ user: req.auth.userId, organization: orgId, status: 'active' }).lean(),
      Organization.findById(orgId).lean(),
    ]);
    if (!org) throw errors.notFound('Organization');
    if (!membership) {
      await recordAudit(req, {
        action: 'org.access.denied',
        resourceType: 'organization',
        resourceId: orgId,
        organization: orgId,
        outcome: 'denied',
      });
      throw errors.forbidden('You are not a member of this organization', 'NOT_A_MEMBER');
    }
    if (types && !types.includes(org.type)) {
      throw errors.forbidden(`This feature is only available to ${types.join(' / ')} organizations`, 'WRONG_ORG_TYPE');
    }
    if (org.verificationStatus === 'suspended' && req.method !== 'GET') {
      throw errors.forbidden('This organization is suspended. Contact the platform administrator.', 'ORG_SUSPENDED');
    }

    const permissions = effectivePermissions(membership, org.type);
    if (permission && !permissions.includes(permission)) {
      throw errors.forbidden('Your role in this organization does not allow this action', 'ORG_PERMISSION_REQUIRED');
    }

    req.org = org;
    req.membership = { ...membership, permissions };
    next();
  };
  middleware.openapi = { orgPermission: permission ?? null, orgTypes: types ?? null };
  return middleware;
}

/** Use after orgAccess for operations only allowed once the platform has verified the organisation. */
export function requireVerifiedOrg(req, res, next) {
  if (req.org?.verificationStatus !== 'verified') {
    return next(errors.forbidden('This feature is available after the organization is verified', 'ORG_NOT_VERIFIED'));
  }
  return next();
}
