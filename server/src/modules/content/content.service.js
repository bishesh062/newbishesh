/**
 * Health information articles: public reading (published versions only) and the administrator
 * workflow draft -> clinician review -> publish, with versions and source tracking.
 */
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AUDIENCES, HEALTH_TOPICS, HealthArticle, SEEK_CARE_REQUIRED, TOPIC_LABELS } from './healthArticle.model.js';
import { errors } from '../../common/errors.js';
import { escapeRegex, paginate } from '../../common/utils/pagination.js';

const AUDIENCE_LABELS = Object.fromEntries(AUDIENCES.map((a) => [a.key, a.label]));
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** Hash of what readers are told (metadata such as the address, tags and verification date excluded). */
export function contentHashOf(a) {
  const content = {
    language: a.language ?? 'en',
    title: a.title,
    summary: a.summary,
    topic: a.topic,
    audience: [...(a.audience ?? [])].sort(),
    sections: (a.sections ?? []).map((s) => ({ heading: s.heading ?? null, body: s.body })),
    warnings: a.warnings ?? [],
    seekCare: a.seekCare ?? [],
    sources: (a.sources ?? []).map((s) => ({ name: s.name, url: s.url ?? null, reference: s.reference ?? null, date: day(s.date), dateType: s.dateType ?? 'published' })),
  };
  return crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

function serializeSource(s) {
  return { name: s.name, url: s.url ?? null, reference: s.reference ?? null, date: day(s.date), dateType: s.dateType ?? 'published' };
}

export function serializeArticle(a, { admin = false } = {}) {
  const base = {
    id: String(a._id),
    slug: a.slug,
    version: a.version,
    language: a.language,
    title: a.title,
    summary: a.summary,
    topic: a.topic,
    topicLabel: TOPIC_LABELS[a.topic],
    tags: a.tags ?? [],
    audience: (a.audience ?? []).map((key) => ({ key, label: AUDIENCE_LABELS[key] })),
    sections: (a.sections ?? []).map((s) => ({ heading: s.heading ?? null, body: s.body })),
    warnings: a.warnings ?? [],
    seekCare: a.seekCare ?? [],
    sources: (a.sources ?? []).map(serializeSource),
    lastVerifiedOn: day(a.lastVerifiedOn),
    review:
      a.review?.outcome === 'approved' && (admin || a.status === 'published')
        ? { reviewerName: a.review.reviewerName, reviewerQualification: a.review.reviewerQualification, reviewedOn: day(a.review.reviewedOn) }
        : null,
    publishedAt: a.publishedAt ?? null,
    isSeedData: Boolean(a.isSeedData),
  };
  if (!admin) return base;
  return {
    ...base,
    status: a.status,
    chainId: String(a.chainId),
    review: a.review
      ? {
          outcome: a.review.outcome,
          reviewerName: a.review.reviewerName,
          reviewerQualification: a.review.reviewerQualification,
          reviewerRegistration: a.review.reviewerRegistration,
          reviewedOn: day(a.review.reviewedOn),
          notes: a.review.notes ?? null,
          recordedAt: a.review.recordedAt,
          current: a.review.contentHash === a.contentHash,
        }
      : null,
    readiness: publishProblems(a),
    supersededAt: a.supersededAt ?? null,
    archivedAt: a.archivedAt ?? null,
    archiveReason: a.archiveReason ?? null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

/** What still stops a draft from being published (empty when it is ready). */
export function publishProblems(a) {
  const problems = [];
  const add = (path, message) => problems.push({ path, message });
  if (!a.sources?.length) add('sources', 'Add at least one source.');
  if (!a.warnings?.length) add('warnings', 'Add at least one warning.');
  if (SEEK_CARE_REQUIRED.includes(a.topic) && !a.seekCare?.length) add('seekCare', 'Say when to get medical help.');
  if (!a.lastVerifiedOn) add('lastVerifiedOn', 'Record when the text was last checked against its sources.');
  if (!a.review) add('review', 'A clinician must review this version.');
  else if (a.review.contentHash !== a.contentHash) add('review', 'The text changed after the review. Record a new review.');
  else if (a.review.outcome !== 'approved') add('review', 'The reviewer asked for changes.');
  return problems;
}

// ----- Public -----

export async function listPublished({ topic, audience, language, q, page, limit }) {
  const filter = { status: 'published' };
  if (topic) filter.topic = topic;
  if (audience) filter.audience = audience;
  if (language) filter.language = language;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ title: rx }, { summary: rx }, { tags: q.toLowerCase() }];
  }
  const { items, meta } = await paginate(HealthArticle, filter, {
    page,
    limit,
    sort: { title: 1 },
    select: 'slug version language title summary topic tags audience lastVerifiedOn review publishedAt isSeedData status',
  });
  return {
    items: items.map((a) => {
      const s = serializeArticle(a);
      return { id: s.id, slug: s.slug, version: s.version, language: s.language, title: s.title, summary: s.summary, topic: s.topic, topicLabel: s.topicLabel, tags: s.tags, audience: s.audience, lastVerifiedOn: s.lastVerifiedOn, reviewedOn: s.review?.reviewedOn ?? null, isSeedData: s.isSeedData };
    }),
    meta,
  };
}

