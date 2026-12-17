/**
 * Queues emails as background jobs so a slow or failing provider never blocks a request,
 * and failed deliveries are retried automatically.
 */
import { enqueue, registerJobHandler } from '../jobs/queue.js';
import { getEmailProvider } from './providers/email.provider.js';

export const EMAIL_JOB = 'email.send';

registerJobHandler(EMAIL_JOB, async ({ to, subject, text, html }) => {
  await getEmailProvider().send({ to, subject, text, html });
});

export function queueEmail(to, template, { dedupeKey } = {}) {
  return enqueue(EMAIL_JOB, { to, subject: template.subject, text: template.text, html: template.html }, { dedupeKey });
}
