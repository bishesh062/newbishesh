/**
 * Page-based pagination helpers. Every list endpoint returns
 *   { data: [...], meta: { page, limit, total, totalPages } }
 */
export function toSkipLimit({ page = 1, limit = 20 }) {
  return { skip: (page - 1) * limit, limit };
}

export function paginationMeta({ page = 1, limit = 20 }, total) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/** Runs a find + count in parallel and returns { items, meta }. */
export async function paginate(model, filter, { page, limit, sort = { createdAt: -1 }, select, populate, lean = true }) {
  const { skip } = toSkipLimit({ page, limit });
  let query = model.find(filter).sort(sort).skip(skip).limit(limit);
  if (select) query = query.select(select);
  if (populate) query = query.populate(populate);
  if (lean) query = query.lean({ virtuals: false });
  const [items, total] = await Promise.all([query, model.countDocuments(filter)]);
  return { items, meta: paginationMeta({ page, limit }, total) };
}

/** Escapes user text for safe use inside a RegExp (prevents ReDoS / regex injection). */
export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
