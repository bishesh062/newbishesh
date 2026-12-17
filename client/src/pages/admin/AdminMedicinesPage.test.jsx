import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import AdminMedicinesPage from './AdminMedicinesPage.jsx';

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock('../../services/pharmacy.js', async (importOriginal) => ({ ...(await importOriginal()), adminMedicinesApi: api }));

const suggestion = {
  id: 'm1',
  name: 'Amoxicillin 500 mg capsule',
  genericName: 'Amoxicillin',
  brandNames: ['Amoxil'],
  strength: '500 mg',
  form: 'capsule',
  route: 'oral',
  category: null,
  requiresPrescription: true,
  controlled: false,
  description: null,
  sources: [],
  status: 'draft',
  publishedAt: null,
  updatedAt: '2026-12-10T10:00:00Z',
  isDemoData: false,
  suggestedBy: { organizationId: 'o1', organizationName: 'Test Pharmacy (synthetic)', note: 'We stock this', at: '2026-12-09T10:00:00Z' },
};

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue({ items: [suggestion], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } });
  api.update.mockResolvedValue({ ...suggestion, status: 'published' });
  api.create.mockImplementation(async (body) => ({ ...suggestion, ...body, id: 'm2' }));
});

describe('AdminMedicinesPage', () => {
  it('lists pharmacy suggestions and will not publish one without a source', async () => {
    renderWithProviders(<AdminMedicinesPage />);
    const row = (await screen.findByText('Amoxicillin 500 mg capsule')).closest('tr');
    expect(within(row).getByText('Test Pharmacy (synthetic)')).toBeInTheDocument();
    expect(within(row).getByText('None')).toBeInTheDocument(); // no sources yet

    fireEvent.click(within(row).getByRole('button', { name: 'Review' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Suggested by Test Pharmacy \(synthetic\)/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Status/), { target: { value: 'published' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Add at least one source before publishing.')).toBeInTheDocument();
    expect(api.update).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add source' }));
    fireEvent.change(within(dialog).getByLabelText(/^Source name/), { target: { value: 'National formulary (synthetic test source)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    const [id, body] = api.update.mock.calls[0];
    expect(id).toBe('m1');
    expect(body).toMatchObject({ status: 'published', brandNames: ['Amoxil'], sources: [{ name: 'National formulary (synthetic test source)', url: '' }] });
  });

  it('always marks a controlled medicine as needing a prescription', async () => {
    renderWithProviders(<AdminMedicinesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add medicine' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Generic name/), { target: { value: 'Morphine' } });
    const rx = within(dialog).getByLabelText(/^Prescription needed/);
    fireEvent.click(rx); // untick
    expect(rx).not.toBeChecked();
    fireEvent.click(within(dialog).getByLabelText(/^Controlled medicine/));
    expect(rx).toBeChecked();
    expect(rx).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0]).toMatchObject({ genericName: 'Morphine', controlled: true, requiresPrescription: true, status: 'draft', sources: [] });
  });
});
