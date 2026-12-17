import { z } from 'zod';
import { isoDate, text } from '../../common/validation.js';

const num = (min, max) => z.number().min(min).max(max).optional();

export const saveConsultationSchema = z.object({
  chiefComplaint: text(1000).optional(),
  history: text(5000).optional(),
  examination: text(5000).optional(),
  assessment: text(3000).optional(),
  plan: text(3000).optional(),
  advice: text(3000).optional(),
  vitals: z
    .object({
      bpSystolic: num(40, 300),
      bpDiastolic: num(20, 200),
      pulse: num(20, 250),
      temperatureC: num(30, 45),
      respiratoryRate: num(4, 80),
      spo2: num(50, 100),
      weightKg: num(0.3, 400),
      heightCm: num(20, 260),
    })
    .optional(),
  followUpDate: z.preprocess((v) => (v === '' ? undefined : v), isoDate.optional()),
  amendmentReason: text(500).optional(),
});
