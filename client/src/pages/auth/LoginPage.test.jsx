import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { renderWithProviders } from '../../test/utils.jsx';
import LoginPage from './LoginPage.jsx';

const account = { user: { id: 'u1' }, portals: [{ path: '/patient' }] };
const renderLogin = (auth) =>
  renderWithProviders(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/patient" element={<p>Patient home</p>} />
      <Route path="/account" element={<p>Account page</p>} />
    </Routes>,
    { route: '/login', auth },
  );

async function passwordStep() {
  fireEvent.change(screen.getByRole('textbox', { name: /^Email/ }), { target: { value: 'a@example.test' } });
  fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'secret-pass' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  return screen.findByRole('heading', { name: 'Two-factor sign-in' });
}

describe('Sign in with two-factor sign-in', () => {
  it('asks for a code after the password and starts the session only after it', async () => {
    const login = vi.fn().mockResolvedValue({ mfaRequired: true, mfaToken: 'challenge-token-123456' });
    const verifyMfa = vi.fn().mockResolvedValue({ ...account, accessToken: 't' });
    const startSession = vi.fn((data) => data);
    renderLogin({ login, verifyMfa, startSession });
    await passwordStep();
    expect(startSession).not.toHaveBeenCalled();

    // A malformed code is caught before anything is sent.
    fireEvent.change(screen.getByRole('textbox', { name: /6-digit code/ }), { target: { value: '12ab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByText('Enter the 6-digit code from your app.')).toBeInTheDocument();
    expect(verifyMfa).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox', { name: /6-digit code/ }), { target: { value: '123 456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByText('Patient home')).toBeInTheDocument();
    expect(verifyMfa).toHaveBeenCalledWith({ mfaToken: 'challenge-token-123456', code: '123456' });
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('shows how many recovery codes are left before the session starts', async () => {
    const login = vi.fn().mockResolvedValue({ mfaRequired: true, mfaToken: 'challenge-token-123456' });
    const verifyMfa = vi.fn().mockResolvedValue({ ...account, accessToken: 't', recoveryCodesLeft: 2 });
    const startSession = vi.fn((data) => data);
    renderLogin({ login, verifyMfa, startSession });
    await passwordStep();
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Recovery code/ }), { target: { value: 'ABCDE-FGHJK' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByText(/You have 2 left/)).toBeInTheDocument();
    expect(startSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Account settings' }));
    expect(await screen.findByText('Account page')).toBeInTheDocument();
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('goes back to the password step when the attempt has expired', async () => {
    const login = vi.fn().mockResolvedValue({ mfaRequired: true, mfaToken: 'challenge-token-123456' });
    const expired = Object.assign(new Error('expired'), { response: { status: 401, data: { error: { code: 'MFA_CHALLENGE_EXPIRED', message: 'This sign-in has expired. Please enter your email and password again.' } } } });
    renderLogin({ login, verifyMfa: vi.fn().mockRejectedValue(expired) });
    await passwordStep();
    fireEvent.change(screen.getByRole('textbox', { name: /6-digit code/ }), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByText(/This sign-in has expired/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument());
  });
});
