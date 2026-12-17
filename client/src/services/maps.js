/**
 * Maps through our API (the browser never calls a map provider with a key): place search,
 * hospitals near a point, driving times and routes. All public, no login.
 */
import { api, unwrap, unwrapList } from './api.js';

const point = (p) => `${p.lat},${p.lng}`;

export const mapsApi = {
  geocode: async (q) => unwrapList(await api.get('/maps/geocode', { params: { q } })),
  nearbyHospitals: async (params) => unwrapList(await api.get('/hospitals/nearby', { params })),
  travelTimes: async (from, destinations) => unwrap(await api.get('/maps/travel-times', { params: { from: point(from), to: destinations.map(point).join(';') } })),
  directions: async (from, to) => unwrap(await api.get('/maps/directions', { params: { from: point(from), to: point(to) } })),
};

/** "12 min", "1 h 05 min" */
export function formatDuration(seconds) {
  if (seconds == null) return '';
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Map pin colours: verified on the platform, from the map provider, and the chosen location. */
export const PIN = {
  verified: { tone: 'brand', color: '#0f766e', radius: 10, label: 'Verified by our team' },
  map: { tone: 'slate', color: '#475569', radius: 7, label: 'From the map provider (not verified)' },
  you: { tone: 'blue', color: '#2563eb', radius: 9, label: 'Chosen location' },
};
