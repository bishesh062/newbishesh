import { api, unwrap, unwrapList } from './api.js';

export const medicationsApi = {
  overview: async () => unwrap(await api.get('/medications')),
  today: async () => unwrap(await api.get('/medications/today')),
  history: async (params) => unwrapList(await api.get('/medications/doses', { params })),
  get: async (id) => unwrap(await api.get(`/medications/${id}`)),
  create: async (body) => unwrap(await api.post('/medications', body)),
  update: async (id, body) => unwrap(await api.put(`/medications/${id}`, body)),
  pause: async (id) => unwrap(await api.post(`/medications/${id}/pause`)),
  resume: async (id) => unwrap(await api.post(`/medications/${id}/resume`)),
  stop: async (id) => unwrap(await api.post(`/medications/${id}/stop`)),
  remove: (id) => api.delete(`/medications/${id}`),
  recordDose: async (id, body) => unwrap(await api.post(`/medications/${id}/doses`, body)),
  undoDose: async (doseId) => unwrap(await api.delete(`/medications/doses/${doseId}`)),
};

/** Dose status words, always shown with an icon (never colour alone). */
export const DOSE_STATUS = {
  upcoming: { label: 'Upcoming', tone: 'neutral' },
  due: { label: 'Due now', tone: 'info' },
  taken: { label: 'Taken', tone: 'success' },
  skipped: { label: 'Skipped', tone: 'neutral' },
  missed: { label: 'Not recorded', tone: 'warning' },
};

export const SCHEDULE_STATUS = {
  active: 'Active',
  paused: 'Paused',
  completed: 'Course finished',
  stopped: 'Stopped',
};

export const WEEKDAYS = [
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
  { value: 7, short: 'Sun', label: 'Sunday' },
];

export const medicineName = (m) => [m.name, m.strength].filter(Boolean).join(' ');
