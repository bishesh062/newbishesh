/** Automated accessibility checks (axe, WCAG 2.1 A/AA) on the public pages, desktop size. */
import { expect, expectAccessible, fixture, resetData, test } from '../support/fixtures.js';

const PAGES = [
  ['/', 'Home'],
  ['/emergency', 'Emergency help'],
  ['/symptom-checker', 'Symptom checker'],
  ['/doctors', 'Doctor directory'],
  ['/hospitals', 'Hospital directory'],
  ['/pharmacies', 'Pharmacy directory'],
  ['/medicines', 'Medicine search'],
  ['/health', 'Health information'],
  ['/login', 'Sign in'],
  ['/register', 'Patient registration'],
  ['/register/doctor', 'Doctor registration'],
  ['/register/organization', 'Hospital or pharmacy registration'],
  ['/about', 'About'],
  ['/privacy', 'Privacy'],
];

test.beforeAll(async () => {
  await resetData();
  await fixture('POST', '/doctor', { name: 'Synthetic Directory Doctor' });
  await fixture('POST', '/organization', { type: 'hospital', name: 'Synthetic Directory Hospital' });
  await fixture('POST', '/organization', { type: 'pharmacy', name: 'Synthetic Directory Pharmacy' });
  await fixture('POST', '/medicine', { genericName: 'Synthetic Paracetamol' });
});

for (const [path, name] of PAGES) {
  test(`${name} (${path}) has no serious accessibility problems`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectAccessible(page, name);
  });
}
