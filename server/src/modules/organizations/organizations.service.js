/**
 * Organisation management: registration, profile and type-specific details, verification
 * documents, submission for verification, staff memberships and invitations.
 *
 * Every function receives the organisation already resolved by orgAccess(), so it can only ever
 * operate on an organisation the caller belongs to.
 */
import { errors } from '../../common/errors.js';
import {
  MEMBERSHIP_ROLES,
  ORG_TYPES,
  PERMISSIONS,
  VERIFICATION_STATUS,
  defaultPermissionsFor,
  filterPermissionsForType,
} from '../../common/permissions.js';
import { EVENTS, emitEventAndWait } from '../../common/events.js';
import { toLatLng } from '../../common/schemas.js';
import { Organization } from './organization.model.js';
import { Membership } from './membership.model.js';
import { HospitalDetails } from './hospitalDetails.model.js';
import { PharmacyDetails } from './pharmacyDetails.model.js';
import { User } from '../users/user.model.js';
import { FileObject } from '../files/fileObject.model.js';
import { deleteStoredFile, registerFileAccessPolicy, serializeFile } from '../files/files.service.js';
import { effectivePermissions } from '../users/users.service.js';
import { withNewUser } from '../auth/auth.service.js';
import { queueEmail } from '../notifications/email.service.js';
import { notificationEmail } from '../notifications/email.templates.js';

// Organisation documents may be opened by members who manage the organisation profile.
registerFileAccessPolicy('organization_document', async (auth, file) => {
  if (!auth || !file.organization) return { allowed: false };
  const membership = await Membership.findOne({ user: auth.userId, organization: file.organization, status: 'active' }).lean();
  if (!membership) return { allowed: false };
  const org = await Organization.findById(file.organization).select('type').lean();
  return { allowed: effectivePermissions(membership, org.type).includes(PERMISSIONS.ORG_PROFILE_MANAGE) };
});

const LOCKED_AFTER_VERIFICATION = ['name', 'registrationNumber'];

// ---------------------------------------------------------------------------------------------
// Serialisation
// ---------------------------------------------------------------------------------------------

