import mongoose from 'mongoose';
import { EmergencyContact, EMERGENCY_CATEGORIES } from './emergencyContact.model.js';
import { errors } from '../../common/errors.js';

export function serializeContact(c, { admin = false } = {}) {
  return {
    id: String(c._id),
    name: c.name,
    category: c.category,
    phone: c.phone,
    alternatePhones: c.alternatePhones ?? [],
    description: c.description ?? null,
    available24x7: Boolean(c.available24x7),
    coverage: { scope: c.coverage?.scope ?? 'national', province: c.coverage?.province ?? null, district: c.coverage?.district ?? null },
    source: c.source?.name || c.source?.url ? { name: c.source.name ?? null, url: c.source.url ?? null, retrievedAt: c.source.retrievedAt ?? null } : null,
    verified: c.verificationStatus === 'verified',
    verifiedAt: c.verifiedAt ?? null,
    lastCheckedAt: c.lastCheckedAt ?? null,
    isDemoData: Boolean(c.isSeedData),
    ...(admin ? { active: c.active, verificationNotes: c.verificationNotes ?? null, displayOrder: c.displayOrder, createdAt: c.createdAt, updatedAt: c.updatedAt } : {}),
  };
}

/** Public list: national numbers plus those for the given province/district. Verified first. */
export async function listPublicContacts({ province, district }) {
  const or = [{ 'coverage.scope': 'national' }];
  if (province) or.push({ 'coverage.scope': 'province', 'coverage.province': province });
  if (district) or.push({ 'coverage.scope': 'district', 'coverage.district': district });
  const items = await EmergencyContact.find({ active: true, $or: or }).lean();
  const categoryRank = (c) => EMERGENCY_CATEGORIES.indexOf(c);
  items.sort(
    (a, b) =>
      (a.verificationStatus === 'verified' ? 0 : 1) - (b.verificationStatus === 'verified' ? 0 : 1) ||
      a.displayOrder - b.displayOrder ||
      categoryRank(a.category) - categoryRank(b.category) ||
      a.name.localeCompare(b.name),
  );
  return items.map((c) => serializeContact(c));
}

// Nearby hospitals: see maps/nearbyHospitals.service.js (platform hospitals plus the map provider).

// ----- Administration -----

export async function listAllContacts() {
  const items = await EmergencyContact.find().sort({ active: -1, displayOrder: 1, name: 1 }).lean();
  return items.map((c) => serializeContact(c, { admin: true }));
}

async function findContact(id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Emergency contact');
  const c = await EmergencyContact.findById(id);
  if (!c) throw errors.notFound('Emergency contact');
  return c;
}

export async function createContact(adminId, input) {
  const c = await EmergencyContact.create({ ...input, createdBy: adminId, updatedBy: adminId });
  return serializeContact(c.toObject(), { admin: true });
}

/** Changing the number or coverage of a verified entry sends it back to "unverified". */
export async function updateContact(adminId, id, changes) {
  const c = await findContact(id);
  const sensitiveChange = ['phone', 'alternatePhones', 'coverage'].some((k) => k in changes && JSON.stringify(changes[k]) !== JSON.stringify(c.toObject()[k]));
  for (const [k, v] of Object.entries(changes)) c.set(k, v);
  if (sensitiveChange && c.verificationStatus === 'verified') {
    c.verificationStatus = 'unverified';
    c.verifiedAt = undefined;
    c.verifiedBy = undefined;
  }
  c.updatedBy = adminId;
  await c.save();
  return serializeContact(c.toObject(), { admin: true });
}

export async function setVerification(adminId, id, { verified, sourceName, sourceUrl, notes }) {
  const c = await findContact(id);
  if (verified) {
    const name = sourceName ?? c.source?.name;
    const url = sourceUrl ?? c.source?.url;
    if (!name && !url) throw errors.validation([{ path: 'sourceName', message: 'Record the official source you checked before verifying.' }]);
    c.source = { name, url, retrievedAt: new Date() };
    c.verificationStatus = 'verified';
    c.verifiedAt = new Date();
    c.verifiedBy = adminId;
  } else {
    c.verificationStatus = 'unverified';
    c.verifiedAt = undefined;
    c.verifiedBy = undefined;
  }
  c.lastCheckedAt = new Date();
  if (notes !== undefined) c.verificationNotes = notes;
  c.updatedBy = adminId;
  await c.save();
  return serializeContact(c.toObject(), { admin: true });
}
