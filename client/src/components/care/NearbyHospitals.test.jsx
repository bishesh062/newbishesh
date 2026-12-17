import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import { NearbyHospitals } from './NearbyHospitals.jsx';
import EmergencyPage from '../../pages/public/EmergencyPage.jsx';

const maps = vi.hoisted(() => ({ geocode: vi.fn(), nearbyHospitals: vi.fn(), travelTimes: vi.fn(), directions: vi.fn() }));
vi.mock('../../services/maps.js', async (importOriginal) => ({ ...(await importOriginal()), mapsApi: maps }));
vi.mock('../../hooks/useMeta.js', () => ({ useMeta: () => ({ data: { provinces: {}, features: { maps: { name: 'osm', label: 'OpenStreetMap', status: 'ok' } } } }) }));
const emergency = vi.hoisted(() => ({ contacts: vi.fn() }));
vi.mock('../../services/emergency.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, emergencyApi: { ...real.emergencyApi, contacts: emergency.contacts } };
});
// The real map needs a browser canvas; this stand-in lists its pins and can be "tapped".
vi.mock('../common/MapView.jsx', () => ({
  default: ({ markers, onMapClick, path }) => (
    <div>
      <ul aria-label="Map pins">{markers.map((m) => <li key={m.id} data-tone={m.tone}>{m.label}</li>)}</ul>
      {path && <p>Route line with {path.length} points</p>}
      <button type="button" onClick={() => onMapClick({ lat: 27.7, lng: 85.33 })}>Tap the map</button>
    </div>
  ),
}));

const OSM = { name: 'osm', label: 'OpenStreetMap', attribution: { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' }, canPlotOnMap: true, status: 'ok' };
const platformHospital = {
  id: 'platform:h1',
  source: 'platform',
  verified: true,
  organizationId: 'h1',
  name: 'Synthetic General Hospital',
  localName: null,
  address: 'Kantipath, Kathmandu',
  location: { lat: 27.7046, lng: 85.3135 },
  distanceMeters: 1740,
  phone: '+97714000000',
  website: 'https://hospital.example.org/',
  emergency: { status: 'available', is24x7: true, notes: null, lastConfirmedAt: '2026-12-01T00:00:00Z' },
  verifiedAt: '2026-11-01T00:00:00Z',
  lastEditedAt: null,
  sourceUrl: null,
  canPlotOnMap: true,
  temporarilyClosed: false,
  isDemoData: false,
  directionsUrl: 'https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=27.7172,85.324;27.7046,85.3135',
};
const osmHospital = {
  ...platformHospital,
  id: 'osm:node/2',
  source: 'osm',
  verified: false,
  organizationId: null,
  name: 'Mapped Hospital',
  localName: 'म्याप अस्पताल',
  distanceMeters: 900,
  phone: null,
  website: null,
  emergency: { status: 'listed', is24x7: false, notes: null, lastConfirmedAt: null },
  verifiedAt: null,
  lastEditedAt: '2025-05-01T00:00:00Z',
  sourceUrl: 'https://www.openstreetmap.org/node/2',
  isDemoData: false,
};
const result = (items, provider = OSM) => ({ items, meta: { radiusKm: 25, providerRadiusKm: 25, distance: 'straight_line', emergencyOnly: false, platform: { status: 'ok' }, provider, counts: {} } });

const realGeolocation = navigator.geolocation;
beforeEach(() => {
  vi.clearAllMocks();
  maps.geocode.mockResolvedValue({ items: [{ label: 'Bir Hospital, Kantipath, Kathmandu', lat: 27.7046, lng: 85.3135, kind: 'hospital' }], meta: { provider: OSM } });
  maps.nearbyHospitals.mockResolvedValue(result([osmHospital, platformHospital]));
  // Driving: the closer one in a straight line is the slower drive.
  maps.travelTimes.mockResolvedValue({ provider: OSM, mode: 'driving', note: 'Estimated driving time from OpenStreetMap routing (OSRM). It does not include live traffic.', items: [{ durationSeconds: 900, distanceMeters: 3100 }, { durationSeconds: 420, distanceMeters: 2300 }] });
  maps.directions.mockResolvedValue({ durationSeconds: 420, distanceMeters: 2300, path: [[27.7172, 85.324], [27.71, 85.32], [27.7046, 85.3135]], note: 'Estimated by OSRM.', navigationUrl: 'https://www.openstreetmap.org/directions' });
  emergency.contacts.mockResolvedValue([]);
});
afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { value: realGeolocation, configurable: true });
});