export async function topicsWithCounts() {
  const counts = await HealthArticle.aggregate([{ $match: { status: 'published' } }, { $group: { _id: '$topic', n: { $sum: 1 } } }]);
  const byTopic = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  return HEALTH_TOPICS.map((t) => ({ ...t, count: byTopic[t.key] ?? 0 }));
}

export async function getPublished(slug) {
  const a = await HealthArticle.findOne({ slug, status: 'published' }).lean();
  if (!a) throw errors.notFound('Article');
  return serializeArticle(a);
}

// ----- Administration -----

async function getArticle(id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Article');
  const a = await HealthArticle.findById(id).lean();
  if (!a) throw errors.notFound('Article');
  return a;
}

async function assertSlugFree(slug, chainId) {
  const taken = await HealthArticle.exists({ slug, ...(chainId ? { chainId: { $ne: chainId } } : {}) });
  if (taken) throw Object.assign(errors.conflict('Another article already uses this address.', 'SLUG_TAKEN'), { details: [{ path: 'slug', message: 'Another article already uses this address.' }] });
}

export async function adminList({ status, topic, q, page, limit }) {
  const filter = { status: status ?? { $ne: 'superseded' } };
  if (topic) filter.topic = topic;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ title: rx }, { slug: rx }];
  }
  const { items, meta } = await paginate(HealthArticle, filter, { page, limit, sort: { updatedAt: -1 } });
  return { items: items.map((a) => serializeArticle(a, { admin: true })), meta };
}

export async function adminGet(id) {
  const a = await getArticle(id);
  const versions = await HealthArticle.find({ chainId: a.chainId }).sort({ version: -1 }).select('version status publishedAt supersededAt archivedAt review.outcome review.reviewedOn updatedAt').lean();
  return {
    ...serializeArticle(a, { admin: true }),
    versions: versions.map((v) => ({
      id: String(v._id),
      version: v.version,
      status: v.status,
      publishedAt: v.publishedAt ?? null,
      supersededAt: v.supersededAt ?? null,
      archivedAt: v.archivedAt ?? null,
      reviewOutcome: v.review?.outcome ?? null,
      reviewedOn: day(v.review?.reviewedOn),
      updatedAt: v.updatedAt,
    })),
  };
}

export async function createDraft(adminId, input) {
  await assertSlugFree(input.slug);
  const _id = new mongoose.Types.ObjectId();
  const doc = { _id, chainId: _id, version: 1, status: 'draft', ...input, createdBy: adminId, updatedBy: adminId };
  doc.contentHash = contentHashOf(doc);
  return HealthArticle.create(doc);
}

export async function updateDraft(adminId, id, input) {
  const a = await getArticle(id);
  if (a.status !== 'draft') throw errors.invalidState('Published versions cannot be edited. Start a new version instead.');
  if (input.slug !== a.slug) await assertSlugFree(input.slug, a.chainId);
  const { lastVerifiedOn, ...rest } = input;
  const update = { $set: { ...rest, contentHash: contentHashOf(input), updatedBy: adminId } };
  if (lastVerifiedOn) update.$set.lastVerifiedOn = lastVerifiedOn;
  else update.$unset = { lastVerifiedOn: 1 };
  // An existing review stays on record; it no longer counts once the text differs from what was reviewed.
  const updated = await HealthArticle.findOneAndUpdate({ _id: a._id, status: 'draft' }, update, { returnDocument: 'after' }).lean();
  if (!updated) throw errors.conflict('This draft was changed at the same time. Please reload it.', 'STALE_ARTICLE');
  return updated;
}

