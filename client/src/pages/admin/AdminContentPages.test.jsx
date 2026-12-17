import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { renderWithProviders } from '../../test/utils.jsx';
import { AdminContentEditorPage } from './AdminContentPages.jsx';

const api = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), review: vi.fn(), publish: vi.fn(), revise: vi.fn(), archive: vi.fn(), markVerified: vi.fn(), remove: vi.fn() }));
vi.mock('../../services/content.js', async (importOriginal) => ({ ...(await importOriginal()), contentAdminApi: api }));
vi.mock('../../hooks/useMeta.js', () => ({
  useMeta: () => ({
    data: {
      healthTopics: [{ key: 'hygiene', label: 'Hygiene', description: 'Keeping clean.', seekCareRequired: false }],
      healthAudiences: [{ key: 'general', label: 'Everyone' }],
    },
  }),
}));

// Synthetic draft: placeholder text, not real health guidance.
const draft = {
  id: 'a1',
  chainId: 'c1',
  version: 1,
  status: 'draft',
  slug: 'synthetic-test-article',
  language: 'en',
  title: 'Synthetic test article',
  summary: 'Placeholder summary for automated tests.',
  topic: 'hygiene',
  topicLabel: 'Hygiene',
  tags: ['test'],
  audience: [{ key: 'general', label: 'Everyone' }],
  sections: [{ heading: 'First section', body: 'Placeholder text.' }],
  warnings: ['Placeholder warning.'],
  seekCare: ['Placeholder danger sign.'],
  sources: [{ name: 'Synthetic source', url: 'https://example.org/source', reference: null, date: '2026-01-10', dateType: 'reviewed' }],
  lastVerifiedOn: '2026-12-01',
  review: null,
  readiness: [{ path: 'review', message: 'A clinician must review this text before it is published.' }],
  versions: [{ id: 'a1', version: 1, status: 'draft' }],
  isSeedData: false,
  publishedAt: null,
};
const approved = {
  ...draft,
  review: { outcome: 'approved', reviewerName: 'Synthetic Reviewer', reviewerQualification: 'MBBS', reviewerRegistration: 'TEST-0000', reviewedOn: '2026-12-01', notes: null, current: true },
  readiness: [],
};
const CHECKS = [
  'The text is supported by the cited sources.',
  'It promotes no unverified traditional remedies, dangerous practices or unsupported treatments.',
  'Home care is presented as support, not treatment, and it says when to get medical help.',
];

const renderEditor = () =>
  renderWithProviders(
    <Routes>
      <Route path="/admin/content/:id" element={<AdminContentEditorPage />} />
    </Routes>,
    { route: '/admin/content/a1' },
  );

beforeEach(() => vi.clearAllMocks());

describe('AdminContentEditorPage', () => {
  it('keeps publishing closed while something required is missing, whatever is ticked', async () => {
    api.get.mockResolvedValue(draft);
    renderEditor();
    expect(await screen.findByText('A clinician must review this text before it is published.')).toBeInTheDocument();
    for (const label of CHECKS) fireEvent.click(screen.getByLabelText(label));
    expect(screen.getByRole('button', { name: 'Publish version 1' })).toBeDisabled();
  });

  it('publishes a reviewed draft only after the three confirmations', async () => {
    api.get.mockResolvedValue(approved);
    api.publish.mockResolvedValue({ ...approved, status: 'published', versions: [{ id: 'a1', version: 1, status: 'published' }] });
    renderEditor();
    expect(await screen.findByText('Everything needed is in place.')).toBeInTheDocument();
    expect(screen.getByText('Approved 1 Dec 2026')).toBeInTheDocument();
    const publish = screen.getByRole('button', { name: 'Publish version 1' });
    fireEvent.click(screen.getByLabelText(CHECKS[0]));
    fireEvent.click(screen.getByLabelText(CHECKS[1]));
    expect(publish).toBeDisabled();
    fireEvent.click(screen.getByLabelText(CHECKS[2]));
    expect(publish).toBeEnabled();
    fireEvent.click(publish);
    await waitFor(() =>
      expect(api.publish).toHaveBeenCalledWith('a1', { confirmSupportedBySources: true, confirmNoUnsupportedTreatments: true, confirmHomeCareDistinguished: true }),
    );
  });
});
