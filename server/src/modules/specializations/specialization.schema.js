/** Request field for a specialisation: must be one currently offered (checked in MongoDB). */
import { z } from 'zod';
import { isActiveName } from './specializations.service.js';

export const activeSpecialization = (message = 'Choose a specialization from the list') =>
  z
    .string({ error: message })
    .trim()
    .min(1, message)
    .max(80, message)
    .refine((name) => isActiveName(name), message);
