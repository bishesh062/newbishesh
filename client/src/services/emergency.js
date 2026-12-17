import { api, unwrap } from './api.js';

const CACHE_KEY = 'hc.emergencyContacts.v1';

/** Last successfully loaded contacts, so the page still shows numbers when offline. */
export function cachedContacts() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const emergencyApi = {
  contacts: async (params) => {
    const data = unwrap(await api.get('/emergency/contacts', { params }));
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: new Date().toISOString(), params, data }));
    } catch {
      /* storage full or disabled: ignore */
    }
    return data;
  },
  adminList: async () => unwrap(await api.get('/admin/emergency-contacts')),
  adminCreate: async (body) => unwrap(await api.post('/admin/emergency-contacts', body)),
  adminUpdate: async (id, body) => unwrap(await api.patch(`/admin/emergency-contacts/${id}`, body)),
  adminVerify: async (id, body) => unwrap(await api.post(`/admin/emergency-contacts/${id}/verification`, body)),
};

export const CATEGORY_LABELS = {
  ambulance: 'Ambulance',
  police: 'Police',
  fire: 'Fire',
  hospital: 'Hospital',
  poison: 'Poisoning',
  mental_health: 'Mental health',
  women_children: 'Women & children',
  disaster: 'Disaster',
  tourist: 'Tourist police',
  other: 'Other',
};

/** Opens directions in Google Maps (no API key needed). */
export const directionsUrl = ({ lat, lng }) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
