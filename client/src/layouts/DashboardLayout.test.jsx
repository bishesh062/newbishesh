import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/utils.jsx';
import { api } from '../services/api.js';
import { DashboardLayout } from './DashboardLayout.jsx';

const user = { id: 'u1', name: 'Synthetic Patient', email: 'synthetic.patient@example.test', roles: ['patient'], emailVerified: true };

describe('DashboardLayout account menu', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, 'get').mockImplementation(async (url) => ({ data: url.includes('unread') ? { data: { count: 0 } } : { data: [], meta: { total: 0 } } }));
  });

  it('has a name on every screen size, opens as a disclosure and closes with Escape, returning focus', async () => {
    const u = userEvent.setup();
    renderWithProviders(<DashboardLayout portalLabel="Patient" nav={[]} />, { auth: { user, account: { user, memberships: [] }, isAuthenticated: true, status: 'authenticated', hasRole: (r) => r === 'patient' } });

    const button = screen.getByRole('button', { name: 'Synthetic Patient, account menu' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await u.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const settings = screen.getByRole('link', { name: 'Account settings' });
    expect(document.getElementById(button.getAttribute('aria-controls'))).toContainElement(settings);

    await u.keyboard('{Escape}');
    expect(screen.queryByRole('link', { name: 'Account settings' })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });
});