export function serializeOrganization(org, { details, documents, logo, membership } = {}) {
  const base = {
    id: String(org._id),
    type: org.type,
    name: org.name,
    registrationNumber: org.registrationNumber,
    registrationAuthority: org.registrationAuthority ?? null,
    description: org.description ?? null,
    contact: org.contact ?? {},
    address: org.address ?? {},
    location: toLatLng(org.location),
    is24x7: Boolean(org.is24x7),
    operatingHours: org.operatingHours ?? [],
    verificationStatus: org.verificationStatus,
    verificationNotes: org.verificationNotes ?? null,
    submittedAt: org.submittedAt ?? null,
    verifiedAt: org.verifiedAt ?? null,
    logoUrl: org.logo ? `/api/files/${org.logo}` : null,
    isDemoData: Boolean(org.isSeedData),
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
  if (details) base.details = serializeDetails(org.type, details);
  if (documents) base.verificationDocuments = documents.map(serializeFile);
  if (logo) base.logo = serializeFile(logo);
  if (membership) {
    base.membership = { id: String(membership._id), role: membership.role, isOwner: membership.isOwner, permissions: membership.permissions };
  }
  return base;
}

function serializeDetails(type, d) {
  if (!d) return null;
  if (type === ORG_TYPES.HOSPITAL) {
    return {
      hospitalType: d.hospitalType,
      departments: (d.departments ?? []).map((x) => ({ id: String(x._id), name: x.name, description: x.description ?? null, phone: x.phone ?? null })),
      services: d.services ?? [],
      emergency: d.emergency ?? { available: false },
      totalBeds: d.totalBeds ?? null,
    };
  }
  return {
    licenseNumber: d.licenseNumber ?? null,
    licenseAuthority: d.licenseAuthority ?? null,
    licenseExpiresOn: d.licenseExpiresOn ?? null,
    ownerName: d.ownerName ?? null,
    responsiblePharmacist: d.responsiblePharmacist ?? {},
    homeDelivery: Boolean(d.homeDelivery),
  };
}

export function detailsModelFor(type) {
  return type === ORG_TYPES.HOSPITAL ? HospitalDetails : PharmacyDetails;
}

// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

export async function createOrganization(ownerId, input) {
  const { organization: core, hospital, pharmacy } = input;
  const org = await Organization.create({ ...core, verificationStatus: VERIFICATION_STATUS.DRAFT, createdBy: ownerId });
  try {
    if (core.type === ORG_TYPES.HOSPITAL) {
      await HospitalDetails.create({ organization: org._id, ...(hospital ?? {}) });
    } else {
      await PharmacyDetails.create({ organization: org._id, ...(pharmacy ?? {}) });
    }
    await Membership.create({
      user: ownerId,
      organization: org._id,
      organizationType: org.type,
      role: 'org_admin',
      permissions: defaultPermissionsFor(org.type, 'org_admin'),
      status: 'active',
      isOwner: true,
      acceptedAt: new Date(),
    });
  } catch (err) {
    await Promise.all([
      Organization.deleteOne({ _id: org._id }),
      HospitalDetails.deleteOne({ organization: org._id }),
      PharmacyDetails.deleteOne({ organization: org._id }),
      Membership.deleteMany({ organization: org._id }),
    ]);
    throw err;
  }
  return org;
}

/** Public registration: creates the administrator's account and the organisation together. */
export async function registerOrganizationWithAccount(input) {
  let org;
  const user = await withNewUser({ ...input.account, roles: [] }, async (newUser) => {
    org = await createOrganization(newUser._id, input);
    return newUser;
  });
  return { user, organization: org };
}

// ---------------------------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------------------------

export async function getOrganizationForMember(org, membership) {
  const [details, documents, logo] = await Promise.all([
    detailsModelFor(org.type).findOne({ organization: org._id }).lean(),
    FileObject.find({ _id: { $in: org.verificationDocuments ?? [] }, deletedAt: null }).lean(),
    org.logo ? FileObject.findById(org.logo).lean() : null,
  ]);
  return serializeOrganization(org, { details, documents, logo, membership });
}

async function reload(orgId) {
  const org = await Organization.findById(orgId).lean();
  await emitEventAndWait(EVENTS.ORGANIZATION_UPDATED, org);
  return org;
}

export async function updateOrganizationProfile(org, changes) {
  if (org.verificationStatus === VERIFICATION_STATUS.VERIFIED) {
    for (const field of LOCKED_AFTER_VERIFICATION) {
      if (changes[field] !== undefined && changes[field] !== org[field]) {
        throw errors.forbidden(
          'Verified registration details (name and registration number) can only be changed by a platform administrator.',
          'FIELD_LOCKED',
        );
      }
    }
  }
  // A field sent as an empty string arrives here as `undefined` (see validators) and is cleared.
  const set = {};
  const unset = {};
  const assign = (path, value) => {
    if (value === undefined) unset[path] = '';
    else set[path] = value;
  };
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'contact') {
      for (const [ck, cv] of Object.entries(value)) assign(`contact.${ck}`, cv);
    } else {
      assign(key, value);
    }
  }
  const update = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;
  if (Object.keys(update).length) await Organization.updateOne({ _id: org._id }, update, { runValidators: true });
  return reload(org._id);
}

export async function updateHospitalDetails(org, changes) {
  if (changes.emergency) changes.emergency.lastConfirmedAt = new Date();
  await HospitalDetails.updateOne({ organization: org._id }, { $set: changes }, { upsert: true, runValidators: true });
  return reload(org._id);
}

export async function updatePharmacyDetails(org, changes) {
  const current = await PharmacyDetails.findOne({ organization: org._id }).lean();
  if (
    org.verificationStatus === VERIFICATION_STATUS.VERIFIED &&
    changes.licenseNumber !== undefined &&
    changes.licenseNumber !== current?.licenseNumber
  ) {
    throw errors.forbidden('A verified licence number can only be changed by a platform administrator.', 'FIELD_LOCKED');
  }
  const set = { ...changes };
  if (changes.responsiblePharmacist) {
    delete set.responsiblePharmacist;
    for (const [k, v] of Object.entries(changes.responsiblePharmacist)) set[`responsiblePharmacist.${k}`] = v;
  }
  await PharmacyDetails.updateOne({ organization: org._id }, { $set: set }, { upsert: true, runValidators: true });
  return reload(org._id);
}

export async function addVerificationDocument(org, fileDoc) {
  await Organization.updateOne({ _id: org._id }, { $push: { verificationDocuments: fileDoc._id } });
  return serializeFile(fileDoc);
}

