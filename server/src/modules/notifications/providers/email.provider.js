/**
 * Email delivery behind one small interface: send({ to, subject, text, html }).
 *
 * Providers (EMAIL_PROVIDER):
 *  - console : development only. Nothing is delivered; the email is printed to the server log.
 *  - memory  : tests. Emails are kept in an in-memory outbox so tests can read links/tokens.
 *  - smtp    : any SMTP service via Nodemailer (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS).
 *  - resend  : Resend HTTP API (RESEND_API_KEY).
 */
import nodemailer from 'nodemailer';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';

export const memoryOutbox = [];

function consoleProvider() {
  return {
    name: 'console',
    live: false,
    async send(message) {
      logger.info(
        { to: message.to, subject: message.subject },
        `[DEV EMAIL — not delivered]\n${message.text}`,
      );
      return { id: `console-${Date.now()}` };
    },
  };
}

function memoryProvider() {
  return {
    name: 'memory',
    live: false,
    async send(message) {
      memoryOutbox.push({ ...message, sentAt: new Date() });
      return { id: `memory-${memoryOutbox.length}` };
    },
  };
}

function smtpProvider() {
  if (!env.SMTP_HOST) throw new Error('EMAIL_PROVIDER=smtp requires SMTP_HOST');
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return {
    name: 'smtp',
    live: true,
    async send(message) {
      const info = await transporter.sendMail({ from: env.EMAIL_FROM, ...message });
      return { id: info.messageId };
    },
  };
}

function resendProvider() {
  if (!env.RESEND_API_KEY) throw new Error('EMAIL_PROVIDER=resend requires RESEND_API_KEY');
  return {
    name: 'resend',
    live: true,
    async send(message) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Resend responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const body = await res.json();
      return { id: body.id };
    },
  };
}

let provider;
export function getEmailProvider() {
  if (!provider) {
    const factories = { console: consoleProvider, memory: memoryProvider, smtp: smtpProvider, resend: resendProvider };
    provider = factories[env.EMAIL_PROVIDER]();
  }
  return provider;
}
