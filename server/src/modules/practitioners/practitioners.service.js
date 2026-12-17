/**
 * Doctor profiles: self-service editing, credentials, submission for verification, weekly
 * availability, and the public directory (verified doctors only).
 */
import mongoose from 'mongoose';
import { errors } from '../../common/errors.js';
import { ROLES, VERIFICATION_STATUS } from '../../common/permissions.js';
import { toLatLng } from '../../common/schemas.js';
import { escapeRegex, paginationMeta } from '../../common/utils/pagination.js';
import { fromMinor } from '../../common/utils/money.js';
import { EVENTS, emitEvent } from '../../common/events.js';
import { PractitionerProfile } from './practitionerProfile.model.js';
import { User } from '../users/user.model.js';
import { FileObject } from '../files/fileObject.model.js';
import { deleteStoredFile, serializeFile } from '../files/files.service.js';
import { DoctorAffiliation } from '../affiliations/affiliation.model.js';

export async function getOwnProfileDoc(userId) {
  const profile = await PractitionerProfile.findOne({ user: userId });
  if (!profile) throw errors.notFound('Doctor profile');
  return profile;
}

async function activeAffiliationsFor(practitionerUserIds) {
  const affs = await DoctorAffiliation.find({ practitioner: { $in: practitionerUserIds }, status: 'active' })
    .populate('organization', 'name address.district address.municipality verificationStatus')
    .lean();
  const map = new Map();
  for (const a of affs) {
    if (!a.organization || a.organization.verificationStatus !== 'verified') continue;
    const key = String(a.practitioner);
    const list = map.get(key) ?? [];
    list.push({
      id: String(a._id),
      organization: { id: String(a.organization._id), name: a.organization.name, district: a.organization.address?.district ?? null, municipality: a.organization.address?.municipality ?? null },
      department: a.department ?? null,
      title: a.title ?? null,
    });
    map.set(key, list);
  }
  return map;
}

function serializeAvailability(availability = []) {
  return availability.map((s) => ({
    id: String(s._id),
    dayOfWeek: s.dayOfWeek,
    startTime: s.startTime,
    endTime: s.endTime,
    slotMinutes: s.slotMinutes,
    mode: s.mode,
    organization: s.organization ? String(s.organization) : null,
  }));
}

export function serializePractitionerPublic(p, { affiliations = [] } = {}) {
  return {
    id: String(p._id),
    displayName: p.displayName,
    title: p.title,
    specialization: p.specialization,
    licenseNumber: p.licenseNumber,
    licenseCouncil: p.licenseCouncil,
    qualifications: (p.qualifications ?? []).map((q) => ({ degree: q.degree, institution: q.institution ?? null, year: q.year ?? null })),
    experienceYears: p.experienceYears ?? null,
    bio: p.bio ?? null,
    languages: p.languages ?? [],
    consultationFee: fromMinor(p.consultationFeeMinor),
    consultationModes: p.consultationModes ?? [],
    practiceAddress: { municipality: p.practiceAddress?.municipality ?? null, district: p.practiceAddress?.district ?? null, province: p.practiceAddress?.province ?? null },
    practiceLocation: toLatLng(p.practiceLocation),
    photoUrl: p.photo ? `/api/files/${p.photo}` : null,
    verified: p.verificationStatus === VERIFICATION_STATUS.VERIFIED,
    isDemoData: Boolean(p.isSeedData),
    affiliations,
    availability: serializeAvailability(p.availability),
  };
}

export async function serializePractitionerPrivate(p) {
  const [documents, affMap] = await Promise.all([
    FileObject.find({ _id: { $in: p.credentialDocuments ?? [] }, deletedAt: null }).lean(),
    activeAffiliationsFor([p.user]),
  ]);
  return {
    ...serializePractitionerPublic(p, { affiliations: affMap.get(String(p.user)) ?? [] }),
    userId: String(p.user),
    contactPhone: p.contactPhone ?? null,
    practiceAddress: p.practiceAddress ?? {},
    verificationStatus: p.verificationStatus,
    verificationNotes: p.verificationNotes ?? null,
    submittedAt: p.submittedAt ?? null,
    verifiedAt: p.verifiedAt ?? null,
    credentialDocuments: documents.map(serializeFile),
    timeOff: (p.timeOff ?? []).map((t) => ({ id: String(t._id), from: t.from, to: t.to, reason: t.reason ?? null })),
  };
}

/** Existing user (e.g. a patient) applies for a doctor profile. */
export async function createProfileForUser(user, input) {
  if (await PractitionerProfile.exists({ user: user._id })) throw errors.conflict('You already have a doctor profile.', 'PROFILE_EXISTS');
  const profile = await PractitionerProfile.create({ user: user._id, displayName: user.name, contactPhone: user.phone, ...input });
  await User.updateOne({ _id: user._id }, { $addToSet: { roles: ROLES.DOCTOR } });
  return profile;
}

export async function updateOwnProfile(userId, changes) {
  const profile = await getOwnProfileDoc(userId);
  const verified = profile.verificationStatus === VERIFICATION_STATUS.VERIFIED;
  if (verified && changes.licenseNumber && changes.licenseNumber !== profile.licenseNumber) {
    throw errors.forbidden('A verified registration number can only be changed by an administrator.', 'FIELD_LOCKED');
  }
  if (changes.consultationFee !== undefined) {
    changes.consultationFeeMinor = changes.consultationFee;
    delete changes.consultationFee;
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) profile.set(key, undefined);
    else profile.set(key, value);
  }
  await profile.save();
  emitEvent(EVENTS.PRACTITIONER_UPDATED, profile.toObject());
  return profile;
}

