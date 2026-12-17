/**
 * Provider verification, end to end. A doctor, a pharmacy and a hospital register through the public
 * forms, confirm their email, complete what verification needs and upload a synthetic document.
 * None of them is listed publicly until an administrator verifies them; afterwards they are.
 */
import { PASSWORD, PDF, confirmEmail, expect, expectAccessible, field, fixture, resetData, signIn, test } from '../support/fixtures.js';

test.beforeEach(async () => {
  await resetData();
});

/** An administrator (in their own browser) verifies the application from `applicant` in queue tab `tab`. */
async function verifyAsAdmin(openAs, tab, applicant) {
  const admin = await openAs(await fixture('POST', '/admin'));
  await admin.goto('/admin/verifications');
  await admin.getByRole('button', { name: tab, exact: true }).click();
  await admin.getByRole('button', { name: new RegExp(`^Open application from .*${applicant}`) }).click();
  await expect(admin.getByText(PDF.name)).toBeVisible();
  await expectAccessible(admin, 'verification review');
  await admin.getByRole('button', { name: 'Verify', exact: true }).click();
  await admin.getByRole('button', { name: 'Confirm: Verify' }).click();
  await expect(admin.getByText('Decision recorded.')).toBeVisible();
}

test('a doctor registers, submits credentials and is listed publicly only once verified', async ({ page, openAs }) => {
  const email = 'asha.synthetic.doctor@example.test';
  await page.goto('/register/doctor');
  await field(page, 'Full name').fill('Asha Synthetic');
  await field(page, 'Email').fill(email);
  await field(page, 'Mobile number').fill('9800000101');
  await field(page, 'Medical registration (NMC) number').fill('NMC-SYN-1001');
  await page.getByRole('combobox', { name: 'Specialization' }).selectOption({ index: 1 });
  await page.getByRole('spinbutton', { name: 'Years of experience' }).fill('6');
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByLabel(/^Confirm password/).fill(PASSWORD);
  await page.getByRole('checkbox', { name: /I confirm these details are accurate/ }).check();
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await confirmEmail(page, email);
  await signIn(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/doctor$/);
  await page.goto('/doctor/profile');

  // Submitting too early lists what is still missing.
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Add at least one qualification')).toBeVisible();
  await expect(page.getByText('Upload your registration certificate or licence')).toBeVisible();

  await field(page, 'Degree').fill('MBBS');
  await field(page, 'Institution').fill('Synthetic Medical College');
  await page.getByRole('spinbutton', { name: 'Year', exact: true }).fill('2018');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByLabel('Upload document').setInputFiles(PDF);
  await expect(page.getByText(PDF.name)).toBeVisible();
  await expectAccessible(page, 'doctor profile');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Under review').first()).toBeVisible();

  // Not listed while under review.
  await page.goto('/doctors');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('No doctors match your search')).toBeVisible();
  await expect(page.getByText(/Asha Synthetic/)).toHaveCount(0);

  await verifyAsAdmin(openAs, 'Doctors', 'Asha Synthetic');

  await page.goto('/doctor/profile');
  await expect(page.getByText('Verified', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/you can issue prescriptions/)).toBeVisible();
  await page.goto('/doctors');
  await expect(page.getByText(/Asha Synthetic/).first()).toBeVisible();
});

const ORGANIZATIONS = [
  { kind: 'Pharmacy', option: 'Medicine inventory, prices and prescription orders.', tab: 'Pharmacies', directory: '/pharmacies' },
  { kind: 'Hospital', option: 'Departments, services, emergency information and doctor affiliations.', tab: 'Hospitals', directory: '/hospitals' },
];

for (const { kind, option, tab, directory } of ORGANIZATIONS) {
  test(`a ${kind.toLowerCase()} registers, sets its location, uploads a document and is listed only once verified`, async ({ page, context, openAs }) => {
    const name = `Synthetic Valley ${kind}`;
    const email = `owner.${kind.toLowerCase()}@example.test`;
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 27.6766, longitude: 85.3142 });

    await page.goto('/register/organization');
    await page.getByText(option).click();
    await expect(page.getByRole('radio', { name: new RegExp(`^${kind}`) })).toBeChecked();
    await field(page, `${kind} name`).fill(name);
    await field(page, 'Official registration number').fill(`REG-SYN-${kind.toUpperCase()}`);
    if (kind === 'Pharmacy') await field(page, 'Pharmacy licence number (DDA)').fill('DDA-SYN-2001');
    else await page.getByRole('combobox', { name: 'Hospital type' }).selectOption({ index: 1 });
    await field(page, 'Official phone').fill('015550101');
    await field(page, 'Official email').fill(`desk.${kind.toLowerCase()}@example.test`);
    await page.getByRole('combobox', { name: 'Province' }).selectOption({ index: 1 });
    await page.getByRole('combobox', { name: 'District' }).selectOption({ index: 1 });
    await field(page, 'Municipality').fill('Synthetic Municipality');
    await field(page, 'Your full name').fill(`Synthetic ${kind} Owner`);
    await field(page, 'Your mobile number').fill('9800000202');
    await field(page, 'Your email (for sign-in)').fill(email);
    await page.getByLabel(/^Password/).fill(PASSWORD);
    await page.getByRole('checkbox', { name: /I am authorized to register this organization/ }).check();
    await page.getByRole('button', { name: 'Register organization' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

    await confirmEmail(page, email);
    await signIn(page, email, PASSWORD);
    await expect(page).toHaveURL(/\/org\/[a-f0-9]{24}/);
    const orgId = new URL(page.url()).pathname.split('/')[2];
    await page.goto(`/org/${orgId}/profile`);

    // Location only after the button is pressed (the browser has been given permission above).
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByText('Selected: 27.67660, 85.31420')).toBeVisible();
    await page.getByRole('button', { name: 'Save location' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await page.getByLabel('Upload document').setInputFiles(PDF);
    await expect(page.getByText(PDF.name)).toBeVisible();
    await expectAccessible(page, `${kind} profile`);
    await page.getByRole('button', { name: 'Submit for verification' }).click();
    await expect(page.getByText('Under review').first()).toBeVisible();

    // Not listed while under review.
    await page.goto(directory);
    await expect(page.getByText(/New places appear here once our team has verified them/)).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);

    await verifyAsAdmin(openAs, tab, name);

    await page.goto(directory);
    await page.getByRole('link', { name }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
    await expectAccessible(page, `${kind} public profile`);
  });
}
