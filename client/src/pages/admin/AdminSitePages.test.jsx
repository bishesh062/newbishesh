import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { renderWithProviders } from '../../test/utils.jsx';
import { AdminSitePageEditor } from './AdminSitePages.jsx';

const admin = vi.hoisted(() => ({ page: vi.fn(), saveDraft: vi.fn(), publish: vi.fn(), discardDraft: vi.fn(), legalReview: vi.fn(), version: vi.fn() }));
vi.mock('../../services/site.js', async (importOriginal) => ({ ...(await importOriginal()), siteAdminApi: admin }));

const published = { title: 'About', intro: '', body: '## Old heading\nOld text.', version: 2, publishedAt: '2026-12-01T00:00:00Z', publishedBy: 'Admin' };
const pageData = (over = {}) => ({ slug: 'about', published, draft: null, legalReview: { required: false, last: null }, revisions: [{ version: 2, title: 'About', publishedAt: published.publishedAt }, { version: 1, title: 'About', publishedAt: '2026-11-01T00:00:00Z' }], ...over });

const renderEditor = () =>
  renderWithProviders(
    <Routes>
      <Route path="/admin/site/:slug" element={<AdminSitePageEditor />} />
    </Routes>,
    { route: '/admin/site/about' },
  );

describe('Site page editor', () => {
  beforeEach(() => vi.clearAllMocks());

  it('previews as you type, saves a draft, and publishes only a saved draft against the version it started from', async () => {
    admin.page.mockResolvedValue(pageData());
    renderEditor();
    const body = await screen.findByLabelText(/^Page text/);
    const publish = screen.getByRole('button', { name: 'Publish' });
    expect(publish).toBeDisabled(); // nothing saved yet

    fireEvent.change(body, { target: { value: '## New heading\n- First point' } });
    const preview = screen.getByRole('heading', { name: 'Preview' }).closest('section');
    expect(within(preview).getByRole('heading', { name: 'New heading' })).toBeInTheDocument();
    expect(within(preview).getByText('First point')).toBeInTheDocument();
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();

    const draft = { title: 'About', intro: '', body: '## New heading\n- First point', updatedAt: '2026-12-20T00:00:00Z', updatedBy: 'Admin' };
    admin.saveDraft.mockResolvedValue(pageData({ draft }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(admin.saveDraft).toHaveBeenCalledWith('about', { title: 'About', intro: '', body: '## New heading\n- First point' }));

    admin.publish.mockResolvedValue(pageData({ published: { ...published, ...draft, version: 3 } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish version 3' }));
    await waitFor(() => expect(admin.publish).toHaveBeenCalledWith('about', { expectedVersion: 2 }));
  });

  it('lists published versions and opens an old one', async () => {
    admin.page.mockResolvedValue(pageData());
    admin.version.mockResolvedValue({ slug: 'about', version: 1, title: 'First about', intro: '', body: 'First text.', publishedAt: '2026-11-01T00:00:00Z' });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'View version 1' }));
    expect(await screen.findByText('First text.')).toBeInTheDocument();
    expect(admin.version).toHaveBeenCalledWith('about', 1);
  });
});
