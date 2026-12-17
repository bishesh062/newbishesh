/**
 * Care, end to end, with the doctor and the patient each in their own browser: the doctor publishes a
 * weekly session, the patient books it, the doctor confirms, records the visit and issues a
 * prescription, and the patient then sees the shared notes and the prescription. Synthetic people only.
 */
import { expect, expectAccessible, field, fixture, resetData, test } from '../support/fixtures.js';

test.beforeEach(async () => {
  await resetData();
});

/** Tomorrow's weekday in Nepal time, the time zone sessions are published in. */
const tomorrowInNepal = () => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kathmandu', weekday: 'long' }).format(new Date(Date.now() + 86_400_000));

test('a patient books a verified doctor, who confirms, records the visit and issues a prescription', async ({ openAs }) => {
  const doctorAccount = await fixture('POST', '/doctor', { name: 'Dr. Synthetic Care' });
  const patientAccount = await fixture('POST', '/users', { roles: ['patient'], name: 'Synthetic Care Patient' });
  const doctor = await openAs(doctorAccount);
  const patient = await openAs(patientAccount);

  // The doctor publishes a session tomorrow (default hours 09:00–13:00, 20-minute slots, in person).
  await doctor.goto('/doctor/availability');
  await doctor.getByRole('button', { name: 'Add session' }).click();
  await doctor.getByRole('combobox', { name: 'Day' }).selectOption({ label: tomorrowInNepal() });
  await doctor.getByRole('button', { name: 'Save schedule' }).click();
  await expect(doctor.getByText('Schedule saved.')).toBeVisible();
  await expectAccessible(doctor, 'doctor availability');

  // The patient books the first free time.
  await patient.goto(`/doctors/${doctorAccount.profileId}`);
  const days = patient.getByRole('group', { name: 'Choose a day' });
  await expect(days.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  await patient.getByRole('button', { name: /^\d{2}:\d{2}/ }).first().click();
  await patient.getByRole('textbox', { name: 'Reason for visit (optional)' }).fill('Synthetic cough for one week');
  await expectAccessible(patient, 'booking');
  await patient.getByRole('button', { name: 'Request appointment' }).click();
  await expect(patient.getByText('Request sent')).toBeVisible();
  await expect(patient).toHaveURL(/\/patient\/appointments\/[a-f0-9]{24}$/);
  const appointmentPath = new URL(patient.url()).pathname;

  // The doctor confirms the request.
  await doctor.goto('/doctor/appointments');
  await doctor.getByRole('link', { name: /Synthetic Care Patient/ }).click();
  await doctor.getByRole('button', { name: 'Confirm', exact: true }).click();
  const dialog = doctor.getByRole('dialog', { name: 'Confirm appointment' });
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(doctor.getByText('Visit notes and prescriptions open 30 minutes before a confirmed appointment.')).toBeVisible();

  // The visit starts (moved to now by the test fixture), so notes and prescriptions open.
  await fixture('POST', '/appointments/start-latest');
  await doctor.reload();
  await field(doctor, 'Reason for visit / chief complaint').fill('Cough for one week, no danger signs');
  await doctor.getByRole('button', { name: 'Save draft' }).click();
  await expect(doctor.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await doctor.getByRole('button', { name: 'Finalise and share with patient' }).click();
  await expect(doctor.getByText('Finalised', { exact: true })).toBeVisible();

  await doctor.getByRole('button', { name: 'Write prescription' }).click();
  await field(doctor, 'Medicine (generic name preferred)').fill('Paracetamol');
  await field(doctor, 'Strength').fill('500 mg');
  await field(doctor, 'Dose').fill('1 tablet');
  await field(doctor, 'How often').fill('three times a day after food');
  await doctor.getByRole('spinbutton', { name: 'Days' }).fill('3');
  await expectAccessible(doctor, 'prescription writer');
  await doctor.getByRole('checkbox', { name: /I confirm that I have personally assessed this patient/ }).check();
  await doctor.getByRole('button', { name: 'Issue prescription' }).click();
  await expect(doctor.getByText(/v1 · Paracetamol/)).toBeVisible();

  // The patient sees the shared notes and the prescription.
  await patient.goto(appointmentPath);
  await expect(patient.getByText('Cough for one week, no danger signs')).toBeVisible();
  await patient.goto('/patient/prescriptions');
  await patient.getByRole('button', { name: /^Open prescription / }).click();
  await expect(patient.getByRole('heading', { level: 1 })).toContainText('Prescription');
  await expect(patient.getByText('Paracetamol').first()).toBeVisible();
  await expect(patient.getByText('1 tablet').first()).toBeVisible();
  await expect(patient.getByRole('link', { name: 'Order from a pharmacy' })).toBeVisible();
  await expectAccessible(patient, 'patient prescription');
});
