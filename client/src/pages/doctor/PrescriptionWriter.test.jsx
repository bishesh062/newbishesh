import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import { PrescriptionActions, PrescriptionWriter } from './PrescriptionWriter.jsx';

const rx = vi.hoisted(() => ({ create: vi.fn(), amend: vi.fn(), revoke: vi.fn() }));
vi.mock('../../services/care.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, prescriptionsApi: { ...real.prescriptionsApi, ...rx } };
});

const ATTEST = /I confirm that I have personally assessed this patient/;
const REVIEWED = 'I have reviewed these warnings and still want to issue this prescription';
const warningsError = (details) =>
  Object.assign(new Error('warnings'), { response: { status: 409, data: { error: { code: 'PRESCRIPTION_WARNINGS', message: 'Please review these warnings.', details } } } });
const allergy = (name) => ({ code: 'ALLERGY_MATCH', message: `"${name}" matches the patient's recorded allergy to "${name}".` });

const fill = (label, value, index = 0) => fireEvent.change(screen.getAllByLabelText(label)[index], { target: { value } });
function fillMedicine(name, index = 0) {
  fill(/^Medicine \(generic name preferred\)/, name, index);
  fill(/^Dose/, '1 tablet', index);
  fill(/^How often/, 'twice daily', index);
}

describe('Prescription writer', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires the medicine, dose, frequency and the attestation, and sends only filled-in fields', async () => {
    const onIssued = vi.fn();
    rx.create.mockResolvedValue({ id: 'rx1' });
    renderWithProviders(<PrescriptionWriter appointmentId="ap1" onIssued={onIssued} />);

    fireEvent.click(screen.getByRole('button', { name: 'Issue prescription' }));
    expect(await screen.findByText('Enter the medicine')).toBeInTheDocument();
    expect(screen.getByText('Enter the dose')).toBeInTheDocument();
    expect(screen.getByText('Enter how often')).toBeInTheDocument();
    expect(screen.getByText('You must confirm before issuing')).toBeInTheDocument();
    expect(rx.create).not.toHaveBeenCalled();

    fillMedicine('Synthocillin');
    fill(/^Strength/, ' 500 mg ');
    fill(/^Days/, '5');
    fill(/^Valid for/, '14');
    fireEvent.click(screen.getByLabelText(ATTEST));
    fireEvent.click(screen.getByRole('button', { name: 'Issue prescription' }));

    await waitFor(() => expect(rx.create).toHaveBeenCalledTimes(1));
    expect(rx.create).toHaveBeenCalledWith('ap1', {
      items: [{ name: 'Synthocillin', dose: '1 tablet', frequency: 'twice daily', asNeeded: false, strength: '500 mg', durationDays: 5 }],
      validDays: 14,
      attest: true,
      acknowledgeWarnings: false,
    });
    await waitFor(() => expect(onIssued).toHaveBeenCalledWith({ id: 'rx1' }));
  });

  it('adds and removes medicines, up to the point where one is left', async () => {
    renderWithProviders(<PrescriptionWriter appointmentId="ap1" />);
    expect(screen.queryByRole('button', { name: /Remove medicine/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add medicine' }));
    expect(screen.getByRole('group', { name: 'Medicine 2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove medicine 2' }));
    expect(screen.queryByRole('group', { name: 'Medicine 2' })).not.toBeInTheDocument();
  });

  it('shows safety warnings and issues only after they are acknowledged', async () => {
    rx.create.mockRejectedValueOnce(warningsError([allergy('Synthocillin')])).mockResolvedValueOnce({ id: 'rx1' });
    renderWithProviders(<PrescriptionWriter appointmentId="ap1" />);
    fillMedicine('Synthocillin');
    fireEvent.click(screen.getByLabelText(ATTEST));
    fireEvent.click(screen.getByRole('button', { name: 'Issue prescription' }));

    expect(await screen.findByText(/matches the patient's recorded allergy/)).toBeInTheDocument();
    expect(screen.getByText(/do not replace your clinical judgement/)).toBeInTheDocument();
    const issue = screen.getByRole('button', { name: 'Issue prescription' });
    expect(issue).toBeDisabled();
    fireEvent.click(screen.getByLabelText(REVIEWED));
    fireEvent.click(issue);
    await waitFor(() => expect(rx.create).toHaveBeenCalledTimes(2));
    expect(rx.create.mock.calls[1][1].acknowledgeWarnings).toBe(true);
  });

  it('does not carry an acknowledgement over to a different medicine', async () => {
    rx.create
      .mockRejectedValueOnce(warningsError([allergy('Synthocillin')]))
      .mockRejectedValueOnce(warningsError([allergy('Synthomycin')]));
    renderWithProviders(<PrescriptionWriter appointmentId="ap1" />);
    fillMedicine('Synthocillin');
    fireEvent.click(screen.getByLabelText(ATTEST));
    fireEvent.click(screen.getByRole('button', { name: 'Issue prescription' }));
    await screen.findByText(/"Synthocillin" matches/);

    fireEvent.click(screen.getByLabelText(REVIEWED));
    fill(/^Medicine \(generic name preferred\)/, 'Synthomycin');
    fireEvent.click(screen.getByRole('button', { name: 'Issue prescription' }));
    await waitFor(() => expect(rx.create).toHaveBeenCalledTimes(2));
    // The tick was for Synthocillin, so the server is asked to check Synthomycin afresh…
    expect(rx.create.mock.calls[1][1].acknowledgeWarnings).toBe(false);
    // …and its warning has to be reviewed on its own.
    expect(await screen.findByText(/"Synthomycin" matches/)).toBeInTheDocument();
    expect(screen.getByLabelText(REVIEWED)).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Issue prescription' })).toBeDisabled();
  });
});

describe('Prescription actions', () => {
  const prescription = { id: 'rx1', referenceCode: 'RX-SYN-1', notes: null, items: [{ name: 'Synthocillin', dose: '1 tablet', frequency: 'daily', strength: null, asNeeded: false }] };
  beforeEach(() => vi.clearAllMocks());

  it('amends with a reason, prefilled from the current version', async () => {
    rx.amend.mockResolvedValue({ id: 'rx2' });
    renderWithProviders(<PrescriptionActions prescription={prescription} />);
    fireEvent.click(screen.getByRole('button', { name: 'Amend' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/^Medicine \(generic name preferred\)/)).toHaveValue('Synthocillin');

    fireEvent.click(within(dialog).getByLabelText(ATTEST));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue new version' }));
    expect(await within(dialog).findByText('Explain why the prescription is being changed')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Reason for the change/), { target: { value: 'Synthetic dose change' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue new version' }));
    await waitFor(() => expect(rx.amend).toHaveBeenCalledWith('rx1', expect.objectContaining({ reason: 'Synthetic dose change', attest: true })));
  });

  it('cancels only with a reason', async () => {
    rx.revoke.mockResolvedValue({ ...prescription, status: 'revoked' });
    renderWithProviders(<PrescriptionActions prescription={prescription} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel prescription' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Cancel prescription' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'Synthetic: wrong patient' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(rx.revoke).toHaveBeenCalledWith('rx1', { reason: 'Synthetic: wrong patient' }));
  });
});
