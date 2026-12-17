import { beforeEach, describe, expect, it } from 'vitest';
import { anon, createAdmin, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { AuditLog } from '../../src/modules/audit/auditLog.model.js';

// Synthetic test content only — not health advice.
const draft = (over = {}) => ({
  slug: 'synthetic-test-article',
  title: 'Synthetic test article',
  summary: 'Placeholder summary used by automated tests.',
  topic: 'hydration',
  audience: ['general'],
  tags: ['test', 'Test'],
  sections: [{ heading: 'Section one', body: 'Placeholder paragraph.\n\n- first point\n- second point' }],
  ...over,
});
const complete = (over = {}) =>
  draft({
    warnings: ['Placeholder warning.'],
    seekCare: ['Placeholder sign that needs medical help.'],
    sources: [{ name: 'Synthetic source (test)', url: 'https://example.org/synthetic-source', date: '2026-01-15', dateType: 'reviewed' }],
    lastVerifiedOn: '2026-12-01',
    ...over,
  });
const review = (over = {}) => ({
  outcome: 'approved',
  reviewerName: 'Synthetic Reviewer',
  reviewerQualification: 'MBBS (test)',
  reviewerRegistration: 'NMC-TEST-1',
  reviewedOn: '2026-12-10',
  ...over,
});
const CONFIRM = { confirmSupportedBySources: true, confirmNoUnsupportedTreatments: true, confirmHomeCareDistinguished: true };

describe('Health information articles', () => {
  let admin;
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
    admin = await login((await createAdmin()).email);
  });

  it('validates drafts and keeps them off the public site', async () => {
    const bad = await admin.post('/api/admin/content').send(
      draft({ slug: 'Bad Slug', sources: [{ name: 'Unsafe link', url: 'javascript:alert(1)' }, { name: 'No reference' }], audience: [] }),
    );
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.map((d) => d.path).sort()).toEqual(['audience', 'slug', 'sources.0.url', 'sources.1.url']);

    const created = await admin.post('/api/admin/content').send(draft());
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ status: 'draft', version: 1, tags: ['test'], review: null });
    expect(created.body.data.readiness.map((r) => r.path)).toEqual(['sources', 'warnings', 'seekCare', 'lastVerifiedOn', 'review']);

    const visitor = await anon();
    expect((await visitor.get('/api/health-content')).body.data).toEqual([]);
    expect((await visitor.get('/api/health-content/synthetic-test-article')).status).toBe(404);
    expect((await admin.post('/api/admin/content').send(draft({ title: 'Another' }))).body.error.code).toBe('SLUG_TAKEN');

    const patient = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patient.get('/api/admin/content')).body.error.code).toBe('ROLE_REQUIRED');
    expect((await visitor.post('/api/admin/content').send(draft())).status).toBe(401);
  });

  it('publishes only a clinician-approved version of the exact text, with sources and warnings', async () => {
    const id = (await admin.post('/api/admin/content').send(draft())).body.data.id;
    const notReady = await admin.post(`/api/admin/content/${id}/publish`).send(CONFIRM);
    expect(notReady.status).toBe(409);
    expect(notReady.body.error.code).toBe('NOT_READY_TO_PUBLISH');

    await admin.put(`/api/admin/content/${id}`).send(complete());
    const reviewed = await admin.post(`/api/admin/content/${id}/review`).send(review());
    expect(reviewed.body.data.review).toMatchObject({ outcome: 'approved', current: true });
    expect(reviewed.body.data.readiness).toEqual([]);

    // Editing the text after the review cancels the approval; changing only tags does not.
    const tagsOnly = await admin.put(`/api/admin/content/${id}`).send(complete({ tags: ['test', 'water'] }));
    expect(tagsOnly.body.data.review.current).toBe(true);
    const edited = await admin.put(`/api/admin/content/${id}`).send(complete({ summary: 'Changed placeholder summary.' }));
    expect(edited.body.data.review.current).toBe(false);
    expect(edited.body.data.readiness).toEqual([{ path: 'review', message: 'The text changed after the review. Record a new review.' }]);
    expect((await admin.post(`/api/admin/content/${id}/review`).send(review({ reviewedOn: '2999-01-01' }))).status).toBe(400);
    await admin.post(`/api/admin/content/${id}/review`).send(review({ outcome: 'changes_requested' }));
    expect((await admin.post(`/api/admin/content/${id}/publish`).send(CONFIRM)).body.error.details).toEqual([{ path: 'review', message: 'The reviewer asked for changes.' }]);
    await admin.post(`/api/admin/content/${id}/review`).send(review());

    expect((await admin.post(`/api/admin/content/${id}/publish`).send({ ...CONFIRM, confirmNoUnsupportedTreatments: false })).status).toBe(400);
    const published = await admin.post(`/api/admin/content/${id}/publish`).send(CONFIRM);
    expect(published.status).toBe(200);
    expect(published.body.data.status).toBe('published');
    expect((await admin.put(`/api/admin/content/${id}`).send(complete())).status).toBe(409);

    const visitor = await anon();
    const list = await visitor.get('/api/health-content?topic=hydration');
    expect(list.body.data).toEqual([expect.objectContaining({ slug: 'synthetic-test-article', topicLabel: 'Hydration', reviewedOn: '2026-12-10', lastVerifiedOn: '2026-12-01' })]);
    expect((await visitor.get('/api/health-content?q=changed%20placeholder')).body.data).toHaveLength(1);
    expect((await visitor.get('/api/health-content?q=nothing-like-this')).body.data).toHaveLength(0);
    const article = (await visitor.get('/api/health-content/synthetic-test-article')).body.data;
    expect(article).toMatchObject({
      summary: 'Changed placeholder summary.',
      audience: [{ key: 'general', label: 'Everyone' }],
      warnings: ['Placeholder warning.'],
      seekCare: ['Placeholder sign that needs medical help.'],
      sources: [{ name: 'Synthetic source (test)', url: 'https://example.org/synthetic-source', reference: null, date: '2026-01-15', dateType: 'reviewed' }],
      review: { reviewerName: 'Synthetic Reviewer', reviewerQualification: 'MBBS (test)', reviewedOn: '2026-12-10' },
    });
    expect(article).not.toHaveProperty('status');
    expect(JSON.stringify(article)).not.toContain('NMC-TEST-1');
    const topics = (await visitor.get('/api/health-content/topics')).body.data;
    expect(topics.find((t) => t.key === 'hydration')).toMatchObject({ label: 'Hydration', count: 1 });

    expect(await AuditLog.countDocuments({ action: 'admin.content.publish' })).toBe(1);
  });

  it('versions changes, supersedes the old version on publish, and can withdraw an article', async () => {
    const v1 = (await admin.post('/api/admin/content').send(complete())).body.data.id;
    await admin.post(`/api/admin/content/${v1}/review`).send(review());
    await admin.post(`/api/admin/content/${v1}/publish`).send(CONFIRM);

    const v2 = await admin.post(`/api/admin/content/${v1}/revise`);
    expect(v2.status).toBe(201);
    expect(v2.body.data).toMatchObject({ version: 2, status: 'draft', review: null });
    expect((await admin.post(`/api/admin/content/${v1}/revise`)).body.error.code).toBe('DRAFT_EXISTS');
    await admin.put(`/api/admin/content/${v2.body.data.id}`).send(complete({ title: 'Synthetic test article, version 2' }));

    const visitor = await anon();
    expect((await visitor.get('/api/health-content/synthetic-test-article')).body.data.version).toBe(1);
    await admin.post(`/api/admin/content/${v2.body.data.id}/review`).send(review());
    await admin.post(`/api/admin/content/${v2.body.data.id}/publish`).send(CONFIRM);
    expect((await visitor.get('/api/health-content/synthetic-test-article')).body.data).toMatchObject({ version: 2, title: 'Synthetic test article, version 2' });
    const detail = (await admin.get(`/api/admin/content/${v2.body.data.id}`)).body.data;
    expect(detail.versions.map((v) => [v.version, v.status])).toEqual([[2, 'published'], [1, 'superseded']]);

    const checked = await admin.post(`/api/admin/content/${v2.body.data.id}/verified`).send({ verifiedOn: '2026-12-15' });
    expect(checked.body.data).toMatchObject({ lastVerifiedOn: '2026-12-15', status: 'published' });

    expect((await admin.post(`/api/admin/content/${v2.body.data.id}/archive`).send({ reason: 'Test withdrawal' })).body.data.status).toBe('archived');
    expect((await visitor.get('/api/health-content/synthetic-test-article')).status).toBe(404);
    expect((await admin.delete(`/api/admin/content/${v2.body.data.id}`)).status).toBe(409);
    const v3 = await admin.post(`/api/admin/content/${v2.body.data.id}/revise`);
    expect(v3.body.data.version).toBe(3);
    expect((await admin.delete(`/api/admin/content/${v3.body.data.id}`)).status).toBe(204);
  });
});
