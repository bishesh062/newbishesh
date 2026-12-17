import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { renderWithProviders } from '../../test/utils.jsx';
import { HealthArticlePage, HealthInfoPage } from './HealthInfoPages.jsx';

const api = vi.hoisted(() => ({ list: vi.fn(), topics: vi.fn(), get: vi.fn() }));
vi.mock('../../services/content.js', async (importOriginal) => ({ ...(await importOriginal()), healthContentApi: api }));
vi.mock('../../hooks/useMeta.js', () => ({ useMeta: () => ({ data: { healthAudiences: [{ key: 'general', label: 'Everyone' }] } }) }));

const TOPICS = [
  { key: 'hydration', label: 'Fluids and dehydration', description: 'Drinking enough.', count: 0 },
  { key: 'hygiene', label: 'Hygiene', description: 'Keeping clean.', count: 0 },
];

// Synthetic test article: not real health guidance.
const article = {
  id: 'a1',
  slug: 'synthetic-test-article',
  title: 'Synthetic test article',
  summary: 'Placeholder summary for automated tests.',
  topic: 'hydration',
  topicLabel: 'Fluids and dehydration',
  language: 'en',
  audience: [{ key: 'general', label: 'Everyone' }],
  sections: [
    { heading: 'First section', body: 'A paragraph with <script>alert(1)</script> in it.\n\n- First point\n- Second point' },
  ],
  warnings: ['Placeholder warning.'],
  seekCare: ['Placeholder danger sign.'],
  sources: [
    { name: 'Synthetic source', url: 'https://example.org/source', reference: null, date: '2026-01-10', dateType: 'reviewed' },
    { name: 'Printed reference', url: null, reference: 'Test handbook, page 4', date: null, dateType: null },
  ],
  lastVerifiedOn: '2026-12-01',
  review: { reviewerName: 'Synthetic Reviewer', reviewerQualification: 'MBBS', reviewedOn: '2026-11-30' },
  version: 2,
  publishedAt: '2026-12-02T04:00:00.000Z',
  isSeedData: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.topics.mockResolvedValue(TOPICS);
  api.list.mockResolvedValue({ items: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } });
});

describe('HealthInfoPage', () => {
  it('says honestly that nothing is published yet and keeps emergency help one click away', async () => {
    renderWithProviders(<HealthInfoPage />, { route: '/health' });
    expect(await screen.findByText('No health information published yet')).toBeInTheDocument();
    expect(screen.getByText(/do not wait for information here/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Emergency help' })).toHaveAttribute('href', '/emergency');
    expect(screen.getByRole('button', { name: /Fluids and dehydration/ })).toBeInTheDocument();
  });

  it('lists published articles with their review and verification dates', async () => {
    api.topics.mockResolvedValue([{ ...TOPICS[0], count: 1 }, TOPICS[1]]);
    api.list.mockResolvedValue({ items: [{ ...article, reviewedOn: '2026-11-30' }], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } });
    renderWithProviders(<HealthInfoPage />, { route: '/health' });
    const link = await screen.findByRole('link', { name: 'Synthetic test article' });
    expect(link).toHaveAttribute('href', '/health/synthetic-test-article');
    expect(screen.getByText(/Clinician reviewed 30 Nov 2026/)).toBeInTheDocument();
    expect(screen.getByText('Demo data')).toBeInTheDocument();
  });
});

describe('HealthArticlePage', () => {
  const renderArticle = () =>
    renderWithProviders(
      <Routes>
        <Route path="/health/:slug" element={<HealthArticlePage />} />
      </Routes>,
      { route: '/health/synthetic-test-article' },
    );

  it('shows the article as plain text, with sources, review details and when to get help', async () => {
    api.get.mockResolvedValue(article);
    const { container } = renderArticle();
    expect(await screen.findByRole('heading', { level: 1, name: 'Synthetic test article' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('synthetic-test-article');

    // Text is never interpreted as HTML.
    expect(screen.getByText(/A paragraph with <script>alert\(1\)<\/script> in it\./)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('First point').tagName).toBe('LI');

    const seekCare = screen.getByRole('region', { name: 'Get medical help if' });
    expect(within(seekCare).getByText('Placeholder danger sign.')).toBeInTheDocument();
    expect(within(seekCare).getByRole('link', { name: 'Emergency help' })).toHaveAttribute('href', '/emergency');
    expect(screen.getByRole('region', { name: 'Important' })).toHaveTextContent('Placeholder warning.');

    const sources = screen.getByRole('region', { name: 'Sources' });
    const external = within(sources).getByRole('link', { name: /Synthetic source/ });
    expect(external).toHaveAttribute('href', 'https://example.org/source');
    expect(external).toHaveAttribute('target', '_blank');
    expect(external).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(sources).getByText('Test handbook, page 4')).toBeInTheDocument();
    expect(within(sources).getByText('Reviewed 10 Jan 2026')).toBeInTheDocument();

    expect(screen.getByText(/Reviewed by Synthetic Reviewer, MBBS, on 30 Nov 2026/)).toBeInTheDocument();
    expect(screen.getByText('Checked against sources: 1 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Demo data')).toBeInTheDocument();
  });

  it('explains when an article is no longer available', async () => {
    api.get.mockRejectedValue({ response: { status: 404, data: { error: { code: 'NOT_FOUND', message: 'Article not found' } } } });
    renderArticle();
    expect(await screen.findByText('This article is not available')).toBeInTheDocument();
  });
});
