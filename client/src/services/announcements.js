import { api, unwrap, unwrapList } from './api.js';

export const announcementsApi = {
  active: async () => unwrap(await api.get('/announcements')),
};

export const announcementsAdminApi = {
  list: async (params) => unwrapList(await api.get('/admin/announcements', { params })),
  create: async (body) => unwrap(await api.post('/admin/announcements', body)),
  update: async (id, body) => unwrap(await api.put(`/admin/announcements/${id}`, body)),
  publish: async (id, body) => unwrap(await api.post(`/admin/announcements/${id}/publish`, body)),
  archive: async (id) => unwrap(await api.post(`/admin/announcements/${id}/archive`)),
  remove: (id) => api.delete(`/admin/announcements/${id}`),
};

export const systemApi = {
  status: async () => unwrap(await api.get('/admin/system')),
  testEmail: async () => unwrap(await api.post('/admin/system/test-email')),
  job: async (id) => unwrap(await api.get(`/admin/system/jobs/${id}`)),
  retryJob: async (id) => unwrap(await api.post(`/admin/system/jobs/${id}/retry`)),
};
