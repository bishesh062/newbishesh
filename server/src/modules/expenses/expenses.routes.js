/**
 * /api/expenses — a patient's own healthcare expenses, budgets, reports and exports.
 * Reading needs the patient role; saving anything also needs a verified email address.
 */
import { Router } from 'express';
import { requireRole, requireVerifiedEmail } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import { uploadSingle } from '../files/upload.middleware.js';
import { User } from '../users/user.model.js';
import { expensesCsv, expensesPdf } from './expenseExport.js';
import * as service from './expenses.service.js';
import * as v from './expenses.validators.js';

export const expensesRouter = Router();
expensesRouter.use(requireRole(ROLES.PATIENT));

const day = (d) => (d ? d.toISOString().slice(0, 10) : undefined);

expensesRouter.get('/', validate({ query: v.listQuery }), async (req, res) => {
  const { items, meta } = await service.listExpenses(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

expensesRouter.post('/', requireVerifiedEmail, validate({ body: v.createExpenseSchema }), async (req, res) => {
  res.status(201).json({ data: await service.createExpense(req.auth.userId, req.body) });
});

expensesRouter.get('/reports', validate({ query: v.reportQuery }), async (req, res) => {
  res.json({ data: await service.report(req.auth.userId, req.query) });
});

expensesRouter.get('/budgets', async (req, res) => {
  res.json({ data: await service.budgetStatus(req.auth.userId) });
});

expensesRouter.put('/budgets', requireVerifiedEmail, validate({ body: v.budgetsSchema }), async (req, res) => {
  res.json({ data: await service.replaceBudgets(req.auth.userId, req.body.budgets) });
});

expensesRouter.get('/export', validate({ query: v.exportQuery }), async (req, res) => {
  const { format, ...filters } = req.query;
  const items = await service.expensesForExport(req.auth.userId, filters);
  const stamp = v.todayInNepal();
  res.setHeader('Cache-Control', 'private, no-store');
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="healthcare-expenses-${stamp}.csv"`);
    res.send(expensesCsv(items));
    return;
  }
  const user = await User.findById(req.auth.userId).select('name').lean();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="healthcare-expenses-${stamp}.pdf"`);
  expensesPdf(items, { patientName: user?.name, from: day(filters.from), to: day(filters.to), category: filters.category }).pipe(res);
});

expensesRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.getExpense(req.auth.userId, req.params.id) });
});

expensesRouter.put('/:id', requireVerifiedEmail, validate({ params: v.idParams, body: v.updateExpenseSchema }), async (req, res) => {
  res.json({ data: await service.updateExpense(req.auth.userId, req.params.id, req.body) });
});

expensesRouter.delete('/:id', requireVerifiedEmail, validate({ params: v.idParams }), async (req, res) => {
  await service.deleteExpense(req.auth.userId, req.params.id);
  res.status(204).end();
});

expensesRouter.post('/:id/receipt', requireVerifiedEmail, validate({ params: v.idParams }), uploadSingle('file', { kinds: ['pdf', 'image'] }), async (req, res) => {
  res.status(201).json({ data: await service.attachReceipt(req.auth.userId, req.params.id, req.file) });
});

expensesRouter.delete('/:id/receipt', requireVerifiedEmail, validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.removeReceipt(req.auth.userId, req.params.id) });
});
