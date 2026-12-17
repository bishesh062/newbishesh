import { api, unwrap } from './api.js';

export const patientsApi = {
  profile: async () => unwrap(await api.get('/patients/me/profile')),
  updateProfile: async (body) => unwrap(await api.patch('/patients/me/profile', body)),
  replaceList: async (path, items) => unwrap(await api.put(`/patients/me/${path}`, items)),
  createProfile: async () => unwrap(await api.post('/patients/profile')),
};
