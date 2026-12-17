/**
 * Helpers shared by the end-to-end tests: talk to the test-only fixture server, sign in through
 * the real login page, and run accessibility checks with axe.
 */
import { test as base, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Test pages may only talk to this machine: requests to outside services (map tiles, fonts, anything
 * else) are blocked, so tests are private and repeatable and show the app copes without them.
 */
const blockOutsideRequests = (target) => target.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname), (route) => route.abort('blockedbyclient'));

export const test = base.extend({
  page: async ({ page }, use) => {
    await blockOutsideRequests(page);
    await use(page);
  },
  /**
   * openAs(account) opens a separate browser (own cookies and storage) signed in as { email, password }.
   * Flows between people (doctor and patient, pharmacy and patient) run side by side, as on two devices.
   * Every browser opened this way is closed after the test.
   */
  openAs: async ({ browser, baseURL }, use) => {
    const contexts = [];
    await use(async (account) => {
      const context = await browser.newContext({ baseURL });
      contexts.push(context);
      await blockOutsideRequests(context);
      const page = await context.newPage();
      await signIn(page, account.email, account.password);
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
  },
});
export { expect };

export const PASSWORD = 'Synthetic-Passw0rd1';
export const PDF = { name: 'synthetic-document.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n') };

const FIXTURES = 'http://127.0.0.1:4311';

export async function fixture(method, path, body) {
  const res = await fetch(`${FIXTURES}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Fixture ${method} ${path} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export const resetData = () => fixture('POST', '/reset');

/** The newest email to an address (runs queued jobs first). Fails the test if there is none. */
export async function latestEmail(to) {
  const mail = await fixture('GET', `/outbox?to=${encodeURIComponent(to)}`);
  expect(mail, `an email to ${to}`).toBeTruthy();
  return mail;
}

/**
 * Required fields show an asterisk that is hidden from screen readers, so fields are found by their
 * accessible name (role + name) rather than by the visible label text.
 */
export const field = (scope, name) => scope.getByRole('textbox', { name, exact: true });

/** Path part of a link in an email (links point at the web app's own address). */
export const pathOf = (link) => new URL(link).pathname + new URL(link).search;

export async function signIn(page, email, password) {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Opens the verification link from the latest email to this address. */
export async function confirmEmail(page, email) {
  const mail = await latestEmail(email);
  const link = mail.links.find((l) => l.includes('verify-email'));
  expect(link, 'verification link').toBeTruthy();
  await page.goto(pathOf(link));
  await expect(page.getByText(/verified|confirmed/i).first()).toBeVisible();
}

export async function signOut(page) {
  await page.getByRole('button', { name: /account menu$/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/**
 * Fails on serious or critical WCAG 2.1 A/AA problems that axe can detect automatically (it cannot
 * judge everything: keyboard flow and wording are checked by the tests themselves and by hand).
 */
export async function expectAccessible(page, name) {
  // Colours are measured at this instant: let hover and fade transitions finish (endless spinners excepted).
  await page.evaluate(() =>
    Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {}))),
  );
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  const summary = serious.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`).join('\n');
  expect(serious, `${name}: accessibility problems\n${summary}`).toEqual([]);
}