export async function addCredential(userId, fileDoc) {
  const profile = await getOwnProfileDoc(userId);
  profile.credentialDocuments.push(fileDoc._id);
  await profile.save();
  return serializeFile(fileDoc);
}

export async function removeCredential(userId, fileId) {
  const profile = await getOwnProfileDoc(userId);
  if (![VERIFICATION_STATUS.DRAFT, VERIFICATION_STATUS.REJECTED].includes(profile.verificationStatus)) {
    throw errors.invalidState('Documents cannot be removed while your profile is under review or verified.');
  }
  if (!profile.credentialDocuments.some((id) => String(id) === String(fileId))) throw errors.notFound('Document');
  profile.credentialDocuments.pull(fileId);
  await profile.save();
  await deleteStoredFile(fileId, { owner: userId });
}

export async function setPhoto(userId, fileDoc) {
  const profile = await getOwnProfileDoc(userId);
  const previous = profile.photo;
  profile.photo = fileDoc._id;
  await profile.save();
  if (previous) await deleteStoredFile(previous, { owner: userId });
  return profile;
}

export async function submitForVerification(user) {
  const profile = await getOwnProfileDoc(user._id);
  if (![VERIFICATION_STATUS.DRAFT, VERIFICATION_STATUS.REJECTED].includes(profile.verificationStatus)) {
    throw errors.invalidState(`A profile that is "${profile.verificationStatus}" cannot be submitted.`);
  }
  const missing = [];
  if (!user.emailVerified) missing.push({ path: 'email', message: 'Verify your email address' });
  if (!profile.qualifications?.length) missing.push({ path: 'qualifications', message: 'Add at least one qualification' });
  const docs = await FileObject.countDocuments({ _id: { $in: profile.credentialDocuments }, deletedAt: null });
  if (!docs) missing.push({ path: 'credentialDocuments', message: 'Upload your registration certificate or licence' });
  if (missing.length) throw errors.validation(missing, 'Complete these items before submitting for verification');
  profile.verificationStatus = VERIFICATION_STATUS.PENDING;
  profile.submittedAt = new Date();
  profile.verificationNotes = undefined;
  await profile.save();
  return profile;
}

export async function setAvailability(userId, { availability, timeOff }) {
  const profile = await getOwnProfileDoc(userId);
  const orgIds = [...new Set(availability.filter((s) => s.organization).map((s) => s.organization))];
  if (orgIds.length) {
    const active = await DoctorAffiliation.find({ practitioner: userId, organization: { $in: orgIds }, status: 'active' }).select('organization').lean();
    const activeSet = new Set(active.map((a) => String(a.organization)));
    const invalid = orgIds.filter((id) => !activeSet.has(id));
    if (invalid.length) throw errors.validation([{ path: 'availability', message: 'Sessions can only be linked to hospitals where your affiliation is active' }]);
  }
  profile.availability = availability;
  profile.timeOff = timeOff;
  await profile.save();
  return profile;
}

// ----- Public directory -----

export async function searchDoctors({ q, specialization, district, hospitalId, mode, page, limit }) {
  const match = { verificationStatus: VERIFICATION_STATUS.VERIFIED };
  if (specialization) match.specialization = specialization;
  if (district) match['practiceAddress.district'] = district;
  if (mode) match.consultationModes = mode;
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    match.$or = [{ displayName: re }, { specialization: re }, { licenseNumber: q }];
  }
  if (hospitalId) {
    const affs = await DoctorAffiliation.find({ organization: hospitalId, status: 'active' }).select('practitioner').lean();
    match.user = { $in: affs.map((a) => a.practitioner) };
  }

  const [result] = await PractitionerProfile.aggregate([
    { $match: match },
    { $lookup: { from: 'users', localField: 'user', foreignField: '_id', as: 'account', pipeline: [{ $match: { status: 'active' } }, { $project: { _id: 1 } }] } },
    { $match: { 'account.0': { $exists: true } } },
    {
      $facet: {
        items: [{ $sort: { experienceYears: -1, displayName: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ]);
  const items = result.items;
  const affMap = await activeAffiliationsFor(items.map((p) => p.user));
  return {
    items: items.map((p) => serializePractitionerPublic(p, { affiliations: affMap.get(String(p.user)) ?? [] })),
    meta: paginationMeta({ page, limit }, result.total[0]?.count ?? 0),
  };
}

export async function getPublicProfile(profileId) {
  if (!mongoose.isValidObjectId(profileId)) throw errors.notFound('Doctor');
  const profile = await PractitionerProfile.findOne({ _id: profileId, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean();
  if (!profile) throw errors.notFound('Doctor');
  const user = await User.findById(profile.user).select('status').lean();
  if (user?.status !== 'active') throw errors.notFound('Doctor');
  const affMap = await activeAffiliationsFor([profile.user]);
  return serializePractitionerPublic(profile, { affiliations: affMap.get(String(profile.user)) ?? [] });
}

/** Organization ids where the practitioner has an active affiliation. */
export async function activeAffiliationOrgIds(practitionerUserId) {
  const affs = await DoctorAffiliation.find({ practitioner: practitionerUserId, status: 'active' }).select('organization').lean();
  return affs.map((a) => String(a.organization));
}

