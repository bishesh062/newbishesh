import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import DoctorProfilePage from './DoctorProfilePage.jsx';

const api = vi.hoisted(() => ({ me: vi.fn(), update: vi.fn(), uploadCredential: vi.fn(), deleteCredential: vi.fn(), uploadPhoto: vi.fn(), submit: vi.fn() }));
vi.mock('../../services/doctors.js', async (importOriginal) => ({ ...(await importOriginal()), doctorsApi: api }));
vi.mock('../../hooks/useMeta.js', () => ({ useMeta: () => ({ data: { specializations: ['General Practice'], provinces: { Bagmati: ['Kathmandu'] } } }) }));

const draft = {
  id: 'pp1',
  title: 'Dr.',
  displayName: 'Synthetic Doctor',
  licenseNumber: 'NMC-SYN-1',
  specialization: 'General Practice',
  experienceYears: 3,
  consultationModes: ['in_person'],
  qualifications: [],
  credentialDocuments: [],
  verificationStatus: 'draft',
};
const certificate = { id: 'f1', originalName: 'synthetic-certificate.pdf', size: 2048, url: '/api/files/f1' };

describe('DoctorProfilePage', () => {
  it('keeps the page working after a credential upload, whose response is the file rather than the profile', async () => {
    api.me.mockResolvedValueOnce(draft).mockResolvedValue({ ...draft, credentialDocuments: [certificate] });
    api.uploadCredential.mockResolvedValue(certificate);
    renderWithProviders(<DoctorProfilePage />, { auth: { isAuthenticated: true, user: { id: 'u1', name: 'Synthetic Doctor' } } });

    expect(await screen.findByText('No documents uploaded yet.')).toBeInTheDocument();
    const file = new File(['%PDF-1.4'], 'synthetic-certificate.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Upload document'), { target: { files: [file] } });

    expect(await screen.findByText('synthetic-certificate.pdf')).toBeInTheDocument();
    expect(api.uploadCredential.mock.calls[0][0]).toBe(file);
    expect(screen.getByRole('heading', { name: 'Profile & verification' })).toBeInTheDocument();
  });

  it('shows what is missing when the doctor submits too early', async () => {
    api.me.mockResolvedValue(draft);
    api.submit.mockRejectedValue({ response: { data: { error: { code: 'VALIDATION_ERROR', details: [{ path: 'qualifications', message: 'Add at least one qualification' }] } } } });
    renderWithProviders(<DoctorProfilePage />, { auth: { isAuthenticated: true, user: { id: 'u1', name: 'Synthetic Doctor' } } });

    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Add at least one qualification')).toBeInTheDocument();
  });
});
