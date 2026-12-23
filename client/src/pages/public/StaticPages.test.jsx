import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import { ContactPage, PrivacyPage } from './StaticPages.jsx';

const site = vi.hoisted(() => ({ page: vi.fn(), settings: vi.fn() }));
vi.mock('../../services/site.js', async (importOriginal) => ({ ...(await importOriginal()), siteApi: site }));

const page = (over = {}) => ({
  slug: 'privacy',
  title: 'Privacy policy',
  intro: null,
  blocks: [{ type: 'heading', text: 'Information we collect' }, { type: 'list', items: ['<b>Account</b> details'] }, { type: 'paragraph', text: 'Synthetic paragraph.' }],
  version: 3,
  publishedAt: '2026-12-01T00:00:00Z',
  legalReview: { required: true, reviewed: false, reviewedOn: null },
  ...over,
});

describe('Site pages from the database', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders the published text as plain text and says when legal review is missing', async () => {
    site.page.mockResolvedValue(page());
    renderWithProviders(<PrivacyPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Information we collect' })).toBeInTheDocument();
    expect(screen.getByText('<b>Account</b> details')).toBeInTheDocument(); // never interpreted as HTML
    expect(screen.getByText(/has not been reviewed by a lawyer/)).toBeInTheDocument();
    expect(screen.getByText(/Version 3, published/)).toBeInTheDocument();
    expect(site.page).toHaveBeenCalledWith('privacy');
  });

  it('drops the draft notice once the current version has a legal review', async () => {
    site.page.mockResolvedValue(page({ legalReview: { required: true, reviewed: true, reviewedOn: '2026-12-05T00:00:00Z' } }));
    renderWithProviders(<PrivacyPage />);
    expect(await screen.findByText(/legal review recorded/)).toBeInTheDocument();
    expect(screen.queryByText(/has not been reviewed by a lawyer/)).not.toBeInTheDocument();
  });

  it('shows the emergency notice and the contact address set by an administrator, or says none is set', async () => {
    site.page.mockResolvedValue(page({ slug: 'contact', title: 'Contact', legalReview: { required: false } }));
    site.settings.mockResolvedValue({ contactEmail: null, contactNote: null });
    const first = renderWithProviders(<ContactPage />);
    expect(await screen.findByText('No contact address has been published yet.')).toBeInTheDocument();
    expect(screen.getByRole('alert', { name: '' })).toHaveTextContent(/Medical emergency/);
    first.unmount();

    site.settings.mockResolvedValue({ contactEmail: 'help@synthetic.example.org', contactNote: 'Replies within two working days.' });
    renderWithProviders(<ContactPage />);
    expect(await screen.findByRole('link', { name: 'help@synthetic.example.org' })).toHaveAttribute('href', 'mailto:help@synthetic.example.org');
    expect(screen.getByText('Replies within two working days.')).toBeInTheDocument();
  });
});
