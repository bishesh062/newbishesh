/** API calls for clinical features: symptom checks, appointments, notes, prescriptions, consent and records. */
import { api, unwrap, unwrapList } from './api.js';

export const symptomsApi = {
  catalog: async () => unwrap(await api.get('/symptoms/catalog')),
  extract: async (text) => unwrap(await api.post('/symptoms/extract', { text })),
  assess: async (body) => unwrap(await api.post('/symptoms/assess', body)),
  history: async (params) => unwrapList(await api.get('/patients/me/assessments', { params })),
  get: async (id) => unwrap(await api.get(`/patients/me/assessments/${id}`)),
  remove: (id) => api.delete(`/patients/me/assessments/${id}`),
};

export const appointmentsApi = {
  slots: async (profileId, params) => unwrap(await api.get(`/doctors/${profileId}/slots`, { params })),
  book: async (body) => unwrap(await api.post('/appointments', body)),
  get: async (id) => unwrap(await api.get(`/appointments/${id}`)),
  assessment: async (id) => unwrap(await api.get(`/appointments/${id}/assessment`)),
  act: async (id, action, body = {}) => unwrap(await api.post(`/appointments/${id}/${action}`, body)),
  mine: async (params) => unwrapList(await api.get('/patients/me/appointments', { params })),
  doctor: async (params) => unwrapList(await api.get('/doctors/me/appointments', { params })),
  organization: async (orgId, params) => unwrapList(await api.get(`/organizations/${orgId}/appointments`, { params })),
};

export const consultationsApi = {
  get: async (appointmentId) => unwrap(await api.get(`/appointments/${appointmentId}/consultation`)),
  save: async (appointmentId, body) => unwrap(await api.put(`/appointments/${appointmentId}/consultation`, body)),
  finalize: async (appointmentId) => unwrap(await api.post(`/appointments/${appointmentId}/consultation/finalize`)),
  mine: async () => unwrap(await api.get('/patients/me/consultations')),
};

export const prescriptionsApi = {
  forAppointment: async (appointmentId) => unwrap(await api.get(`/appointments/${appointmentId}/prescriptions`)),
  create: async (appointmentId, body) => unwrap(await api.post(`/appointments/${appointmentId}/prescriptions`, body)),
  get: async (id) => unwrap(await api.get(`/prescriptions/${id}`)),
  versions: async (id) => unwrap(await api.get(`/prescriptions/${id}/versions`)),
  amend: async (id, body) => unwrap(await api.post(`/prescriptions/${id}/amend`, body)),
  revoke: async (id, body) => unwrap(await api.post(`/prescriptions/${id}/revoke`, body)),
  mine: async (params) => unwrapList(await api.get('/patients/me/prescriptions', { params })),
  issued: async (params) => unwrapList(await api.get('/doctors/me/prescriptions', { params })),
  pdfUrl: (id) => `/api/prescriptions/${id}/pdf`,
};

export const consentsApi = {
  list: async () => unwrap(await api.get('/patients/me/consents')),
  grant: async (body) => unwrap(await api.post('/patients/me/consents', body)),
  revoke: (id) => api.delete(`/patients/me/consents/${id}`),
  accessLog: async (params) => unwrapList(await api.get('/patients/me/access-log', { params })),
};

export const recordsApi = {
  list: async (params) => unwrapList(await api.get('/patients/me/records', { params })),
  upload: async (file, fields) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v != null && v !== '') form.append(k, v);
    form.append('file', file);
    return unwrap(await api.post('/patients/me/records', form));
  },
  update: async (id, body) => unwrap(await api.patch(`/patients/me/records/${id}`, body)),
  remove: (id) => api.delete(`/patients/me/records/${id}`),
};

/** A doctor's view of their patients (consent-gated on the server). */
export const careApi = {
  patients: async () => unwrap(await api.get('/doctors/me/patients')),
  patient: async (id) => unwrap(await api.get(`/doctors/me/patients/${id}`)),
  records: async (id, params) => unwrapList(await api.get(`/doctors/me/patients/${id}/records`, { params })),
  prescriptions: async (id, params) => unwrapList(await api.get(`/doctors/me/patients/${id}/prescriptions`, { params })),
  assessments: async (id, params) => unwrapList(await api.get(`/doctors/me/patients/${id}/assessments`, { params })),
  consultations: async (id) => unwrap(await api.get(`/doctors/me/patients/${id}/consultations`)),
};

export const CONSENT_SCOPE_LABELS = {
  profile: 'Medical profile (allergies, conditions, medicines, history)',
  records: 'Uploaded documents',
  prescriptions: 'Prescriptions',
  assessments: 'Saved symptom checks',
  consultations: 'Visit notes from other doctors',
};

export const LEVEL_STYLES = {
  emergency: { tone: 'red', box: 'border-red-300 bg-red-50 text-red-900', label: 'Emergency' },
  urgent: { tone: 'amber', box: 'border-amber-300 bg-amber-50 text-amber-900', label: 'See a doctor today' },
  soon: { tone: 'blue', box: 'border-sky-300 bg-sky-50 text-sky-900', label: 'See a doctor soon' },
  self_care: { tone: 'green', box: 'border-emerald-300 bg-emerald-50 text-emerald-900', label: 'Self-care' },
};

export const APPOINTMENT_STATUS_LABELS = {
  pending: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};
