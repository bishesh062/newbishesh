import { api, unwrap } from './api.js';

/** Published site pages (About, How it works, Contact, Privacy, Terms) and contact settings. */
export const siteApi = {
  page: async (slug) => unwrap(await api.get(`/site/pages/${encodeURIComponent(slug)}`)),
  settings: async () => unwrap(await api.get('/site/settings')),
};

export const siteAdminApi = {
  pages: async () => unwrap(await api.get('/admin/site/pages')),
  page: async (slug) => unwrap(await api.get(`/admin/site/pages/${slug}`)),
  version: async (slug, version) => unwrap(await api.get(`/admin/site/pages/${slug}/versions/${version}`)),
  saveDraft: async (slug, body) => unwrap(await api.put(`/admin/site/pages/${slug}/draft`, body)),
  discardDraft: async (slug) => unwrap(await api.delete(`/admin/site/pages/${slug}/draft`)),
  publish: async (slug, body) => unwrap(await api.post(`/admin/site/pages/${slug}/publish`, body)),
  legalReview: async (slug, body) => unwrap(await api.post(`/admin/site/pages/${slug}/legal-review`, body)),
  settings: async () => unwrap(await api.get('/admin/site/settings')),
  saveSettings: async (body) => unwrap(await api.put('/admin/site/settings', body)),
};

export const SITE_PAGE_LABELS = { about: 'About', 'how-it-works': 'How it works', contact: 'Contact', privacy: 'Privacy policy', terms: 'Terms and conditions' };
export const SITE_PAGE_PATHS = { about: '/about', 'how-it-works': '/how-it-works', contact: '/contact', privacy: '/privacy', terms: '/terms' };

export const specializationsAdminApi = {
  list: async () => unwrap(await api.get('/admin/specializations')),
  create: async (body) => unwrap(await api.post('/admin/specializations', body)),
  update: async (id, body) => unwrap(await api.patch(`/admin/specializations/${id}`, body)),
};