export async function removeVerificationDocument(org, fileId) {
  if (org.verificationStatus === VERIFICATION_STATUS.VERIFIED || org.verificationStatus === VERIFICATION_STATUS.PENDING) {
    throw errors.invalidState('Documents cannot be removed while the organization is under review or verified.');
  }
  const owned = (org.verificationDocuments ?? []).some((id) => String(id) === String(fileId));
  if (!owned) throw errors.notFound('Document');
  await Organization.updateOne({ _id: org._id }, { $pull: { verificationDocuments: fileId } });
  await deleteStoredFile(fileId, { organization: org._id });
}

export async function setLogo(org, fileDoc) {
  const previous = org.logo;
  await Organization.updateOne({ _id: org._id }, { $set: { logo: fileDoc._id } });
  if (previous) await deleteStoredFile(previous, { organization: org._id });
  return reload(org._id);
}

/** Checks the profile is complete, then moves the organisation into the admin review queue. */
export async function submitForVerification(org) {
  if (![VERIFICATION_STATUS.DRAFT, VERIFICATION_STATUS.REJECTED].includes(org.verificationStatus)) {
    throw errors.invalidState(`An organization that is "${org.verificationStatus}" cannot be submitted for verification.`);
  }
  const missing = [];
  if (!org.location?.coordinates?.length) missing.push({ path: 'location', message: 'Set the location on the map' });
  if (!org.contact?.phone) missing.push({ path: 'contact.phone', message: 'Add a contact phone number' });
  const docCount = await FileObject.countDocuments({ _id: { $in: org.verificationDocuments ?? [] }, deletedAt: null });
  if (docCount === 0) missing.push({ path: 'verificationDocuments', message: 'Upload at least one registration or licence document' });
  if (org.type === ORG_TYPES.PHARMACY) {
    const details = await PharmacyDetails.findOne({ organization: org._id }).lean();
    if (!details?.licenseNumber) missing.push({ path: 'pharmacy.licenseNumber', message: 'Add the pharmacy licence number' });
  }
  if (missing.length) throw errors.validation(missing, 'Complete these details before submitting for verification');

  await Organization.updateOne(
    { _id: org._id },
    { $set: { verificationStatus: VERIFICATION_STATUS.PENDING, submittedAt: new Date(), verificationNotes: null } },
  );
  return reload(org._id);
}

// ---------------------------------------------------------------------------------------------
// Staff and invitations
// ---------------------------------------------------------------------------------------------

function serializeMembership(m) {
  return {
    id: String(m._id),
    role: m.role,
    roleLabel: MEMBERSHIP_ROLES[m.organizationType]?.[m.role]?.label ?? m.role,
    permissions: m.role === 'org_admin' ? defaultPermissionsFor(m.organizationType, 'org_admin') : m.permissions,
    status: m.status,
    isOwner: Boolean(m.isOwner),
    title: m.title ?? null,
    user: m.user && m.user._id ? { id: String(m.user._id), name: m.user.name, email: m.user.email } : null,
    invitedEmail: m.invitedEmail ?? null,
    invitedAt: m.invitedAt ?? null,
    acceptedAt: m.acceptedAt ?? null,
  };
}

export async function listStaff(org) {
  const memberships = await Membership.find({ organization: org._id, status: { $in: ['active', 'invited'] } })
    .populate('user', 'name email')
    .sort({ isOwner: -1, createdAt: 1 })
    .lean();
  return memberships.map(serializeMembership);
}

function resolveRolePermissions(orgType, role, permissions) {
  if (!MEMBERSHIP_ROLES[orgType]?.[role]) {
    throw errors.validation([{ path: 'role', message: `Unknown role for a ${orgType}` }]);
  }
  if (role === 'org_admin') return defaultPermissionsFor(orgType, 'org_admin');
  return permissions ? filterPermissionsForType(orgType, permissions) : defaultPermissionsFor(orgType, role);
}

