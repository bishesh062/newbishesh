/**
 * Site pages and settings, stored in MongoDB and edited by administrators.
 *
 * Editing never changes what visitors see: changes go into a draft, and only "publish" replaces
 * the public text (as a new version, with the previous ones kept). For pages that need legal
 * review, the public page says the text has not been reviewed until a review of the current
 * version is recorded.
 */
import { env } from '../../config/env.js';
import { errors } from '../../common/errors.js';
import { DEFAULT_PAGES, toBlocks } from './defaults.js';
import { SITE_PAGE_SLUGS, SitePage, SitePageRevision } from './sitePage.model.js';
import { SiteSettings } from './siteSettings.model.js';

const withAppName = (s) => (s ? s.replaceAll('{appName}', env.APP_NAME) : s);
const userLabel = (u) => (u && typeof u === 'object' && u.name ? u.name : null);

/** Creates any page that does not exist yet from its first version. Safe to call any time. */
export async function ensurePages(slugs = SITE_PAGE_SLUGS) {
  const missing = slugs.filter((s) => DEFAULT_PAGES[s]);
  const existing = new Set((await SitePage.find({ slug: { $in: missing } }).select('slug').lean()).map((p) => p.slug));
  for (const slug of missing.filter((s) => !existing.has(s))) {
    const d = DEFAULT_PAGES[slug];
    const now = new Date();
    const published = { title: d.title, intro: d.intro || undefined, body: d.body, version: 1, publishedAt: now };
    // Upsert with $setOnInsert: two processes starting at once create the page only once.
    const res = await SitePage.updateOne(
      { slug },
      { $setOnInsert: { slug, published, draft: null, legalReviewRequired: Boolean(d.legalReviewRequired), legalReview: null } },
      { upsert: true },
    );
    if (res.upsertedCount) {
      await SitePageRevision.updateOne({ slug, version: 1 }, { $setOnInsert: { slug, version: 1, title: d.title, intro: d.intro || undefined, body: d.body, publishedAt: now } }, { upsert: true });
    }
  }
}

function legalState(p) {
  if (!p.legalReviewRequired) return { required: false };
  const current = Boolean(p.legalReview && p.legalReview.version === p.published.version);
  return { required: true, reviewed: current, reviewedOn: current ? p.legalReview.reviewedOn : null };
}

export function serializePublic(p) {
  return {
    slug: p.slug,
    title: withAppName(p.published.title),
    intro: withAppName(p.published.intro) || null,
    blocks: toBlocks(withAppName(p.published.body)),
    version: p.published.version,
    publishedAt: p.published.publishedAt,
    legalReview: legalState(p),
  };
}

export async function getPublished(slug) {
  if (!SITE_PAGE_SLUGS.includes(slug)) throw errors.notFound('Page');
  await ensurePages([slug]);
  return serializePublic(await SitePage.findOne({ slug }).lean());
}

function serializeAdmin(p, revisions) {
  return {
    slug: p.slug,
    published: {
      title: p.published.title,
      intro: p.published.intro ?? '',
      body: p.published.body,
      version: p.published.version,
      publishedAt: p.published.publishedAt,
      publishedBy: userLabel(p.published.publishedBy),
    },
    draft: p.draft ? { title: p.draft.title, intro: p.draft.intro ?? '', body: p.draft.body, updatedAt: p.draftUpdatedAt, updatedBy: userLabel(p.draftUpdatedBy) } : null,
    legalReview: {
      ...legalState(p),
      last: p.legalReview
        ? { version: p.legalReview.version, reviewerName: p.legalReview.reviewerName, reviewedOn: p.legalReview.reviewedOn, notes: p.legalReview.notes ?? null, recordedAt: p.legalReview.recordedAt }
        : null,
    },
    revisions: revisions?.map((r) => ({ version: r.version, title: r.title, publishedAt: r.publishedAt, publishedBy: userLabel(r.publishedBy) })),
    updatedAt: p.updatedAt,
  };
}

