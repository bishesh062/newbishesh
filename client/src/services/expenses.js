/**
 * A patient's healthcare expenses: entries, receipts, budgets, reports and exports.
 * Amounts are what the patient recorded (or what a pharmacy recorded at hand-over): the platform
 * does not process payments and issues no bills.
 */
import { api, unwrap, unwrapList } from './api.js';

const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));

export const expensesApi = {
  list: async (params) => unwrapList(await api.get('/expenses', { params: clean(params) })),
  create: async (body) => unwrap(await api.post('/expenses', body)),
  update: async (id, body) => unwrap(await api.put(`/expenses/${id}`, body)),
  remove: async (id) => api.delete(`/expenses/${id}`),
  report: async (params) => unwrap(await api.get('/expenses/reports', { params: clean(params) })),
  saveBudgets: async (budgets) => unwrap(await api.put('/expenses/budgets', { budgets })),
  uploadReceipt: async (id, file) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap(await api.post(`/expenses/${id}/receipt`, form));
  },
  removeReceipt: async (id) => unwrap(await api.delete(`/expenses/${id}/receipt`)),
  /** Path for openPrivateFile (the download needs the signed-in user's token). */
  exportPath: (format, filters = {}) => `/api/expenses/export?${new URLSearchParams(clean({ format, ...filters }))}`,
};

export const BUDGET_STATUS = {
  ok: { label: 'Within budget', tone: 'green' },
  near: { label: 'Close to the limit', tone: 'amber' },
  over: { label: 'Over budget', tone: 'red' },
};
