import { api, unwrap, unwrapList } from './api.js';

export const healthContentApi = {
  list: async (params) => unwrapList(await api.get('/health-content', { params })),
  topics: async () => unwrap(await api.get('/health-content/topics')),
  get: async (slug) => unwrap(await api.get(`/health-content/${encodeURIComponent(slug)}`)),
};

export const contentAdminApi = {
  list: async (params) => unwrapList(await api.get('/admin/content', { params })),
  get: async (id) => unwrap(await api.get(`/admin/content/${id}`)),
  create: async (body) => unwrap(await api.post('/admin/content', body)),
  update: async (id, body) => unwrap(await api.put(`/admin/content/${id}`, body)),
  review: async (id, body) => unwrap(await api.post(`/admin/content/${id}/review`, body)),
  publish: async (id, body) => unwrap(await api.post(`/admin/content/${id}/publish`, body)),
  revise: async (id) => unwrap(await api.post(`/admin/content/${id}/revise`)),
  archive: async (id, body) => unwrap(await api.post(`/admin/content/${id}/archive`, body)),
  markVerified: async (id, body) => unwrap(await api.post(`/admin/content/${id}/verified`, body)),
  remove: (id) => api.delete(`/admin/content/${id}`),
};

export const ARTICLE_STATUS = { draft: 'Draft', published: 'Published', superseded: 'Replaced by a newer version', archived: 'Withdrawn' };