export async function adminList() {
  await ensurePages();
  const pages = await SitePage.find({}).populate('published.publishedBy', 'name').lean();
  const order = (slug) => SITE_PAGE_SLUGS.indexOf(slug);
  return pages.sort((a, b) => order(a.slug) - order(b.slug)).map((p) => serializeAdmin(p));
}

async function loadPage(slug) {
  if (!SITE_PAGE_SLUGS.includes(slug)) throw errors.notFound('Page');
  await ensurePages([slug]);
  return SitePage.findOne({ slug });
}

export async function adminGet(slug) {
  await ensurePages([slug]);
  const p = await SitePage.findOne({ slug }).populate('published.publishedBy draftUpdatedBy', 'name').lean();
  if (!p) throw errors.notFound('Page');
  const revisions = await SitePageRevision.find({ slug }).sort({ version: -1 }).limit(50).populate('publishedBy', 'name').lean();
  return serializeAdmin(p, revisions);
}

export async function getRevision(slug, version) {
  const r = await SitePageRevision.findOne({ slug, version }).lean();
  if (!r) throw errors.notFound('Version');
  return { slug, version: r.version, title: r.title, intro: r.intro ?? '', body: r.body, publishedAt: r.publishedAt };
}

export async function saveDraft(userId, slug, { title, intro, body }) {
  const page = await loadPage(slug);
  page.draft = { title, intro: intro || undefined, body };
  page.draftUpdatedAt = new Date();
  page.draftUpdatedBy = userId;
  await page.save();
  return page;
}

export async function discardDraft(slug) {
  const page = await loadPage(slug);
  if (!page.draft) throw errors.invalidState('There is no draft to discard.');
  page.draft = null;
  page.draftUpdatedAt = undefined;
  page.draftUpdatedBy = undefined;
  await page.save();
  return page;
}

/** Publishes the draft as the next version. Fails if someone else published meanwhile. */
export async function publish(userId, slug, { expectedVersion }) {
  const page = await loadPage(slug);
  if (!page.draft) throw errors.invalidState('There is no draft to publish. Save your changes first.');
  if (page.published.version !== expectedVersion) {
    throw errors.conflict(`This page was published again (version ${page.published.version}) while you were editing. Reload it and check the changes.`, 'STALE_VERSION');
  }
  const now = new Date();
  const version = expectedVersion + 1;
  const { title, intro, body } = page.draft;
  const updated = await SitePage.findOneAndUpdate(
    { _id: page._id, 'published.version': expectedVersion },
    { $set: { published: { title, intro, body, version, publishedAt: now, publishedBy: userId }, draft: null }, $unset: { draftUpdatedAt: 1, draftUpdatedBy: 1 } },
    { new: true },
  );
  if (!updated) throw errors.conflict('This page was published again while you were editing. Reload it and check the changes.', 'STALE_VERSION');
  await SitePageRevision.create({ slug, version, title, intro, body, publishedAt: now, publishedBy: userId });
  return updated;
}

export async function recordLegalReview(userId, slug, { reviewerName, reviewedOn, notes }) {
  const page = await loadPage(slug);
  if (!page.legalReviewRequired) throw errors.invalidState('This page does not need a legal review.');
  page.legalReview = { version: page.published.version, reviewerName, reviewedOn, notes, recordedBy: userId, recordedAt: new Date() };
  await page.save();
  return page;
}

// ----- Settings -----

export async function getSettings() {
  const s = await SiteSettings.findById('site').lean();
  return { contactEmail: s?.contactEmail ?? null, contactNote: s?.contactNote ?? null, updatedAt: s?.updatedAt ?? null };
}

export async function updateSettings(userId, { contactEmail, contactNote }) {
  await SiteSettings.updateOne(
    { _id: 'site' },
    { $set: { contactEmail: contactEmail ?? null, contactNote: contactNote ?? null, updatedBy: userId } },
    { upsert: true },
  );
  return getSettings();
}
