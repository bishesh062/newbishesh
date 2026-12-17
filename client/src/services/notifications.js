import { api, unwrapList } from './api.js';

export const notificationsApi = {
  list: async (params) => unwrapList(await api.get('/notifications', { params })),
  markRead: (id) => api.post(`/notifications/${id}/read`),
  markAllRead: () => api.post('/notifications/read-all'),
};
