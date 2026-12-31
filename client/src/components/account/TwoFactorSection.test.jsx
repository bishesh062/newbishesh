import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import { TwoFactorSection } from './TwoFactorSection.jsx';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../services/api.js', async (importOriginal) => ({ ...(await importOriginal()), api }));
const qr = vi.hoisted(() => ({ toDataURL: vi.fn(async () => 'data:image/png;base64,c3ludGhldGlj') }));
vi.mock('qrcode', () => qr);

const ok = (data) => ({ data: { success: true, data } });
const fail = (status, code, message, details) =>
  Object.assign(new Error(message), { response: { status, data: { success: false, error: { code, message, details } } } });
// Synthetic secret and codes; nothing here belongs to a real account.
const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const CODES = Array.from({ length: 10 }, (_, i) => `AAAA${i}-BBBB${i}`);

function routes(map) {
  api.get.mockImplementation(async (url) => map[`GET ${url}`]());
  api.post.mockImplementation(async (url, body) => map[`POST ${url}`](body));
}

describe('Two-factor sign-in settings', () => {
  beforeEach(() => vi.clearAllMocks());

  it('explains that it is unavailable when the server has no key, and offers no button', async () => {
    routes({ 'GET /auth/mfa': () => ok({ enabled: false, available: false }) });
    renderWithProviders(<TwoFactorSection />);
    expect(await screen.findByText(/not available on this server yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('sets up with the password, draws the QR code locally, turns on with a code and shows the recovery codes once', async () => {
    let enabled = false;
    const reloadAccount = vi.fn(async () => {});
    routes({
      'GET /auth/mfa': () => ok(enabled ? { enabled: true, available: true, enabledAt: '2026-12-31T00:00:00.000Z', recoveryCodesLeft: 10 } : { enabled: false, available: true }),
      'POST /auth/mfa/setup': () => ok({ secret: SECRET, otpauthUri: `otpauth://totp/Synthetic?secret=${SECRET}` }),
      'POST /auth/mfa/enable': (body) => {
        if (body.code !== '123456') throw fail(400, 'INVALID_MFA_CODE', 'That code is not right.');
        enabled = true;
        return ok({ recoveryCodes: CODES });
      },
    });
    renderWithProviders(<TwoFactorSection />, { auth: { reloadAccount } });

    const start = await screen.findByRole('button', { name: 'Set up two-factor sign-in' });
    expect(start).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Your password/), { target: { value: 'synthetic-password' } });
    fireEvent.click(start);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/auth/mfa/setup', { password: 'synthetic-password' }));

    expect(await screen.findByLabelText('Setup key')).toHaveTextContent('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP');
    expect(await screen.findByRole('img', { name: 'QR code for your authenticator app' })).toHaveAttribute('src', 'data:image/png;base64,c3ludGhldGlj');
    expect(qr.toDataURL).toHaveBeenCalledWith(`otpauth://totp/Synthetic?secret=${SECRET}`, expect.any(Object));

    const turnOn = screen.getByRole('button', { name: 'Turn on' });
    const code = screen.getByLabelText(/^6-digit code/);
    fireEvent.change(code, { target: { value: '12345' } });
    expect(turnOn).toBeDisabled();
    fireEvent.change(code, { target: { value: '000 000' } });
    fireEvent.click(turnOn);
    expect(await screen.findByText('That code is not right.')).toBeInTheDocument();

    fireEvent.change(code, { target: { value: '123 456' } });
    fireEvent.click(turnOn);
    const list = await screen.findByRole('list', { name: 'Recovery codes' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(api.post).toHaveBeenLastCalledWith('/auth/mfa/enable', { code: '123456' });
    expect(reloadAccount).toHaveBeenCalled();

    const done = screen.getByRole('button', { name: 'Done' });
    expect(done).toBeDisabled();
    fireEvent.click(screen.getByLabelText('I have saved these codes'));
    fireEvent.click(done);
    expect(await screen.findByText(/10 recovery code\(s\) left/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Recovery codes' })).not.toBeInTheDocument();
  });

  it('copies the recovery codes with an explanation of what they are', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    routes({
      'GET /auth/mfa': () => ok({ enabled: true, available: true, enabledAt: '2026-12-01T00:00:00.000Z', recoveryCodesLeft: 2 }),
      'POST /auth/mfa/recovery-codes': () => ok({ recoveryCodes: CODES }),
    });
    renderWithProviders(<TwoFactorSection />);
    expect(await screen.findByText(/running out of recovery codes/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Make new recovery codes' }));
    const submit = screen.getByRole('button', { name: 'Make new codes' });
    fireEvent.change(screen.getByLabelText(/^Your password/), { target: { value: 'synthetic-password' } });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^6-digit code from your app/), { target: { value: '654321' } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/auth/mfa/recovery-codes', { password: 'synthetic-password', code: '654321' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    const copied = writeText.mock.calls[0][0];
    expect(copied).toMatch(/^Recovery codes for two-factor sign-in\. Each code works once\./);
    for (const c of CODES) expect(copied).toContain(c);
  });

  it('turns off with the password and a recovery code, and shows a wrong-password error on the field', async () => {
    let enabled = true;
    const reloadAccount = vi.fn(async () => {});
    routes({
      'GET /auth/mfa': () => ok(enabled ? { enabled: true, available: true, enabledAt: '2026-12-01T00:00:00.000Z', recoveryCodesLeft: 8 } : { enabled: false, available: true }),
      'POST /auth/mfa/disable': (body) => {
        if (body.password !== 'synthetic-password') throw fail(400, 'VALIDATION_ERROR', 'Check the form.', [{ path: 'password', message: 'Password is incorrect' }]);
        enabled = false;
        return ok({ enabled: false });
      },
    });
    renderWithProviders(<TwoFactorSection />, { auth: { reloadAccount } });

    fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    fireEvent.change(screen.getByLabelText(/^Recovery code/), { target: { value: '  AAAA1-BBBB1 ' } });
    fireEvent.change(screen.getByLabelText(/^Your password/), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByText('Password is incorrect')).toBeInTheDocument();
    expect(api.post).toHaveBeenLastCalledWith('/auth/mfa/disable', { password: 'wrong', recoveryCode: 'AAAA1-BBBB1' });

    fireEvent.change(screen.getByLabelText(/^Your password/), { target: { value: 'synthetic-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByRole('button', { name: 'Set up two-factor sign-in' })).toBeInTheDocument();
    expect(reloadAccount).toHaveBeenCalled();
  });
});
