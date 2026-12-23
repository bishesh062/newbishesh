/**
 * Two-factor sign-in through the real pages: a patient turns it on with an authenticator code
 * (computed here from the setup key, as an app would), saves the recovery codes, then signs in
 * with a code and later with a recovery code. Synthetic account only.
 */
import { codeAt, stepAt } from '../../server/src/modules/auth/totp.js';
import { expect, expectAccessible, fixture, resetData, signIn, signOut, test } from '../support/fixtures.js';

test.beforeEach(async () => {
  await resetData();
});

const passwordStep = async (page, email, password) => {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Two-factor sign-in' })).toBeVisible();
};

test('a patient turns on two-factor sign-in, then signs in with a code and with a recovery code', async ({ page }) => {
  const account = await fixture('POST', '/users', { roles: ['patient'], name: 'Synthetic Two Factor Patient' });
  await signIn(page, account.email, account.password);

  // Setup: password, then the key (as an authenticator app would read it from the QR code).
  await page.goto('/account');
  await page.getByLabel(/^Your password/).fill(account.password);
  await page.getByRole('button', { name: 'Set up two-factor sign-in' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  await expectAccessible(page, 'two-factor setup');
  const secret = (await page.getByLabel('Setup key').textContent()).replace(/\s/g, '');
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  // The current code. The server accepts one 30-second step either side, so crossing a step
  // boundary between here and the server does not matter; the sign-in below uses the next step's
  // code, which is always newer than this one (each code is accepted once).
  await page.getByRole('textbox', { name: '6-digit code' }).fill(codeAt(secret, stepAt()));
  await page.getByRole('button', { name: 'Turn on' }).click();

  // Recovery codes, shown once; "Done" waits until the person says they saved them.
  const codeItems = page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
  await expect(codeItems).toHaveCount(10);
  const codes = await codeItems.allTextContents();
  expect(codes).toHaveLength(10);
  await expectAccessible(page, 'recovery codes');
  await expect(page.getByRole('button', { name: 'Done' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'I have saved these codes' }).check();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(/10 recovery code\(s\) left/)).toBeVisible();

  // Sign in again: the password alone is not enough.
  await page.goto('/patient');
  await signOut(page);
  await passwordStep(page, account.email, account.password);
  await expectAccessible(page, 'second factor');
  await page.getByRole('textbox', { name: '6-digit code' }).fill('000000' === codeAt(secret, stepAt()) ? '111111' : '000000');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page.getByText(/That code is not right\. 4 attempt\(s\) left\./)).toBeVisible();
  await page.getByRole('textbox', { name: '6-digit code' }).fill(codeAt(secret, stepAt() + 1));
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page).toHaveURL(/\/patient/);

  // And with a recovery code, which then stops working.
  await signOut(page);
  await passwordStep(page, account.email, account.password);
  await page.getByRole('button', { name: 'Use a recovery code instead' }).click();
  await page.getByRole('textbox', { name: 'Recovery code' }).fill(codes[0]);
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Signed in with a recovery code' })).toBeVisible();
  await expect(page.getByText(/You have 9 left/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/patient/);
});
