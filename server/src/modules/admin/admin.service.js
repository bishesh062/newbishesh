/**
 * Platform administration: verification decisions, user and organization management, stats.
 * Administrators never receive patient medical records through these functions.
 */
import mongoose from 'mongoose';
import { errors } from '../../common/errors.js';
import { ROLES, VERIFICATION_STATUS } from '../../common/permissions.js';
import { escapeRegex, paginate } from '../../common/utils/pagination.js';
import { EVENTS, emitEventAndWait } from '../../common/events.js';
import { User, serializeUser } from '../users/user.model.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { Organization } from '../organizations/organization.model.js';
import { Membership } from '../organizations/membership.model.js';
import { FileObject } from '../files/fileObject.model.js';
import { serializePractitionerPrivate } from '../practitioners/practitioners.service.js';
import { detailsModelFor, serializeOrganization } from '../organizations/organizations.service.js';
import { revokeAllSessions } from '../auth/auth.service.js';
import { notify, notifyMany } from '../notifications/notifications.service.js';

const TRANSITIONS = {
  verify: { from: [VERIFICATION_STATUS.PENDING], to: VERIFICATION_STATUS.VERIFIED, notesRequired: false },
  reject: { from: [VERIFICATION_STATUS.PENDING], to: VERIFICATION_STATUS.REJECTED, notesRequired: true },
  suspend: { from: [VERIFICATION_STATUS.VERIFIED, VERIFICATION_STATUS.PENDING], to: VERIFICATION_STATUS.SUSPENDED, notesRequired: true },
  reinstate: { from: [VERIFICATION_STATUS.SUSPENDED], to: VERIFICATION_STATUS.VERIFIED, notesRequired: false },
};

function checkTransition(current, decision, notes) {
  const rule = TRANSITIONS[decision];
  if (!rule.from.includes(current)) throw errors.invalidState(`Cannot ${decision} a record that is "${current}".`);
  if (rule.notesRequired && !notes) throw errors.validation([{ path: 'notes', message: 'Explain the reason — the applicant will see this note' }]);
  return rule.to;
}

const DECISION_TEXT = {
  verified: 'has been verified',
  rejected: 'was not approved — please review the administrator’s note',
  suspended: 'has been suspended',
};

// ----- Verification queue -----

export async function listVerificationQueue({ type, status, page, limit }) {
  if (type === 'practitioner') {
    const { items, meta } = await paginate(PractitionerProfile, { verificationStatus: status }, { page, limit, sort: { submittedAt: 1, createdAt: 1 }, populate: { path: 'user', select: 'name email emailVerified' } });
    return {
      items: items.map((p) => ({
        id: String(p._id),
        type: 'practitioner',
        name: p.displayName,
        subtitle: `${p.specialization} · ${p.licenseCouncil} ${p.licenseNumber}`,
        email: p.user?.email ?? null,
        status: p.verificationStatus,
        submittedAt: p.submittedAt ?? null,
        documentCount: p.credentialDocuments?.length ?? 0,
        isDemoData: Boolean(p.isSeedData),
      })),
      meta,
    };
  }
  const filter = { verificationStatus: status };
  if (type === 'hospital' || type === 'pharmacy') filter.type = type;
  const { items, meta } = await paginate(Organization, filter, { page, limit, sort: { submittedAt: 1, createdAt: 1 } });
  return {
    items: items.map((o) => ({
      id: String(o._id),
      type: o.type,
      name: o.name,
      subtitle: `${o.address?.municipality ?? ''}, ${o.address?.district ?? ''} · Reg. ${o.registrationNumber}`,
      email: o.contact?.email ?? null,
      status: o.verificationStatus,
      submittedAt: o.submittedAt ?? null,
      documentCount: o.verificationDocuments?.length ?? 0,
      isDemoData: Boolean(o.isSeedData),
    })),
    meta,
  };
}

export async function getPractitionerForReview(id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Doctor');
  const profile = await PractitionerProfile.findById(id).lean();
  if (!profile) throw errors.notFound('Doctor');
  const user = await User.findById(profile.user).lean();
  const duplicates = await PractitionerProfile.find({ _id: { $ne: profile._id }, licenseNumber: profile.licenseNumber, licenseCouncil: profile.licenseCouncil })
    .select('displayName verificationStatus')
    .lean();
  return {
    ...(await serializePractitionerPrivate(profile)),
    account: serializeUser(user),
    duplicateLicenseProfiles: duplicates.map((d) => ({ id: String(d._id), displayName: d.displayName, verificationStatus: d.verificationStatus })),
  };
}

export async function getOrganizationForReview(id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Organization');
  const org = await Organization.findById(id).lean();
  if (!org) throw errors.notFound('Organization');
  const [details, documents, members] = await Promise.all([
    detailsModelFor(org.type).findOne({ organization: org._id }).lean(),
    FileObject.find({ _id: { $in: org.verificationDocuments ?? [] }, deletedAt: null }).lean(),
    Membership.find({ organization: org._id, status: 'active' }).populate('user', 'name email phone emailVerified').lean(),
  ]);
  return {
    ...serializeOrganization(org, { details, documents }),
    members: members.map((m) => ({ id: String(m._id), role: m.role, isOwner: m.isOwner, user: m.user ? { name: m.user.name, email: m.user.email, phone: m.user.phone, emailVerified: m.user.emailVerified } : null })),
  };
}

