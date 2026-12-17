/**
 * Affiliation workflow between verified hospitals and verified doctors.
 */
import { errors } from '../../common/errors.js';
import { ORG_TYPES, PERMISSIONS, VERIFICATION_STATUS } from '../../common/permissions.js';
import { DoctorAffiliation } from './affiliation.model.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { Organization } from '../organizations/organization.model.js';
import { Membership } from '../organizations/membership.model.js';
import { notify, notifyMany } from '../notifications/notifications.service.js';
import { effectivePermissions } from '../users/users.service.js';

function serialize(a) {
  return {
    id: String(a._id),
    status: a.status,
    initiatedBy: a.initiatedBy,
    department: a.department ?? null,
    title: a.title ?? null,
    message: a.message ?? null,
    startedAt: a.startedAt ?? null,
    endedAt: a.endedAt ?? null,
    createdAt: a.createdAt,
    organization: a.organization?._id
      ? { id: String(a.organization._id), name: a.organization.name, district: a.organization.address?.district ?? null, verificationStatus: a.organization.verificationStatus }
      : { id: String(a.organization) },
    practitioner: a.practitionerProfile?._id
      ? { profileId: String(a.practitionerProfile._id), displayName: a.practitionerProfile.displayName, specialization: a.practitionerProfile.specialization, licenseNumber: a.practitionerProfile.licenseNumber }
      : { profileId: String(a.practitionerProfile) },
  };
}

const populateBoth = [
  { path: 'organization', select: 'name address.district verificationStatus' },
  { path: 'practitionerProfile', select: 'displayName specialization licenseNumber' },
];

async function hospitalManagers(orgId) {
  const members = await Membership.find({ organization: orgId, status: 'active' }).lean();
  return members.filter((m) => effectivePermissions(m, ORG_TYPES.HOSPITAL).includes(PERMISSIONS.HOSPITAL_AFFILIATIONS_MANAGE)).map((m) => m.user);
}

function transition(aff, status, by) {
  aff.status = status;
  aff.history.push({ status, by });
  if (status === 'active') aff.startedAt = new Date();
  if (status === 'ended') {
    aff.endedAt = new Date();
    aff.endedBy = by;
  }
}

// ----- Hospital side -----

export async function listForOrganization(org, { status } = {}) {
  const filter = { organization: org._id };
  if (status) filter.status = status;
  else filter.status = { $in: ['invited', 'requested', 'active'] };
  const list = await DoctorAffiliation.find(filter).populate(populateBoth).sort({ updatedAt: -1 }).lean();
  return list.map(serialize);
}

