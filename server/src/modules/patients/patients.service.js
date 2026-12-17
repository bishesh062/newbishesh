/**
 * Patient profile and self-reported medical history.
 */
import { errors } from '../../common/errors.js';
import { ROLES } from '../../common/permissions.js';
import { PatientProfile } from './patientProfile.model.js';
import { User } from '../users/user.model.js';

export function ageFrom(dateOfBirth, at = new Date()) {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  let age = at.getUTCFullYear() - dob.getUTCFullYear();
  const m = at.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && at.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age;
}

const listItem = (x, fields) => ({ id: String(x._id), ...Object.fromEntries(fields.map((f) => [f, x[f] ?? null])) });

export function serializePatientProfile(p, user) {
  return {
    id: String(p._id),
    userId: String(p.user),
    name: user?.name ?? null,
    email: user?.email ?? null,
    phone: user?.phone ?? null,
    dateOfBirth: p.dateOfBirth ?? null,
    age: ageFrom(p.dateOfBirth),
    sex: p.sex ?? null,
    bloodGroup: p.bloodGroup ?? 'unknown',
    address: p.address ?? {},
    emergencyContacts: (p.emergencyContacts ?? []).map((x) => listItem(x, ['name', 'relationship', 'phone'])),
    allergies: (p.allergies ?? []).map((x) => listItem(x, ['substance', 'reaction', 'severity', 'notedAt'])),
    conditions: (p.conditions ?? []).map((x) => listItem(x, ['name', 'status', 'since', 'notes'])),
    currentMedications: (p.currentMedications ?? []).map((x) => listItem(x, ['name', 'dose', 'frequency', 'startedOn', 'notes'])),
    pastHistory: (p.pastHistory ?? []).map((x) => listItem(x, ['type', 'description', 'date'])),
    updatedAt: p.updatedAt,
  };
}

export async function getProfile(userId) {
  const [profile, user] = await Promise.all([PatientProfile.findOne({ user: userId }).lean(), User.findById(userId).lean()]);
  if (!profile) throw errors.notFound('Patient profile');
  return serializePatientProfile(profile, user);
}

export async function updateProfile(userId, changes) {
  // Fields sent empty arrive as undefined; those are cleared with $unset rather than silently ignored.
  const set = {};
  const unset = {};
  const assign = (path, value) => {
    if (value === undefined) unset[path] = 1;
    else set[path] = value;
  };
  for (const [k, v] of Object.entries(changes)) {
    if (k === 'address' && v) for (const [ak, av] of Object.entries(v)) assign(`address.${ak}`, av);
    else assign(k, v);
  }
  const update = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;
  const profile = await PatientProfile.findOneAndUpdate({ user: userId }, update, { returnDocument: 'after', runValidators: true });
  if (!profile) throw errors.notFound('Patient profile');
  return getProfile(userId);
}

export async function replaceList(userId, field, items) {
  const profile = await PatientProfile.findOne({ user: userId });
  if (!profile) throw errors.notFound('Patient profile');
  profile.set(field, items);
  await profile.save();
  return getProfile(userId);
}

/** A doctor or staff member who also wants to use the platform as a patient. */
export async function createProfileForUser(userId) {
  if (await PatientProfile.exists({ user: userId })) throw errors.conflict('You already have a patient profile.', 'PROFILE_EXISTS');
  await PatientProfile.create({ user: userId });
  await User.updateOne({ _id: userId }, { $addToSet: { roles: ROLES.PATIENT } });
  return getProfile(userId);
}
