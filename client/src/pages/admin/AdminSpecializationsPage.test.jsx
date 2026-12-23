import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import AdminSpecializationsPage from './AdminSpecializationsPage.jsx';

const admin = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock('../../services/site.js', async (importOriginal) => ({ ...(await importOriginal()), specializationsAdminApi: admin }));

const rows = [
  { id: 'a', name: 'General Physician', active: true, sortOrder: 10, doctorCount: 3 },
  { id: 'b', name: 'Cardiology', active: true, sortOrder: 20, doctorCount: 0 },
  { id: 'c', name: 'Geriatrics', active: false, sortOrder: 30, doctorCount: 1 },
];

describe('Specialisations admin page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    admin.list.mockResolvedValue(rows);
    admin.update.mockResolvedValue({});
  });

  it('shows doctor counts and status, retires and re-offers, and swaps positions when reordering', async () => {
    renderWithProviders(<AdminSpecializationsPage />);
    expect(await screen.findByText('General Physician')).toBeInTheDocument();
    expect(screen.getByText('Retired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move General Physician up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Cardiology down' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Retire: Cardiology' }));
    await waitFor(() => expect(admin.update).toHaveBeenCalledWith('b', { active: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Offer again: Geriatrics' }));
    await waitFor(() => expect(admin.update).toHaveBeenCalledWith('c', { active: true }));

    admin.update.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Move Cardiology up' }));
    await waitFor(() => expect(admin.update).toHaveBeenCalledTimes(2));
    expect(admin.update).toHaveBeenNthCalledWith(1, 'b', { sortOrder: 10 });
    expect(admin.update).toHaveBeenNthCalledWith(2, 'a', { sortOrder: 20 });
  });

  it('adds a specialisation and shows a duplicate error from the server', async () => {
    renderWithProviders(<AdminSpecializationsPage />);
    const name = await screen.findByLabelText(/^Name/);
    fireEvent.change(name, { target: { value: 'Nephrology' } });
    admin.create.mockResolvedValueOnce({ id: 'd', name: 'Nephrology' });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(admin.create).toHaveBeenCalledWith({ name: 'Nephrology' }));

    const err = Object.assign(new Error('dup'), {
      response: { status: 409, data: { error: { code: 'DUPLICATE_SPECIALIZATION', message: 'Cardiology is already on the list.' } } },
    });
    admin.create.mockRejectedValueOnce(err);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'cardiology' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Cardiology is already on the list.')).toBeInTheDocument();
  });
});
