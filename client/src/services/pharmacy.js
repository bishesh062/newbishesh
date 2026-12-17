/**
 * Public directory (hospitals, pharmacies, medicines), pharmacy inventory and orders, reports.
 */
import { api, unwrap, unwrapList } from './api.js';

/** Drops empty values so they are not sent as query parameters. */
const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== false));

// ----- Public -----

export const hospitalsApi = {
  search: async (params) => unwrapList(await api.get('/hospitals', { params: clean(params) })),
  get: async (id) => unwrap(await api.get(`/hospitals/${id}`)),
};

export const pharmaciesApi = {
  search: async (params) => unwrapList(await api.get('/pharmacies', { params: clean(params) })),
  get: async (id) => unwrap(await api.get(`/pharmacies/${id}`)),
  stock: async (id, params) => unwrapList(await api.get(`/pharmacies/${id}/stock`, { params: clean(params) })),
};

export const medicinesApi = {
  search: async (params) => unwrapList(await api.get('/medicines', { params: clean(params) })),
  get: async (id) => unwrap(await api.get(`/medicines/${id}`)),
  availability: async (id, params) => unwrap(await api.get(`/medicines/${id}/availability`, { params: clean(params) })),
};

export const adminMedicinesApi = {
  list: async (params) => unwrapList(await api.get('/admin/medicines', { params: clean(params) })),
  create: async (body) => unwrap(await api.post('/admin/medicines', body)),
  update: async (id, body) => unwrap(await api.patch(`/admin/medicines/${id}`, body)),
};

// ----- Pharmacy staff -----

export const inventoryApi = {
  list: async (orgId, params) => unwrapList(await api.get(`/organizations/${orgId}/inventory`, { params: clean(params) })),
  summary: async (orgId) => unwrap(await api.get(`/organizations/${orgId}/inventory/summary`)),
  create: async (orgId, body) => unwrap(await api.post(`/organizations/${orgId}/inventory`, body)),
  update: async (orgId, itemId, body) => unwrap(await api.patch(`/organizations/${orgId}/inventory/${itemId}`, body)),
  adjust: async (orgId, itemId, body) => unwrap(await api.post(`/organizations/${orgId}/inventory/${itemId}/stock`, body)),
  movements: async (orgId, itemId, params) => unwrapList(await api.get(`/organizations/${orgId}/inventory/${itemId}/movements`, { params: clean(params) })),
  suggestions: async (orgId) => unwrap(await api.get(`/organizations/${orgId}/inventory/medicine-suggestions`)),
  suggest: async (orgId, body) => unwrap(await api.post(`/organizations/${orgId}/inventory/medicine-suggestions`, body)),
};

export const orgOrdersApi = {
  list: async (orgId, params) => unwrapList(await api.get(`/organizations/${orgId}/orders`, { params: clean(params) })),
  get: async (orgId, id) => unwrap(await api.get(`/organizations/${orgId}/orders/${id}`)),
  quote: async (orgId, id, body) => unwrap(await api.post(`/organizations/${orgId}/orders/${id}/quote`, body)),
  advance: async (orgId, id, body) => unwrap(await api.post(`/organizations/${orgId}/orders/${id}/status`, body)),
  dispense: async (orgId, id, body) => unwrap(await api.post(`/organizations/${orgId}/orders/${id}/dispense`, body)),
  reject: async (orgId, id, body) => unwrap(await api.post(`/organizations/${orgId}/orders/${id}/reject`, body)),
};

export const reportsApi = {
  summary: async (orgId, params) => unwrap(await api.get(`/organizations/${orgId}/reports/summary`, { params: clean(params) })),
};

// ----- Patient -----

export const ordersApi = {
  mine: async (params) => unwrapList(await api.get('/patients/me/orders', { params: clean(params) })),
  create: async (body) => unwrap(await api.post('/patients/me/orders', body)),
  get: async (id) => unwrap(await api.get(`/patients/me/orders/${id}`)),
  confirm: async (id) => unwrap(await api.post(`/patients/me/orders/${id}/confirm`)),
  cancel: async (id, body) => unwrap(await api.post(`/patients/me/orders/${id}/cancel`, body)),
};

// ----- Labels -----

export const ORDER_STATUS = {
  requested: { label: 'Waiting for quote', tone: 'amber' },
  quoted: { label: 'Quote ready', tone: 'blue' },
  confirmed: { label: 'Confirmed', tone: 'brand' },
  preparing: { label: 'Being prepared', tone: 'brand' },
  ready: { label: 'Ready', tone: 'green' },
  dispensed: { label: 'Completed', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
  rejected: { label: 'Declined', tone: 'red' },
  expired: { label: 'Expired', tone: 'slate' },
};

export const STOCK_LEVEL = {
  in_stock: { label: 'In stock', tone: 'green' },
  low: { label: 'Limited stock', tone: 'amber' },
  out_of_stock: { label: 'Out of stock', tone: 'red' },
  expired: { label: 'Expired', tone: 'red' },
  inactive: { label: 'Hidden', tone: 'slate' },
};

export const MOVEMENT_LABELS = {
  initial: 'Opening stock',
  restock: 'Restock',
  adjustment: 'Adjustment',
  damaged: 'Damaged',
  expired: 'Expired',
  returned: 'Returned',
  dispensed: 'Dispensed',
};

export const STOCK_UNITS = ['tablet', 'capsule', 'strip', 'bottle', 'tube', 'vial', 'ampoule', 'sachet', 'inhaler', 'pack', 'unit'];

export const MEDICINE_FORMS = ['tablet', 'capsule', 'syrup', 'suspension', 'solution', 'drops', 'injection', 'infusion', 'cream', 'ointment', 'gel', 'inhaler', 'powder', 'sachet', 'suppository', 'patch', 'spray', 'other'];
export const MEDICINE_ROUTES = ['oral', 'topical', 'injection', 'inhalation', 'eye', 'ear', 'nasal', 'rectal', 'vaginal', 'other'];

export const HOSPITAL_TYPES = { government: 'Government', private: 'Private', community: 'Community', teaching: 'Teaching', nonprofit: 'Non-profit', other: 'Other' };
