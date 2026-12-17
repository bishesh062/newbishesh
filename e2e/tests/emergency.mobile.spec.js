/**
 * Emergency help on a phone, without an account (master specification: "Emergency assistance must
 * be accessible without login", "particularly usable on mobile devices", "Always request
 * permission before accessing browser location").
 */
import { expect, expectAccessible, fixture, resetData, test } from '../support/fixtures.js';

test.beforeEach(async () => {
  await resetData();
});

test('shows what to do at once, asks for location only when asked, and lists the nearest verified hospital', async ({ page, context }) => {
  await fixture('POST', '/organization', { type: 'hospital', name: 'Synthetic Teaching Hospital', emergencyPhone: '+97714111111' });
  await fixture('POST', '/organization', { type: 'hospital', name: 'Synthetic Unverified Clinic', verified: false });
  // Count location requests made by the page.
  await page.addInitScript(() => {
    window.__locationRequests = 0;
    const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...args) => {
      window.__locationRequests += 1;
      return original(...args);
    };
  });
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 27.7, longitude: 85.32 });

  await page.goto('/emergency');
  await expect(page).toHaveURL(/\/emergency$/); // no sign-in step
  await expect(page.getByRole('heading', { level: 1, name: 'Emergency help' })).toBeVisible();
  await expect(page.getByText('call emergency services now')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What to do while you get help' })).toBeVisible();
  expect(await page.evaluate(() => window.__locationRequests)).toBe(0);

  await page.getByRole('button', { name: 'Use my location' }).click();
  const list = page.getByRole('list', { name: 'Hospitals found' });
  await expect(list.getByText('Synthetic Teaching Hospital')).toBeVisible();
  await expect(list.getByText('Synthetic Unverified Clinic')).toHaveCount(0);
  await expect(list.locator('a[href="tel:+97714111111"]').first()).toBeVisible();
  expect(await page.evaluate(() => window.__locationRequests)).toBe(1);

  // Nothing is wider than the phone screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAccessible(page, 'Emergency page (phone)');
  await page.screenshot({ path: 'test-results/screens/emergency-phone.png', fullPage: true });
});

test('keeps the instructions on screen when the server cannot be reached', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/emergency');
  await expect(page.getByRole('heading', { level: 1, name: 'Emergency help' })).toBeVisible();
  await expect(page.getByText('Press firmly on any heavy bleeding with a clean cloth.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What to do while you get help' })).toBeVisible();
});

test('the symptom checker gives emergency guidance for a danger sign without waiting for the server', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/symptom-checker');
  await page.getByLabel(/chest pain, pressure or tightness/i).check();
  await page.getByRole('button', { name: /get emergency guidance/i }).click();
  await expect(page.getByRole('heading', { name: /get emergency help now/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /emergency contacts & nearest hospitals/i })).toHaveAttribute('href', '/emergency');
  await page.screenshot({ path: 'test-results/screens/symptom-emergency-phone.png', fullPage: true });
});
