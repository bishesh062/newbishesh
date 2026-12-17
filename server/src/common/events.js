/**
 * In-process domain events, so modules can react to each other without importing each other
 * (e.g. pharmacy inventory refreshes its copy of a pharmacy's location when the pharmacy moves).
 */
import { EventEmitter } from 'node:events';
import { logger } from '../config/logger.js';

const bus = new EventEmitter();
bus.setMaxListeners(50);

export const EVENTS = Object.freeze({
  ORGANIZATION_UPDATED: 'organization.updated',
  PRACTITIONER_UPDATED: 'practitioner.updated',
  MEDICINE_UPDATED: 'medicine.updated',
  ORDER_DISPENSED: 'order.dispensed',
  PRESCRIPTION_AMENDED: 'prescription.amended', // { previous, current }
  PRESCRIPTION_REVOKED: 'prescription.revoked', // the revoked prescription
  USER_TIMEZONE_CHANGED: 'user.timezone_changed', // { userId, timezone }
});

export function emitEvent(name, payload) {
  for (const listener of bus.listeners(name)) {
    Promise.resolve()
      .then(() => listener(payload))
      .catch((err) => logger.error({ err, event: name }, 'Event listener failed'));
  }
}

export function onEvent(name, listener) {
  bus.on(name, listener);
}

/** Awaits all listeners (used where the caller must wait for consistency, e.g. in tests). */
export async function emitEventAndWait(name, payload) {
  await Promise.all(bus.listeners(name).map((listener) => Promise.resolve(listener(payload))));
}
