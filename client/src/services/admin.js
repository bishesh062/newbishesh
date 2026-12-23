import { api, unwrap, unwrapList } from './api.js';

export const adminApi = {
  stats: async () => unwrap(await api.get('/admin/stats')),
  verifications: async (params) => unwrapList(await api.get('/admin/verifications', { params })),
  practitioner: async (id) => unwrap(await api.get(`/admin/verifications/practitioners/${id}`)),
  organization: async (id) => unwrap(await api.get(`/admin/verifications/organizations/${id}`)),
  decide: async (kind, id, body) => unwrap(await api.post(`/admin/verifications/${kind === 'practitioner' ? 'practitioners' : 'organizations'}/${id}/decision`, body)),
  users: async (params) => unwrapList(await api.get('/admin/users', { params })),
  setUserStatus: async (id, body) => unwrap(await api.patch(`/admin/users/${id}/status`, body)),
  resetUserMfa: async (id, body) => unwrap(await api.post(`/admin/users/${id}/mfa-reset`, body)),
  organizations: async (params) => unwrapList(await api.get('/admin/organizations', { params })),
  auditLogs: async (params) => unwrapList(await api.get('/admin/audit-logs', { params })),
};

/** Drops empty values so they are not sent as query parameters. */
export function cleanParams(params) {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
}

export const symptomRulesApi = {
  get: async () => unwrap(await api.get('/admin/symptom-rules')),
  review: async (body) => unwrap(await api.post('/admin/symptom-rules/reviews', body)),
};
