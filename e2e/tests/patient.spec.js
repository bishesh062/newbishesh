/** Patient registration, email confirmation, sign-in and expense tracking, through the real pages. */
import { expect, expectAccessible, field, latestEmail, pathOf, resetData, signIn, test } from '../support/fixtures.js';

test.beforeEach(async () => {
  await resetData();
});

test('a patient registers, confirms their email, signs in and records an expense', async ({ page }) => {
  const email = `e2e.patient.${Date.now()}@example.test`;
  const password = 'Synthetic-Passw0rd1';

  await page.goto('/register');
  await expectAccessible(page, 'Patient registration');
  await field(page, 'Full name').fill('Synthetic E2E Patient');
  await field(page, 'Email').fill(email);
  await field(page, 'Mobile number').fill('9800000001');
  await page.getByLabel(/^Password/).fill(password);
  await page.getByLabel(/^Confirm password/).fill(password);
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  const mail = await latestEmail(email);
  const verifyLink = mail.links.find((l) => l.includes('verify-email'));
  expect(verifyLink).toBeTruthy();
  await page.goto(pathOf(verifyLink));
  await expect(page.getByText(/verified|confirmed/i).first()).toBeVisible();

  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/patient/);
  await expectAccessible(page, 'Patient overview');

  await page.goto('/patient/expenses');
  await page.getByRole('button', { name: 'Add expense' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Category' }).selectOption({ index: 1 });
  await dialog.getByRole('spinbutton', { name: 'Amount (Rs)' }).fill('750');
  await field(dialog, 'Paid to (optional)').fill('Synthetic Lab');
  await dialog.getByRole('button', { name: 'Add expense' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Synthetic Lab').first()).toBeVisible();
  await expect(page.getByText(/750/).first()).toBeVisible();
  await expectAccessible(page, 'Expenses');
});
