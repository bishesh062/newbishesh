import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import EmergencyPage from './EmergencyPage.jsx';

// The hospital finder has its own tests; here it is a stand-in so only the numbers are exercised.
vi.mock('../../components/care/NearbyHospitals.jsx', () => ({ NearbyHospitals: () => <p>Hospital finder</p> }));
vi.mock('../../hooks/useMeta.js', () => ({ useMeta: () => ({ data: { provinces: { Bagmati: ['Kathmandu', 'Lalitpur'], Gandaki: ['Kaski'] } } }) }));
const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../services/api.js', async (importOriginal) => ({ ...(await importOriginal()), api }));

const CACHE_KEY = 'hc.emergencyContacts.v1';
// Synthetic contacts: the numbers are placeholders, not real services.
const national = {
  id: 'n1',
  name: 'Synthetic ambulance line',
  category: 'ambulance',
  phone: '0000',
  alternatePhones: ['0001'],
  available24x7: true,
  coverage: { scope: 'national' },
  verified: true,
  verifiedAt: '2026-11-02T00:00:00.000Z',
  isDemoData: false,
  source: { name: 'Synthetic source', url: 'https://example.org/source' },
};
const local = {
  id: 'l1',
  name: 'Synthetic district police',
  category: 'police',
  phone: '0002',
  alternatePhones: [],
  available24x7: false,
  coverage: { scope: 'district', district: 'Kaski' },
  verified: false,
  isDemoData: true,
};

const respond = (data) => ({ data: { success: true, data } });
const callLinks = () => screen.queryAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('tel:'));

describe('Emergency numbers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('lists numbers as call links with verification, source and coverage, and saves them for offline use', async () => {
    api.get.mockResolvedValue(respond([national]));
    renderWithProviders(<EmergencyPage />);
    // The first-aid steps never wait for the network.
    expect(screen.getByText(/call emergency services now/)).toBeInTheDocument();

    expect(await screen.findByText('Synthetic ambulance line')).toBeInTheDocument();
    expect(screen.getByText('Ambulance · 24 hours')).toBeInTheDocument();
    expect(screen.getByText(/^Verified/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Synthetic source' })).toHaveAttribute('rel', 'noopener noreferrer');
    expect(callLinks().map((a) => a.getAttribute('href'))).toEqual(['tel:0000', 'tel:0001']);
    expect(api.get).toHaveBeenCalledWith('/emergency/contacts', { params: {} });

    const saved = JSON.parse(localStorage.getItem(CACHE_KEY));
    expect(saved.data).toEqual([national]);
  });

  it('asks for local numbers by district and labels unverified and demo entries', async () => {
    api.get.mockResolvedValueOnce(respond([national])).mockResolvedValueOnce(respond([national, local]));
    renderWithProviders(<EmergencyPage />);
    await screen.findByText('Synthetic ambulance line');

    const select = screen.getByLabelText('Show local numbers for');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['National numbers only', 'Kaski', 'Kathmandu', 'Lalitpur']);
    fireEvent.change(select, { target: { value: 'Kaski' } });

    expect(await screen.findByText('Synthetic district police')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/emergency/contacts', { params: { district: 'Kaski' } });
    expect(screen.getByText('Police · Kaski')).toBeInTheDocument();
    const card = screen.getByText('Synthetic district police').closest('li');
    expect(within(card).getByText('Not yet verified — confirm locally')).toBeInTheDocument();
    expect(within(card).getByText('Demo data')).toBeInTheDocument();
    expect(within(card).queryByText(/^Verified/)).not.toBeInTheDocument();
  });

  it('says so when no numbers have been added, rather than inventing any', async () => {
    api.get.mockResolvedValue(respond([]));
    renderWithProviders(<EmergencyPage />);
    expect(await screen.findByText('No numbers have been added yet')).toBeInTheDocument();
    expect(callLinks()).toHaveLength(0);
  });

  it('falls back to the saved copy when offline, with the date it was saved', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: '2026-12-01T09:30:00.000Z', params: {}, data: [national] }));
    api.get.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
    renderWithProviders(<EmergencyPage />);
    expect(screen.getByText('Synthetic ambulance line')).toBeInTheDocument();
    expect(await screen.findByText(/You appear to be offline\. Showing numbers saved on/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(callLinks()[0]).toHaveAttribute('href', 'tel:0000');
  });

  it('tells people to call their local number when nothing loads and nothing is saved', async () => {
    api.get.mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
    renderWithProviders(<EmergencyPage />);
    await waitFor(() => expect(screen.getByText(/Could not load emergency numbers/)).toBeInTheDocument(), { timeout: 4000 });
    expect(screen.getByText(/Call your local emergency number/)).toBeInTheDocument();
  });
});
