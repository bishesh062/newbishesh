/**
 * Medicine reference database: public search, administrator maintenance and pharmacy
 * suggestions. Where a medicine is stocked (and at what price) comes from pharmacy inventory and
 * is always presented as "reported by the pharmacy".
 */
import mongoose from 'mongoose';
import { Medicine, identityKeyOf, medicineDisplayName } from './medicine.model.js';
import { errors } from '../../common/errors.js';
import { escapeRegex, paginate } from '../../common/utils/pagination.js';
import { EVENTS, emitEventAndWait } from '../../common/events.js';

export function serializeMedicine(m, { admin = false } = {}) {
  const out = {
    id: String(m._id),
    name: medicineDisplayName(m),
    genericName: m.genericName,
    brandNames: m.brandNames ?? [],
    strength: m.strength ?? null,
    form: m.form,
    route: m.route ?? null,
    category: m.category ?? null,
    requiresPrescription: Boolean(m.requiresPrescription),
    controlled: Boolean(m.controlled),
    description: m.description ?? null,
    sources: (m.sources ?? []).map((s) => ({ name: s.name, url: s.url ?? null, publishedOrReviewedAt: s.publishedOrReviewedAt ?? null, accessedAt: s.accessedAt ?? null })),
    status: m.status,
    publishedAt: m.publishedAt ?? null,
    updatedAt: m.updatedAt,
    isDemoData: Boolean(m.isSeedData),
  };
  if (admin) {
    out.suggestedBy = m.suggestedBy?.organization
      ? { organizationId: String(m.suggestedBy.organization), organizationName: m.suggestedBy.organizationName ?? null, note: m.suggestedBy.note ?? null, at: m.suggestedBy.at ?? null }
      : null;
    out.createdAt = m.createdAt;
  }
  return out;
}

function searchFilter(q) {
  if (!q) return {};
  const re = new RegExp(escapeRegex(q.trim()), 'i');
  return { $or: [{ genericName: re }, { brandNames: re }, { category: re }] };
}

export async function searchPublished({ q, form, requiresPrescription, page = 1, limit = 20 }) {
  const filter = { status: 'published', ...searchFilter(q) };
  if (form) filter.form = form;
  if (requiresPrescription !== undefined) filter.requiresPrescription = requiresPrescription;
  const { items, meta } = await paginate(Medicine, filter, { page, limit, sort: { genericName: 1, strength: 1 } });
  return { items: items.map((m) => serializeMedicine(m)), meta };
}

export async function getPublished(id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Medicine');
  const m = await Medicine.findOne({ _id: id, status: 'published' }).lean();
  if (!m) throw errors.notFound('Medicine');
  return m;
}

// ----- Administration -----

export async function adminList({ q, status, suggested, page = 1, limit = 20 }) {
  const filter = { ...searchFilter(q) };
  if (status) filter.status = status;
  if (suggested) filter['suggestedBy.organization'] = { $exists: true };
  const { items, meta } = await paginate(Medicine, filter, { page, limit, sort: { status: 1, updatedAt: -1 }, populate: { path: 'suggestedBy.organization', select: 'name' } });
  return {
    items: items.map((m) => {
      const org = m.suggestedBy?.organization;
      const suggestedBy = org ? { ...m.suggestedBy, organization: org._id ?? org, organizationName: org.name ?? null } : m.suggestedBy;
      return serializeMedicine({ ...m, suggestedBy }, { admin: true });
    }),
    meta,
  };
}

async function findAny(id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Medicine');
  const m = await Medicine.findById(id);
  if (!m) throw errors.notFound('Medicine');
  return m;
}

function duplicateError() {
  return errors.conflict('A medicine with the same generic name, strength and form already exists.', 'MEDICINE_EXISTS');
}

export async function create(adminId, input) {
  if (input.status === 'published' && !input.sources?.length) {
    throw errors.validation([{ path: 'sources', message: 'Add at least one source before publishing.' }]);
  }
  try {
    const m = await Medicine.create({
      ...input,
      createdBy: adminId,
      updatedBy: adminId,
      ...(input.status === 'published' ? { publishedAt: new Date(), publishedBy: adminId } : {}),
    });
    return m.toObject();
  } catch (err) {
    if (err?.code === 11000) throw duplicateError();
    throw err;
  }
}

export async function update(adminId, id, changes) {
  const m = await findAny(id);
  const nextStatus = changes.status ?? m.status;
  const nextSources = changes.sources ?? m.sources;
  if (nextStatus === 'published' && !nextSources?.length) {
    throw errors.validation([{ path: 'sources', message: 'A published medicine needs at least one source.' }]);
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) m.set(key, undefined);
    else m.set(key, value);
  }
  if (changes.status === 'published' && !m.publishedAt) {
    m.publishedAt = new Date();
    m.publishedBy = adminId;
  }
  m.updatedBy = adminId;
  try {
    await m.save();
  } catch (err) {
    if (err?.code === 11000) throw duplicateError();
    throw err;
  }
  const saved = m.toObject();
  await emitEventAndWait(EVENTS.MEDICINE_UPDATED, saved);
  return saved;
}

/**
 * A pharmacy proposes a medicine that is missing from the database. It is saved as a draft for
 * an administrator to check, complete with sources and publish.
 */
export async function suggest(org, userId, { genericName, strength, form, brandName, note }) {
  const key = identityKeyOf({ genericName, strength, form });
  const existing = await Medicine.findOne({ identityKey: key }).lean();
  if (existing) {
    if (existing.status === 'published') throw errors.conflict('This medicine is already in the database — search for it to add it to your inventory.', 'MEDICINE_EXISTS');
    throw errors.conflict('This medicine has already been suggested and is waiting for review.', 'MEDICINE_ALREADY_SUGGESTED');
  }
  const m = await Medicine.create({
    genericName,
    strength,
    form,
    brandNames: brandName ? [brandName] : [],
    status: 'draft',
    suggestedBy: { organization: org._id, user: userId, note, at: new Date() },
    createdBy: userId,
  });
  return m.toObject();
}

/** Lists the suggestions made by one pharmacy, so staff can see what is pending. */
export async function suggestionsForOrganization(orgId) {
  const items = await Medicine.find({ 'suggestedBy.organization': orgId }).sort({ createdAt: -1 }).limit(100).lean();
  return items.map((m) => serializeMedicine(m));
}

