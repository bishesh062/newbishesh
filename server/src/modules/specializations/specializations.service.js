/**
 * Specialisations stored in MongoDB. The first list (defaults.js) is inserted the first time any
 * caller needs it, so a new database works without a separate setup step.
 */
import { errors } from '../../common/errors.js';
import { DEFAULT_SPECIALIZATIONS } from './defaults.js';
import { Specialization } from './specialization.model.js';

const keyOf = (name) => String(name).trim().toLowerCase();

/** Inserts the first list into an empty collection (a cheap metadata count otherwise). */
export async function ensureSpecializations() {
  if ((await Specialization.estimatedDocumentCount()) === 0) {
    await Specialization.bulkWrite(
      DEFAULT_SPECIALIZATIONS.map((name, i) => ({
        updateOne: { filter: { nameKey: keyOf(name) }, update: { $setOnInsert: { name, nameKey: keyOf(name), active: true, sortOrder: (i + 1) * 10 } }, upsert: true },
      })),
      { ordered: false },
    );
  }
}

/** Names offered for registration and filters, in display order. */
export async function activeNames() {
  await ensureSpecializations();
  const rows = await Specialization.find({ active: true }).sort({ sortOrder: 1, name: 1 }).select('name').lean();
  return rows.map((r) => r.name);
}

export async function isActiveName(name) {
  await ensureSpecializations();
  return Boolean(await Specialization.exists({ name: String(name).trim(), active: true }));
}

const serialize = (s, doctorCount = 0) => ({ id: String(s._id), name: s.name, active: s.active, sortOrder: s.sortOrder, retiredAt: s.retiredAt ?? null, doctorCount });

export async function adminList() {
  await ensureSpecializations();
  const [rows, counts] = await Promise.all([
    Specialization.find({}).sort({ active: -1, sortOrder: 1, name: 1 }).lean(),
    Specialization.db.collection('practitionerprofiles').aggregate([{ $group: { _id: '$specialization', n: { $sum: 1 } } }]).toArray(),
  ]);
  const byName = new Map(counts.map((c) => [c._id, c.n]));
  return rows.map((r) => serialize(r, byName.get(r.name) ?? 0));
}

export async function create(userId, { name, sortOrder }) {
  await ensureSpecializations();
  const existing = await Specialization.findOne({ nameKey: keyOf(name) }).lean();
  if (existing) {
    throw errors.conflict(existing.active ? `"${existing.name}" is already on the list.` : `"${existing.name}" exists but is retired. Reactivate it instead.`, 'DUPLICATE_SPECIALIZATION');
  }
  const last = await Specialization.findOne({}).sort({ sortOrder: -1 }).select('sortOrder').lean();
  const doc = await Specialization.create({ name: name.trim(), nameKey: keyOf(name), sortOrder: sortOrder ?? (last?.sortOrder ?? 0) + 10, createdBy: userId });
  return serialize(doc.toObject());
}

export async function update(id, { active, sortOrder }) {
  const doc = await Specialization.findById(id);
  if (!doc) throw errors.notFound('Specialisation');
  if (active !== undefined && active !== doc.active) {
    if (!active && (await Specialization.countDocuments({ active: true })) <= 1) throw errors.invalidState('At least one specialisation must stay available.');
    doc.active = active;
    doc.retiredAt = active ? undefined : new Date();
  }
  if (sortOrder !== undefined) doc.sortOrder = sortOrder;
  await doc.save();
  return serialize(doc.toObject());
}
