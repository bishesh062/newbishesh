import { api, unwrap, unwrapList } from './api.js';

export const doctorsApi = {
  search: async (params) => unwrapList(await api.get('/doctors', { params })),
  publicProfile: async (id) => unwrap(await api.get(`/doctors/${id}`)),
  me: async () => unwrap(await api.get('/doctors/me')),
  update: async (body) => unwrap(await api.patch('/doctors/me', body)),
  uploadCredential: async (file) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap(await api.post('/doctors/me/credentials', form));
  },
  deleteCredential: (fileId) => api.delete(`/doctors/me/credentials/${fileId}`),
  uploadPhoto: async (file) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap(await api.post('/doctors/me/photo', form));
  },
  submit: async () => unwrap(await api.post('/doctors/me/submit-verification')),
  setAvailability: async (body) => unwrap(await api.put('/doctors/me/availability', body)),
  affiliations: async () => unwrap(await api.get('/doctors/me/affiliations')),
  requestAffiliation: async (body) => unwrap(await api.post('/doctors/me/affiliations', body)),
  respondAffiliation: async (id, action) => unwrap(await api.post(`/doctors/me/affiliations/${id}/${action}`)),
};

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