export async function decidePractitioner(adminId, id, { decision, notes }) {
  const profile = await PractitionerProfile.findById(id);
  if (!profile) throw errors.notFound('Doctor');
  const to = checkTransition(profile.verificationStatus, decision, notes);
  if (to === VERIFICATION_STATUS.VERIFIED) {
    const clash = await PractitionerProfile.exists({ _id: { $ne: profile._id }, licenseNumber: profile.licenseNumber, licenseCouncil: profile.licenseCouncil, verificationStatus: VERIFICATION_STATUS.VERIFIED });
    if (clash) throw errors.conflict('Another verified profile already uses this registration number.', 'LICENSE_ALREADY_VERIFIED');
    profile.verifiedAt = new Date();
    profile.verifiedBy = adminId;
  }
  profile.verificationStatus = to;
  profile.verificationNotes = notes;
  await profile.save();
  await notify(profile.user, {
    category: 'account',
    type: `practitioner.${to}`,
    title: `Your doctor profile ${DECISION_TEXT[to]}`,
    body: notes ? `Administrator note: ${notes}` : undefined,
    link: '/doctor/profile',
  });
  return getPractitionerForReview(id);
}

export async function decideOrganization(adminId, id, { decision, notes }) {
  const org = await Organization.findById(id);
  if (!org) throw errors.notFound('Organization');
  const to = checkTransition(org.verificationStatus, decision, notes);
  if (to === VERIFICATION_STATUS.VERIFIED) {
    org.verifiedAt = new Date();
    org.verifiedBy = adminId;
  }
  org.verificationStatus = to;
  org.verificationNotes = notes;
  await org.save();
  await emitEventAndWait(EVENTS.ORGANIZATION_UPDATED, org.toObject());
  const admins = await Membership.find({ organization: org._id, status: 'active', role: 'org_admin' }).select('user').lean();
  await notifyMany(admins.map((m) => m.user), {
    category: 'organization',
    type: `organization.${to}`,
    title: `${org.name} ${DECISION_TEXT[to]}`,
    body: notes ? `Administrator note: ${notes}` : undefined,
    link: `/org/${org._id}`,
  });
  return getOrganizationForReview(id);
}

// ----- Users and organizations -----

export async function listUsers({ q, role, status, page, limit }) {
  const filter = {};
  if (role) filter.roles = role;
  if (status) filter.status = status;
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: re }, { email: re }, { phone: re }];
  }
  const { items, meta } = await paginate(User, filter, { page, limit });
  const ids = items.map((u) => u._id);
  const memberships = await Membership.aggregate([{ $match: { user: { $in: ids }, status: 'active' } }, { $group: { _id: '$user', count: { $sum: 1 } } }]);
  const counts = new Map(memberships.map((m) => [String(m._id), m.count]));
  return { items: items.map((u) => ({ ...serializeUser(u), organizationCount: counts.get(String(u._id)) ?? 0, isDemoData: Boolean(u.isSeedData) })), meta };
}

export async function setUserStatus(adminId, userId, { status, reason }) {
  if (String(adminId) === String(userId)) throw errors.forbidden('You cannot change the status of your own account.', 'SELF_MODIFICATION');
  const user = await User.findById(userId);
  if (!user) throw errors.notFound('User');
  if (user.roles.includes(ROLES.SUPER_ADMIN)) {
    throw errors.forbidden('Administrator accounts are managed from the server command line.', 'ADMIN_PROTECTED');
  }
  user.status = status;
  user.statusReason = reason;
  await user.save();
  if (status !== 'active') await revokeAllSessions(user._id, { reason: 'account_suspended' });
  return serializeUser(user.toObject());
}

export async function listOrganizations({ type, status, q, page, limit }) {
  const filter = {};
  if (type) filter.type = type;
  if (status) filter.verificationStatus = status;
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: re }, { registrationNumber: re }];
  }
  const { items, meta } = await paginate(Organization, filter, { page, limit });
  return { items: items.map((o) => serializeOrganization(o)), meta };
}

export async function platformStats() {
  const since = new Date(Date.now() - 30 * 24 * 3600_000);
  const db = mongoose.connection.db;
  const count = (name, filter = {}) => db.collection(name).countDocuments(filter);
  const [patients, doctors, verifiedDoctors, hospitals, pharmacies, pendingDoctors, pendingOrgs, newUsers30d, appointments30d, orders30d, assessments30d] = await Promise.all([
    count('users', { roles: 'patient' }),
    count('practitionerprofiles'),
    count('practitionerprofiles', { verificationStatus: 'verified' }),
    count('organizations', { type: 'hospital', verificationStatus: 'verified' }),
    count('organizations', { type: 'pharmacy', verificationStatus: 'verified' }),
    count('practitionerprofiles', { verificationStatus: 'pending' }),
    count('organizations', { verificationStatus: 'pending' }),
    count('users', { createdAt: { $gte: since } }),
    count('appointments', { createdAt: { $gte: since } }),
    count('pharmacyorders', { createdAt: { $gte: since } }),
    count('symptomassessments', { createdAt: { $gte: since } }),
  ]);
  const failedJobs = await count('jobs', { status: 'failed' });
  return {
    totals: { patients, doctors, verifiedDoctors, hospitals, pharmacies },
    pending: { doctors: pendingDoctors, organizations: pendingOrgs },
    last30Days: { newUsers: newUsers30d, appointments: appointments30d, pharmacyOrders: orders30d, symptomAssessments: assessments30d },
    system: { failedJobs },
  };
}
