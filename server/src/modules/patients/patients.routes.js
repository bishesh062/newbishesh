import { Router } from 'express';
import { authenticate, requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import * as service from './patients.service.js';
import { LIST_SCHEMAS, updatePatientProfileSchema } from './patients.validators.js';
import { patientHealthRouter } from './patientHealth.routes.js';
import { patientAppointmentsRouter } from '../appointments/appointments.routes.js';
import { patientPrescriptionsRouter } from '../prescriptions/prescriptions.routes.js';
import { patientOrdersRouter } from '../orders/orders.routes.js';

export const patientsRouter = Router();
patientsRouter.use(authenticate);

patientsRouter.post('/profile', async (req, res) => {
  res.status(201).json({ data: await service.createProfileForUser(req.auth.userId) });
});

const me = Router();
me.use(requireRole(ROLES.PATIENT));

me.get('/profile', async (req, res) => {
  res.json({ data: await service.getProfile(req.auth.userId) });
});

me.patch('/profile', validate({ body: updatePatientProfileSchema }), async (req, res) => {
  res.json({ data: await service.updateProfile(req.auth.userId, req.body) });
});

for (const [path, { field, schema }] of Object.entries(LIST_SCHEMAS)) {
  me.put(`/${path}`, validate({ body: schema }), async (req, res) => {
    res.json({ data: await service.replaceList(req.auth.userId, field, req.body) });
  });
}

me.use('/appointments', patientAppointmentsRouter);
me.use('/prescriptions', patientPrescriptionsRouter);
me.use('/orders', patientOrdersRouter);
me.use(patientHealthRouter);

patientsRouter.use('/me', me);