describe('Emergency page', () => {
  it('shows what to do at once and asks for nothing — no location, no hospital search — until the user chooses', async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
    renderWithProviders(<EmergencyPage />);
    expect(screen.getByRole('heading', { name: 'Emergency help' })).toBeInTheDocument();
    expect(screen.getByText(/call emergency services now/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use my location' })).toBeInTheDocument();
    expect(await screen.findByText(/an approximate location is sent to OpenStreetMap/)).toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(maps.nearbyHospitals).not.toHaveBeenCalled();
  });
});

describe('NearbyHospitals', () => {
  it('finds a place by name, then lists verified and map hospitals with their sources, times and links', async () => {
    renderWithProviders(<NearbyHospitals />);
    const search = screen.getByRole('search', { name: 'Search for a place' });
    fireEvent.change(within(search).getByLabelText(/Or search for a place/), { target: { value: 'Bi' } });
    fireEvent.submit(search);
    expect(screen.getByText('Type at least 3 characters')).toBeInTheDocument();
    expect(maps.geocode).not.toHaveBeenCalled();

    fireEvent.change(within(search).getByLabelText(/Or search for a place/), { target: { value: 'Bir Hospital' } });
    fireEvent.submit(search);
    fireEvent.click(await screen.findByRole('button', { name: 'Bir Hospital, Kantipath, Kathmandu' }));
    await waitFor(() => expect(maps.nearbyHospitals).toHaveBeenCalledWith({ lat: 27.7046, lng: 85.3135, radiusKm: '25', emergencyOnly: false, limit: 20 }));

    const list = await screen.findByRole('list', { name: 'Hospitals found' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(within(first).getByText('Mapped Hospital')).toBeInTheDocument();
    expect(within(first).getByText('Emergency department on the map (not verified)')).toBeInTheDocument();
    expect(within(first).getByText(/From OpenStreetMap, not verified by our team · last edited/)).toBeInTheDocument();
    expect(within(first).queryByRole('link', { name: /^Call/ })).not.toBeInTheDocument(); // no number on the map
    expect(within(second).getByText('Verified hospital')).toBeInTheDocument();
    expect(within(second).getByText('Emergency department listed by the hospital · 24 hours')).toBeInTheDocument();
    expect(within(second).getByRole('link', { name: 'Call Synthetic General Hospital' })).toHaveAttribute('href', 'tel:+97714000000');
    expect(within(second).getByRole('link', { name: 'Directions to Synthetic General Hospital' })).toHaveAttribute('href', platformHospital.directionsUrl);
    expect(within(second).getByRole('link', { name: 'Hospital profile' })).toHaveAttribute('href', '/hospitals/h1');
    expect(screen.getByText(/does not mean a hospital has free beds/)).toBeInTheDocument();

    // Driving times come from the routing service, never from the straight-line distance.
    await waitFor(() => expect(maps.travelTimes).toHaveBeenCalledWith({ lat: 27.7046, lng: 85.3135, label: 'Bir Hospital, Kantipath, Kathmandu' }, [osmHospital.location, platformHospital.location]));
    expect(await within(second).findByText('about 7 min by car')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Driving time' }));
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Synthetic General Hospital');

    // Pins: the chosen place plus both hospitals, with verified ones told apart.
    const pins = screen.getByRole('list', { name: 'Map pins' });
    expect(within(pins).getAllByRole('listitem').map((li) => li.dataset.tone)).toEqual(['blue', 'slate', 'brand']);

    fireEvent.click(within(list).getAllByRole('button', { name: 'Show route on the map' })[0]);
    expect(await screen.findByText('Route line with 3 points')).toBeInTheDocument();
    expect(screen.getByText(/Route to/)).toHaveTextContent('about 7 min by car, 2.3 km');
  });

  it('uses the device location only when asked, and explains a refusal', async () => {
    const getCurrentPosition = vi.fn((ok, fail) => fail({ code: 1 }));
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
    renderWithProviders(<NearbyHospitals />);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use my location' }));
    expect(await screen.findByText(/Location permission was denied/)).toBeInTheDocument();
    expect(maps.nearbyHospitals).not.toHaveBeenCalled();

    getCurrentPosition.mockImplementation((ok) => ok({ coords: { latitude: 27.68, longitude: 85.31 } }));
    fireEvent.click(screen.getByRole('button', { name: 'Use my location' }));
    await waitFor(() => expect(maps.nearbyHospitals).toHaveBeenCalledWith(expect.objectContaining({ lat: 27.68, lng: 85.31 })));
    expect(await screen.findByText(/^Searching near:/)).toBeInTheDocument();
    expect(screen.getByText(/^Searching near:/).parentElement).toHaveTextContent('Searching near: Your current location');
  });

  it('keeps showing verified hospitals when the map service is down, and explains it', async () => {
    maps.nearbyHospitals.mockResolvedValue(result([platformHospital], { ...OSM, status: 'unavailable' }));
    renderWithProviders(<NearbyHospitals />);
    fireEvent.click(screen.getByRole('button', { name: 'Tap the map' }));
    expect(await screen.findByText(/Hospitals from OpenStreetMap could not be loaded just now/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Hospitals found' })).getByText('Synthetic General Hospital')).toBeInTheDocument();
  });

  it('labels a demo hospital as demo data and never as verified', async () => {
    maps.nearbyHospitals.mockResolvedValue(result([{ ...platformHospital, isDemoData: true }]));
    renderWithProviders(<NearbyHospitals />);
    fireEvent.click(screen.getByRole('button', { name: 'Tap the map' }));
    const list = await screen.findByRole('list', { name: 'Hospitals found' });
    expect(await within(list).findByText('Synthetic General Hospital')).toBeInTheDocument();
    expect(within(list).getByText('Demo data')).toBeInTheDocument();
    expect(within(list).queryByText('Verified hospital')).not.toBeInTheDocument();
  });

  it('lists Google places without putting them on the map', async () => {
    const google = { ...OSM, name: 'google', label: 'Google Maps', attribution: { text: 'Powered by Google' }, canPlotOnMap: false };
    maps.nearbyHospitals.mockResolvedValue(result([{ ...osmHospital, id: 'google:abc', source: 'google', canPlotOnMap: false, emergency: { status: 'unknown' }, temporarilyClosed: true }], google));
    renderWithProviders(<NearbyHospitals />);
    fireEvent.click(screen.getByRole('button', { name: 'Tap the map' }));
    expect(await screen.findByText('Hospitals from Google Maps are listed below but not shown on this map.')).toBeInTheDocument();
    expect(screen.getByText('Temporarily closed, according to Google')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Map pins' })).getAllByRole('listitem')).toHaveLength(1); // only the chosen point
    expect(screen.queryByRole('link', { name: /Open in Google Maps/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show route on the map' })).not.toBeInTheDocument();
  });
});
