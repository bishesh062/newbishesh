import { beforeEach, describe, expect, it } from 'vitest';
import { anon, createAdmin, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { env } from '../../src/config/env.js';
import { SitePage, SitePageRevision } from '../../src/modules/site/sitePage.model.js';
import { AuditLog } from '../../src/modules/audit/auditLog.model.js';
import { DEFAULT_PAGES, toBlocks } from '../../src/modules/site/defaults.js';
import { toBlocks as previewBlocks } from '../../../client/src/utils/pageBlocks.js';

const draft = (over = {}) => ({ title: 'About us', intro: 'Synthetic intro for {appName}.', body: '## Who we are\nA synthetic team.\n\n- One\n- Two', ...over });

describe('Site pages and settings in MongoDB', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('creates each page from its first version on first use, and serves it publicly', async () => {
    const res = await (await anon()).get('/api/site/pages/about');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ slug: 'about', title: 'About', version: 1, legalReview: { required: false } });
    expect(res.body.data.intro).toContain(env.APP_NAME); // {appName} replaced
    expect(res.body.data.blocks[0]).toEqual({ type: 'heading', text: 'What the platform does' });
    expect(await SitePage.countDocuments({ slug: 'about' })).toBe(1);
    expect(await SitePageRevision.countDocuments({ slug: 'about', version: 1 })).toBe(1);

    // Simultaneous first requests still create the page once.
    await Promise.all(Array.from({ length: 5 }, async () => (await anon()).get('/api/site/pages/terms')));
    expect(await SitePage.countDocuments({ slug: 'terms' })).toBe(1);

    expect((await (await anon()).get('/api/site/pages/unknown')).status).toBe(400);
  });

  it('keeps edits in a draft until published, versions every publication and refuses a stale publish', async () => {
    const admin = await login((await createAdmin()).email);
    await admin.get('/api/admin/site/pages').expect(200);

    const saved = await admin.put('/api/admin/site/pages/about/draft').send(draft());
    expect(saved.status).toBe(200);
    expect(saved.body.data.draft).toMatchObject({ title: 'About us' });
    expect((await (await anon()).get('/api/site/pages/about')).body.data.title).toBe('About'); // not yet public

    const published = await admin.post('/api/admin/site/pages/about/publish').send({ expectedVersion: 1 });
    expect(published.status).toBe(200);
    expect(published.body.data).toMatchObject({ draft: null, published: { title: 'About us', version: 2 } });
    expect(published.body.data.revisions.map((r) => r.version)).toEqual([2, 1]);
    const pub = (await (await anon()).get('/api/site/pages/about')).body.data;
    expect(pub).toMatchObject({ title: 'About us', version: 2, intro: `Synthetic intro for ${env.APP_NAME}.` });
    expect(pub.blocks).toEqual([{ type: 'heading', text: 'Who we are' }, { type: 'paragraph', text: 'A synthetic team.' }, { type: 'list', items: ['One', 'Two'] }]);

    // An editor who started from version 1 cannot overwrite version 2.
    await admin.put('/api/admin/site/pages/about/draft').send(draft({ title: 'Old edit' }));
    const stale = await admin.post('/api/admin/site/pages/about/publish').send({ expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('STALE_VERSION');

    // Old versions stay readable; a draft can be discarded.
    expect((await admin.get('/api/admin/site/pages/about/versions/1')).body.data.title).toBe('About');
    expect((await admin.delete('/api/admin/site/pages/about/draft')).body.data.draft).toBeNull();
    expect((await admin.post('/api/admin/site/pages/about/publish').send({ expectedVersion: 2 })).status).toBe(409); // nothing to publish

    const missing = await admin.put('/api/admin/site/pages/about/draft').send({ title: '', body: '' });
    expect(missing.body.error.details.map((d) => d.path).sort()).toEqual(['body', 'title']);

    const actions = (await AuditLog.find({ action: /^admin\.site\./ }).lean()).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['admin.site.draft_save', 'admin.site.publish', 'admin.site.draft_discard']));
  });

  it('says privacy and terms are not legally reviewed until a review of the current version is recorded', async () => {
    const admin = await login((await createAdmin()).email);
    expect((await (await anon()).get('/api/site/pages/privacy')).body.data.legalReview).toEqual({ required: true, reviewed: false, reviewedOn: null });

    const reviewed = await admin.post('/api/admin/site/pages/privacy/legal-review').send({ reviewerName: 'Synthetic Advocate', reviewedOn: '2026-12-01' });
    expect(reviewed.body.data.legalReview).toMatchObject({ required: true, reviewed: true, last: { version: 1, reviewerName: 'Synthetic Advocate' } });
    const pub = (await (await anon()).get('/api/site/pages/privacy')).body.data.legalReview;
    expect(pub).toMatchObject({ required: true, reviewed: true });
    expect(JSON.stringify(pub)).not.toContain('Synthetic Advocate'); // reviewer's name stays internal

    // New text makes the review out of date.
    await admin.put('/api/admin/site/pages/privacy/draft').send(draft({ title: 'Privacy policy' }));
    await admin.post('/api/admin/site/pages/privacy/publish').send({ expectedVersion: 1 }).expect(200);
    expect((await (await anon()).get('/api/site/pages/privacy')).body.data.legalReview.reviewed).toBe(false);

    expect((await admin.post('/api/admin/site/pages/about/legal-review').send({ reviewerName: 'X', reviewedOn: '2026-12-01' })).status).toBe(409);
  });

  it('stores contact settings set by an administrator, with nothing filled in by default', async () => {
    expect((await (await anon()).get('/api/site/settings')).body.data).toEqual({ contactEmail: null, contactNote: null });
    const admin = await login((await createAdmin()).email);
    expect((await admin.put('/api/admin/site/settings').send({ contactEmail: 'not-an-email' })).status).toBe(400);
    await admin.put('/api/admin/site/settings').send({ contactEmail: 'Help@Synthetic.example.org', contactNote: 'Replies within two working days.' }).expect(200);
    expect((await (await anon()).get('/api/site/settings')).body.data).toEqual({ contactEmail: 'help@synthetic.example.org', contactNote: 'Replies within two working days.' });
    await admin.put('/api/admin/site/settings').send({ contactEmail: '' }).expect(200);
    expect((await (await anon()).get('/api/site/settings')).body.data.contactEmail).toBeNull();
  });

  it('lets only administrators edit', async () => {
    const patient = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patient.put('/api/admin/site/pages/about/draft').send(draft())).status).toBe(403);
    expect((await patient.put('/api/admin/site/settings').send({ contactEmail: 'x@example.org' })).status).toBe(403);
    expect((await (await anon()).get('/api/admin/site/pages')).status).toBe(401);
  });

  it('the editor preview reads page text exactly as the server does', () => {
    const samples = [...Object.values(DEFAULT_PAGES).map((p) => p.body), 'a\r\n\r\n* b\n- c\ntext\n## h', '', '   \n\n'];
    for (const body of samples) expect(previewBlocks(body)).toEqual(toBlocks(body));
  });

  it('turns page text into blocks without interpreting HTML', () => {
    expect(toBlocks('<script>alert(1)</script>\n- <b>x</b>')).toEqual([{ type: 'paragraph', text: '<script>alert(1)</script>' }, { type: 'list', items: ['<b>x</b>'] }]);
  });
});
