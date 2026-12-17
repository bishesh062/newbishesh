import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import { toDateInputValue } from '../../utils/format.js';
import PatientMedicationsPage from './PatientMedicationsPage.jsx';

const api = vi.hoisted(() => ({
  overview: vi.fn(),
  today: vi.fn(),
  history: vi.fn(),
  get: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  stop: vi.fn(),
  remove: vi.fn(),
  recordDose: vi.fn(),
  undoDose: vi.fn(),
}));
vi.mock('../../services/medications.js', async (importOriginal) => ({ ...(await importOriginal()), medicationsApi: api }));
vi.mock('../../hooks/useMeta.js', () => ({ useMeta: () => ({ data: { features: { push: false } } }) }));

const signedIn = {
  auth: {
    isAuthenticated: true,
    user: { id: 'u1', name: 'Synthetic Patient', emailVerified: true, timezone: 'Asia/Kathmandu', notificationPreferences: { push: false } },
  },
};
const amoxicillin = { name: 'Amoxicillin', strength: '500 mg', form: 'capsule', route: 'oral' };
const prescription = { id: 'p1', referenceCode: 'RX-SYN-0001', version: 1, prescriber: 'Synthetic Doctor', issuedAt: '2026-12-15T04:00:00.000Z' };
const twiceDaily = {
  prescription,
  itemIndex: 0,
  medicine: amoxicillin,
  instructions: { dose: '1 capsule', frequency: 'Twice daily', durationDays: 5, asNeeded: false, quantity: 10, text: 'After food' },
  frequency: { kind: 'daily', dosesPerDay: 2, everyDays: 1, suggestedTimes: ['08:00', '20:00'], label: 'twice a day' },
  courseEndsOn: null,
  scheduleId: null,
  canSetReminders: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.overview.mockResolvedValue({ timezone: 'Asia/Kathmandu', schedules: [], prescriptionItems: [twiceDaily] });
  api.today.mockResolvedValue({ date: '2026-12-17', doses: [], asNeeded: [] });
  api.history.mockResolvedValue({ items: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } });
});

describe('PatientMedicationsPage', () => {
  it('records a dose as taken and never suggests changing the schedule for one not recorded', async () => {
    api.today.mockResolvedValue({
      date: '2026-12-17',
      doses: [
        { scheduleId: 's1', scheduledFor: '2026-12-17T02:15:00.000Z', time: '08:00', medicine: amoxicillin, dose: '1 capsule', instructions: 'After food', status: 'due', canRecord: true, doseId: 'd1' },
        { scheduleId: 's2', scheduledFor: '2026-12-17T01:15:00.000Z', time: '07:00', medicine: { name: 'Metformin', strength: '500 mg' }, dose: '1 tablet', instructions: null, status: 'missed', canRecord: true, doseId: 'd2' },
      ],
      asNeeded: [],
    });
    api.recordDose.mockResolvedValue({ id: 'd1', status: 'taken' });
    renderWithProviders(<PatientMedicationsPage />, signedIn);

    expect(await screen.findByText('Not recorded')).toBeInTheDocument();
    expect(screen.getByText('Due now')).toBeInTheDocument();
    expect(screen.getByText(/Do not change your dose or schedule on your own/)).toBeInTheDocument();
    expect(screen.queryByText(/double/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mark Amoxicillin 500 mg at 08:00 as taken' }));
    await waitFor(() => expect(api.recordDose).toHaveBeenCalledWith('s1', { scheduledFor: '2026-12-17T02:15:00.000Z', status: 'taken' }));
  });

  it('sets up reminders from the prescription, with the prescribed number of times and a required confirmation', async () => {
    api.create.mockResolvedValue({ id: 's1' });
    renderWithProviders(<PatientMedicationsPage />, signedIn);
    fireEvent.click(await screen.findByRole('button', { name: 'My medicines', pressed: false }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set up reminders for Amoxicillin 500 mg' }));

    const dialog = await screen.findByRole('dialog');
    // The prescriber's instructions are shown as they were written, read-only.
    expect(within(dialog).getByText('Twice daily')).toBeInTheDocument();
    expect(within(dialog).getByText('After food')).toBeInTheDocument();
    expect(within(dialog).getByText(/Prescribed by Synthetic Doctor/)).toBeInTheDocument();
    // Two doses a day: two times, and no way to add a third.
    expect(within(dialog).getByLabelText(/^Time 1/)).toHaveValue('08:00');
    expect(within(dialog).getByLabelText(/^Time 2/)).toHaveValue('20:00');
    expect(within(dialog).queryByRole('button', { name: 'Add a time' })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Set reminders' }));
    expect(await within(dialog).findByText('Please confirm before saving.')).toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/^Time 2/), { target: { value: '21:00' } });
    fireEvent.click(within(dialog).getByLabelText(/These reminders follow my prescription/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set reminders' }));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({
        prescriptionId: 'p1',
        itemIndex: 0,
        times: ['08:00', '21:00'],
        everyDays: 1,
        weekdays: [],
        startDate: toDateInputValue(),
        reminders: { enabled: true, push: true, email: false, missedDoseAlert: true, graceMinutes: 60 },
        confirmInstructions: true,
      }),
    );
  });

  it('shows server rules next to the times they are about', async () => {
    api.create.mockRejectedValue({
      response: { status: 400, data: { error: { code: 'VALIDATION_ERROR', message: 'Some details need fixing.', details: [{ path: 'times', message: 'Reminder times must be at least 2 hours apart.' }] } } },
    });
    renderWithProviders(<PatientMedicationsPage />, signedIn);
    fireEvent.click(await screen.findByRole('button', { name: 'My medicines', pressed: false }));
    fireEvent.click(await screen.findByRole('button', { name: 'Set up reminders for Amoxicillin 500 mg' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText(/These reminders follow my prescription/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set reminders' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Reminder times must be at least 2 hours apart.');
  });
});