export async function inviteStaff(org, inviterId, { email, role, permissions, title }) {
  const resolved = resolveRolePermissions(org.type, role, permissions);
  const existingUser = await User.findOne({ email }).select('_id').lean();
  if (existingUser && (await Membership.exists({ organization: org._id, user: existingUser._id, status: 'active' }))) {
    throw errors.conflict('This person is already a member of the organization.', 'ALREADY_MEMBER');
  }
  let membership;
  try {
    membership = await Membership.create({
      organization: org._id,
      organizationType: org.type,
      role,
      permissions: resolved,
      status: 'invited',
      title,
      invitedEmail: email,
      invitedBy: inviterId,
      invitedAt: new Date(),
    });
  } catch (err) {
    if (err?.code === 11000) throw errors.conflict('An invitation for this email is already pending.', 'ALREADY_INVITED');
    throw err;
  }
  await queueEmail(
    email,
    notificationEmail({
      title: `You have been invited to join ${org.name}`,
      body: `You have been invited to join ${org.name} on the healthcare platform as ${MEMBERSHIP_ROLES[org.type][role].label}. Sign in (or create an account with this email address), verify your email, then open Invitations to accept.`,
      link: '/invitations',
    }),
  );
  return serializeMembership(membership.toObject());
}

async function countActiveAdmins(orgId) {
  return Membership.countDocuments({ organization: orgId, status: 'active', role: 'org_admin' });
}

export async function updateStaff(org, membershipId, changes) {
  const membership = await Membership.findOne({ _id: membershipId, organization: org._id, status: { $in: ['active', 'invited'] } });
  if (!membership) throw errors.notFound('Staff member');
  if (membership.isOwner && changes.role && changes.role !== 'org_admin') {
    throw errors.forbidden('The organization owner must remain an administrator.', 'OWNER_PROTECTED');
  }
  const role = changes.role ?? membership.role;
  if (membership.role === 'org_admin' && role !== 'org_admin' && membership.status === 'active' && (await countActiveAdmins(org._id)) <= 1) {
    throw errors.invalidState('An organization must keep at least one administrator.');
  }
  membership.role = role;
  membership.permissions = resolveRolePermissions(org.type, role, changes.permissions ?? (changes.role ? undefined : membership.permissions));
  if (changes.title !== undefined) membership.title = changes.title;
  await membership.save();
  await membership.populate('user', 'name email');
  return serializeMembership(membership.toObject());
}

export async function removeStaff(org, membershipId, actorId) {
  const membership = await Membership.findOne({ _id: membershipId, organization: org._id, status: { $in: ['active', 'invited'] } });
  if (!membership) throw errors.notFound('Staff member');
  if (membership.isOwner) throw errors.forbidden('The organization owner cannot be removed.', 'OWNER_PROTECTED');
  if (membership.role === 'org_admin' && membership.status === 'active' && (await countActiveAdmins(org._id)) <= 1) {
    throw errors.invalidState('An organization must keep at least one administrator.');
  }
  membership.status = 'removed';
  membership.removedAt = new Date();
  membership.removedBy = actorId;
  await membership.save();
}

export async function leaveOrganization(org, membership) {
  if (membership.isOwner) throw errors.forbidden('The owner cannot leave the organization.', 'OWNER_PROTECTED');
  await removeStaff(org, membership._id, membership.user);
}

export async function listMyInvitations(user) {
  if (!user.emailVerified) return [];
  const invites = await Membership.find({ invitedEmail: user.email, status: 'invited' })
    .populate('organization', 'name type verificationStatus')
    .lean();
  return invites
    .filter((i) => i.organization)
    .map((i) => ({
      id: String(i._id),
      role: i.role,
      roleLabel: MEMBERSHIP_ROLES[i.organizationType]?.[i.role]?.label ?? i.role,
      invitedAt: i.invitedAt,
      organization: { id: String(i.organization._id), name: i.organization.name, type: i.organization.type },
    }));
}

async function findInvitationFor(user, membershipId) {
  if (!user.emailVerified) {
    throw errors.forbidden('Verify your email address before responding to invitations.', 'EMAIL_NOT_VERIFIED');
  }
  const invite = await Membership.findOne({ _id: membershipId, status: 'invited', invitedEmail: user.email });
  if (!invite) throw errors.notFound('Invitation');
  return invite;
}

export async function acceptInvitation(user, membershipId) {
  const invite = await findInvitationFor(user, membershipId);
  if (await Membership.exists({ organization: invite.organization, user: user._id, status: 'active' })) {
    invite.status = 'declined';
    await invite.save();
    throw errors.conflict('You are already a member of this organization.', 'ALREADY_MEMBER');
  }
  invite.user = user._id;
  invite.status = 'active';
  invite.acceptedAt = new Date();
  await invite.save();
  return { organizationId: String(invite.organization) };
}

export async function declineInvitation(user, membershipId) {
  const invite = await findInvitationFor(user, membershipId);
  invite.status = 'declined';
  await invite.save();
}
