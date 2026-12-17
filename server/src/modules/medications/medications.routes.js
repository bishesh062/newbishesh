/**
 * /api/medications — a patient's medicines from their prescriptions, reminder schedules and
 * dose history. Patients only; every query is limited to the signed-in patient's own records.
 */
import { Router } from 'express';
import { requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import * as service from './medications.service.js';
import * as v from './medications.validators.js';

export const medicationsRouter = Router();
medicationsRouter.use(requireRole(ROLES.PATIENT));

medicationsRouter.get('/', async (req, res) => {
  res.json({ data: await service.listMedications(req.auth.userId) });
});

medicationsRouter.get('/today', async (req, res) => {
  res.json({ data: await service.todayView(req.auth.userId) });
});

medicationsRouter.get('/doses', validate({ query: v.historyQuery }), async (req, res) => {
  const { items, meta } = await service.doseHistory(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

medicationsRouter.delete('/doses/:doseId', validate({ params: v.doseParams }), async (req, res) => {
  res.json({ data: await service.undoDose(req.auth.userId, req.params.doseId) });
});

medicationsRouter.post('/', validate({ body: v.createScheduleSchema }), async (req, res) => {
  res.status(201).json({ data: await service.createSchedule(req.auth.userId, req.body) });
});

medicationsRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.getSchedule(req.auth.userId, req.params.id) });
});

medicationsRouter.put('/:id', validate({ params: v.idParams, body: v.updateScheduleSchema }), async (req, res) => {
  res.json({ data: await service.updateSchedule(req.auth.userId, req.params.id, req.body) });
});

for (const action of ['pause', 'resume', 'stop']) {
  medicationsRouter.post(`/:id/${action}`, validate({ params: v.idParams }), async (req, res) => {
    res.json({ data: await service.changeStatus(req.auth.userId, req.params.id, action) });
  });
}

medicationsRouter.delete('/:id', validate({ params: v.idParams }), async (req, res) => {
  await service.deleteSchedule(req.auth.userId, req.params.id);
  res.status(204).end();
});

medicationsRouter.post('/:id/doses', validate({ params: v.idParams, body: v.recordDoseSchema }), async (req, res) => {
  res.status(201).json({ data: await service.recordDose(req.auth.userId, req.params.id, req.body) });
});
