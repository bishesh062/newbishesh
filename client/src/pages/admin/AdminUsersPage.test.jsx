import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import AdminUsersPage from './AdminUsersPage.jsx';

const admin = vi.hoisted(() => ({ users: vi.fn(), setUserStatus: vi.fn(), resetUserMfa: vi.fn() }));
vi.mock('../../services/admin.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, adminApi: { ...real.adminApi, ...admin } };
});
vi.mock('../../hooks/useDebounce.js', () => ({ useDebounce: (v) => v }));

// Synthetic accounts only.
const base = { emailVerified: true, status: 'active', organizationCount: 0, createdAt: '2026-10-01T00:00:00.000Z', lastLoginAt: null, isDemoData: false, mfaEnabled: false };
const users = [
  { ...base, id: 'me', name: 'Admin Self', email: 'self@example.test', roles: ['super_admin'], mfaEnabled: true },
  { ...base, id: 'p1', name: 'Asha Synthetic', email: 'asha@example.test', roles: ['patient'], mfaEnabled: true },
  { ...base, id: 'a2', name: 'Other Admin', email: 'other@example.test', roles: ['super_admin'] },
  { ...base, id: 'd1', name: 'Dr Demo', email: 'demo@example.test', roles: ['doctor'], isDemoData: true, emailVerified: false, organizationCount: 2 },
];
const meta = { page: 1, limit: 20, total: 4, totalPages: 1 };
const row = (name) => screen.getByText(name).closest('tr');
const auth = { auth: { user: { id: 'me' }, isAuthenticated: true } };

describe('Users admin page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    admin.users.mockResolvedValue({ items: users, meta });
  });

  it('shows roles and badges, and offers no actions on your own account or status changes for other admins', async () => {
    renderWithProviders(<AdminUsersPage />, auth);
    await screen.findByText('Asha Synthetic');
    expect(within(row('Admin Self')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(row('Other Admin')).queryByRole('button', { name: 'Change status' })).not.toBeInTheDocument();
    expect(within(row('Asha Synthetic')).getByText('Two-factor')).toBeInTheDocument();
    expect(within(row('Dr Demo')).getByText('Demo data')).toBeInTheDocument();
    expect(within(row('Dr Demo')).getByText(/email unverified/)).toBeInTheDocument();
    expect(within(row('Dr Demo')).getByText('2 org')).toBeInTheDocument();
    expect(within(row('Dr Demo')).queryByRole('button', { name: /Reset two-factor/ })).not.toBeInTheDocument();
  });

  it('sends filters to the server and resets to the first page', async () => {
    renderWithProviders(<AdminUsersPage />, auth);
    await screen.findByText('Asha Synthetic');
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'doctor' } });
    fireEvent.change(screen.getByLabelText('Search name or email'), { target: { value: 'demo' } });
    await waitFor(() => expect(admin.users).toHaveBeenLastCalledWith({ q: 'demo', role: 'doctor', page: 1 }));
  });

  it('resets two-factor only with a reason and the identity check confirmed', async () => {
    admin.resetUserMfa.mockResolvedValue({});
    renderWithProviders(<AdminUsersPage />, auth);
    await screen.findByText('Asha Synthetic');
    fireEvent.click(screen.getByRole('button', { name: 'Reset two-factor sign-in for Asha Synthetic' }));

    const dialog = await screen.findByRole('dialog');
    const reset = within(dialog).getByRole('button', { name: 'Reset' });
    expect(reset).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/^Reason and how identity was checked/), { target: { value: '  Video call with ID card, ticket 42  ' } });
    expect(reset).toBeDisabled();
    fireEvent.click(within(dialog).getByLabelText(/I have confirmed this person's identity outside the platform/));
    expect(reset).toBeEnabled();
    fireEvent.click(reset);
    await waitFor(() => expect(admin.resetUserMfa).toHaveBeenCalledWith('p1', { reason: 'Video call with ID card, ticket 42' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('changes a status with an optional reason and shows a server error in the dialog', async () => {
    admin.setUserStatus.mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 409, data: { error: { code: 'CONFLICT', message: 'Synthetic conflict.' } } } }));
    renderWithProviders(<AdminUsersPage />, auth);
    await screen.findByText('Asha Synthetic');
    fireEvent.click(within(row('Asha Synthetic')).getByRole('button', { name: 'Change status' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Status'), { target: { value: 'suspended' } });
    fireEvent.click(save);
    expect(await within(dialog).findByText('Synthetic conflict.')).toBeInTheDocument();
    expect(admin.setUserStatus).toHaveBeenCalledWith('p1', { status: 'suspended' });
  });
});