/** Records a clinician's review of the draft's current text. */
export async function recordReview(adminId, id, input) {
  const a = await getArticle(id);
  if (a.status !== 'draft') throw errors.invalidState('Only drafts are reviewed. Start a new version to change a published article.');
  const review = { ...input, contentHash: a.contentHash, recordedBy: adminId, recordedAt: new Date() };
  const updated = await HealthArticle.findOneAndUpdate({ _id: a._id, status: 'draft', contentHash: a.contentHash }, { $set: { review } }, { returnDocument: 'after' }).lean();
  if (!updated) throw errors.conflict('The draft changed while you were reviewing it. Please reload it.', 'STALE_ARTICLE');
  return updated;
}

export async function publish(adminId, id) {
  const a = await getArticle(id);
  if (a.status !== 'draft') throw errors.invalidState('Only a draft can be published.');
  const problems = publishProblems(a);
  if (problems.length) throw Object.assign(errors.conflict('This version is not ready to publish.', 'NOT_READY_TO_PUBLISH'), { details: problems });
  const now = new Date();
  const previous = await HealthArticle.findOne({ chainId: a.chainId, status: 'published' }).select('_id').lean();
  if (previous) await HealthArticle.updateOne({ _id: previous._id }, { $set: { status: 'superseded', supersededAt: now } });
  try {
    const published = await HealthArticle.findOneAndUpdate(
      { _id: a._id, status: 'draft', contentHash: a.contentHash },
      {
        $set: {
          status: 'published',
          publishedAt: now,
          publishedBy: adminId,
          publishChecklist: { supportedBySources: true, noUnsupportedTreatments: true, homeCareDistinguished: true, confirmedBy: adminId, confirmedAt: now },
        },
      },
      { returnDocument: 'after' },
    ).lean();
    if (!published) throw errors.conflict('The draft changed while you were publishing it. Please reload it.', 'STALE_ARTICLE');
    return { published, previousVersionId: previous ? String(previous._id) : null };
  } catch (err) {
    if (previous) await HealthArticle.updateOne({ _id: previous._id, status: 'superseded' }, { $set: { status: 'published' }, $unset: { supersededAt: 1 } });
    if (err?.code === 11000) throw errors.conflict('Another published article already uses this address.', 'SLUG_TAKEN');
    throw err;
  }
}

/** Starts a new draft version from a published or archived one. */
export async function revise(adminId, id) {
  const a = await getArticle(id);
  if (!['published', 'archived'].includes(a.status)) throw errors.invalidState('Only a published or archived version can be revised.');
  const latest = await HealthArticle.findOne({ chainId: a.chainId }).sort({ version: -1 }).select('version status').lean();
  if (latest.status === 'draft') throw errors.conflict('A new version of this article is already being drafted.', 'DRAFT_EXISTS');
  const copy = {
    chainId: a.chainId,
    version: latest.version + 1,
    status: 'draft',
    slug: a.slug,
    language: a.language,
    title: a.title,
    summary: a.summary,
    topic: a.topic,
    tags: a.tags,
    audience: a.audience,
    sections: a.sections,
    warnings: a.warnings,
    seekCare: a.seekCare,
    sources: a.sources,
    lastVerifiedOn: a.lastVerifiedOn,
    createdBy: adminId,
    updatedBy: adminId,
  };
  copy.contentHash = contentHashOf(copy);
  try {
    return await HealthArticle.create(copy);
  } catch (err) {
    if (err?.code === 11000) throw errors.conflict('A new version of this article is already being drafted.', 'DRAFT_EXISTS');
    throw err;
  }
}

/** Takes a published article off the site. */
export async function archive(adminId, id, { reason }) {
  const a = await getArticle(id);
  if (a.status !== 'published') throw errors.invalidState('Only a published article can be withdrawn.');
  return HealthArticle.findOneAndUpdate(
    { _id: a._id, status: 'published' },
    { $set: { status: 'archived', archivedAt: new Date(), archivedBy: adminId, archiveReason: reason } },
    { returnDocument: 'after' },
  ).lean();
}

/** Records that a published article was checked against its sources again (no text change). */
export async function markVerified(adminId, id, { verifiedOn }) {
  const a = await getArticle(id);
  if (!['published', 'draft'].includes(a.status)) throw errors.invalidState('Only current versions can be marked as checked.');
  return HealthArticle.findOneAndUpdate({ _id: a._id }, { $set: { lastVerifiedOn: verifiedOn, updatedBy: adminId } }, { returnDocument: 'after' }).lean();
}

export async function deleteDraft(id) {
  const a = await getArticle(id);
  if (a.status !== 'draft') throw errors.invalidState('Only drafts can be deleted. Withdraw a published article instead.');
  await HealthArticle.deleteOne({ _id: a._id, status: 'draft' });
  return a;
}
