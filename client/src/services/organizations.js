import { api, unwrap, unwrapList } from './api.js';

export const orgApi = {
  get: async (orgId) => unwrap(await api.get(`/organizations/${orgId}`)),
  updateProfile: async (orgId, body) => unwrap(await api.patch(`/organizations/${orgId}/profile`, body)),
  updateHospitalDetails: async (orgId, body) => unwrap(await api.patch(`/organizations/${orgId}/hospital-details`, body)),
  updatePharmacyDetails: async (orgId, body) => unwrap(await api.patch(`/organizations/${orgId}/pharmacy-details`, body)),
  uploadDocument: async (orgId, file) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap(await api.post(`/organizations/${orgId}/documents`, form));
  },
  deleteDocument: (orgId, fileId) => api.delete(`/organizations/${orgId}/documents/${fileId}`),
  uploadLogo: async (orgId, file) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap(await api.post(`/organizations/${orgId}/logo`, form));
  },
  submitVerification: async (orgId) => unwrap(await api.post(`/organizations/${orgId}/submit-verification`)),
  staff: async (orgId) => unwrap(await api.get(`/organizations/${orgId}/staff`)),
  invite: async (orgId, body) => unwrap(await api.post(`/organizations/${orgId}/staff/invitations`, body)),
  updateStaff: async (orgId, membershipId, body) => unwrap(await api.patch(`/organizations/${orgId}/staff/${membershipId}`, body)),
  removeStaff: (orgId, membershipId) => api.delete(`/organizations/${orgId}/staff/${membershipId}`),
  auditLogs: async (orgId, page) => unwrapList(await api.get(`/organizations/${orgId}/audit-logs`, { params: { page } })),
};

/** Opens a private file (authenticated download) in a new tab or saves it. */
export async function openPrivateFile(url, filename) {
  let res;
  try {
    res = await api.get(url.replace(/^\/api/, ''), { responseType: 'blob' });
  } catch (error) {
    // Error bodies arrive as a Blob too: turn the JSON back into an object so the message shows.
    const body = error.response?.data;
    if (body instanceof Blob && body.type.includes('json')) {
      try {
        error.response.data = JSON.parse(await body.text());
      } catch {
        // keep the original error
      }
    }
    throw error;
  }
  const blobUrl = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = blobUrl;
  if (filename) a.download = filename;
  else a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

export const affiliationsApi = {
  list: async (orgId) => unwrap(await api.get(`/organizations/${orgId}/affiliations`)),
  invite: async (orgId, body) => unwrap(await api.post(`/organizations/${orgId}/affiliations`, body)),
  respond: async (orgId, id, action) => unwrap(await api.post(`/organizations/${orgId}/affiliations/${id}/${action}`)),
};