export async function inviteDoctor(org, actorId, { practitionerProfileId, department, title, message }) {
  if (org.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    throw errors.forbidden('Your hospital must be verified before inviting doctors.', 'ORG_NOT_VERIFIED');
  }
  const profile = await PractitionerProfile.findOne({ _id: practitionerProfileId, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean();
  if (!profile) throw errors.notFound('Verified doctor');
  try {
    const aff = new DoctorAffiliation({
      organization: org._id,
      practitioner: profile.user,
      practitionerProfile: profile._id,
      status: 'invited',
      initiatedBy: 'organization',
      department,
      title,
      message,
      history: [{ status: 'invited', by: actorId }],
    });
    await aff.save();
    await notify(profile.user, {
      category: 'affiliation',
      type: 'affiliation.invited',
      title: `${org.name} invited you to join as an affiliated doctor`,
      body: department ? `Department: ${department}` : undefined,
      link: '/doctor/affiliations',
    });
    await aff.populate(populateBoth);
    return serialize(aff.toObject());
  } catch (err) {
    if (err?.code === 11000) throw errors.conflict('This doctor already has an open invitation, request or affiliation with your hospital.', 'AFFILIATION_EXISTS');
    throw err;
  }
}

async function findForOrg(org, affiliationId) {
  const aff = await DoctorAffiliation.findOne({ _id: affiliationId, organization: org._id });
  if (!aff) throw errors.notFound('Affiliation');
  return aff;
}

export async function respondAsOrganization(org, actorId, affiliationId, action) {
  const aff = await findForOrg(org, affiliationId);
  if (action === 'end') {
    if (!['active', 'invited'].includes(aff.status)) throw errors.invalidState('Only active affiliations or pending invitations can be ended.');
    transition(aff, 'ended', actorId);
  } else {
    if (aff.status !== 'requested') throw errors.invalidState('There is no pending request from this doctor.');
    transition(aff, action === 'accept' ? 'active' : 'declined', actorId);
  }
  await aff.save();
  if (aff.status === 'ended') {
    await PractitionerProfile.updateOne({ user: aff.practitioner }, { $pull: { availability: { organization: aff.organization } } });
  }
  await notify(aff.practitioner, {
    category: 'affiliation',
    type: `affiliation.${aff.status}`,
    title: aff.status === 'active' ? `${org.name} accepted your affiliation request` : aff.status === 'declined' ? `${org.name} declined your affiliation request` : `Your affiliation with ${org.name} has ended`,
    link: '/doctor/affiliations',
  });
  await aff.populate(populateBoth);
  return serialize(aff.toObject());
}

// ----- Doctor side -----

export async function listForPractitioner(userId) {
  const list = await DoctorAffiliation.find({ practitioner: userId }).populate(populateBoth).sort({ updatedAt: -1 }).lean();
  return list.map(serialize);
}

export async function requestAffiliation(user, profile, { organizationId, department, message }) {
  if (profile.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    throw errors.forbidden('Your profile must be verified before requesting hospital affiliations.', 'PRACTITIONER_NOT_VERIFIED');
  }
  const org = await Organization.findOne({ _id: organizationId, type: ORG_TYPES.HOSPITAL, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean();
  if (!org) throw errors.notFound('Verified hospital');
  try {
    const aff = new DoctorAffiliation({
      organization: org._id,
      practitioner: user._id,
      practitionerProfile: profile._id,
      status: 'requested',
      initiatedBy: 'practitioner',
      department,
      message,
      history: [{ status: 'requested', by: user._id }],
    });
    await aff.save();
    await notifyMany(await hospitalManagers(org._id), {
      category: 'affiliation',
      type: 'affiliation.requested',
      title: `${profile.displayName} requested affiliation with ${org.name}`,
      link: `/org/${org._id}/doctors`,
    });
    await aff.populate(populateBoth);
    return serialize(aff.toObject());
  } catch (err) {
    if (err?.code === 11000) throw errors.conflict('You already have an open invitation, request or affiliation with this hospital.', 'AFFILIATION_EXISTS');
    throw err;
  }
}

export async function respondAsPractitioner(userId, affiliationId, action) {
  const aff = await DoctorAffiliation.findOne({ _id: affiliationId, practitioner: userId });
  if (!aff) throw errors.notFound('Affiliation');
  if (action === 'end') {
    if (!['active', 'requested'].includes(aff.status)) throw errors.invalidState('Only active affiliations or pending requests can be ended.');
    transition(aff, 'ended', userId);
  } else {
    if (aff.status !== 'invited') throw errors.invalidState('There is no pending invitation to respond to.');
    transition(aff, action === 'accept' ? 'active' : 'declined', userId);
  }
  await aff.save();
  // Remove this hospital from the doctor's availability sessions when the link ends.
  if (aff.status === 'ended') {
    await PractitionerProfile.updateOne({ user: userId }, { $pull: { availability: { organization: aff.organization } } });
  }
  await aff.populate(populateBoth);
  await notifyMany(await hospitalManagers(aff.organization._id), {
    category: 'affiliation',
    type: `affiliation.${aff.status}`,
    title: `${aff.practitionerProfile.displayName} ${aff.status === 'active' ? 'accepted your invitation' : aff.status === 'declined' ? 'declined your invitation' : 'ended the affiliation'}`,
    link: `/org/${aff.organization._id}/doctors`,
  });
  return serialize(aff.toObject());
}
