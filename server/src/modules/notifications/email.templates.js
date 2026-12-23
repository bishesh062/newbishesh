/**
 * Plain, accessible email templates. Emails never contain medical details by default — they tell
 * the user something happened and link back to the platform, where access is authenticated.
 */
import { env } from '../../config/env.js';

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout({ heading, paragraphs, action }) {
  const htmlParas = paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.5">${escapeHtml(p)}</p>`).join('');
  const button = action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="background:#0f766e;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(action.label)}</a></p>
       <p style="font-size:13px;color:#475569">If the button does not work, copy this link into your browser:<br>${escapeHtml(action.url)}</p>`
    : '';
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;background:#f8fafc;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:28px">
  <h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(heading)}</h1>${htmlParas}${button}
  <p style="font-size:12px;color:#64748b;margin-top:28px">You are receiving this because of activity on your account. For medical emergencies, contact emergency services immediately.</p>
  </div></body></html>`;
  const text = [heading, '', ...paragraphs, ...(action ? ['', `${action.label}: ${action.url}`] : [])].join('\n');
  return { html, text };
}

export function verificationEmail({ name, token }) {
  const url = `${env.CLIENT_URL}/verify-email?token=${encodeURIComponent(token)}`;
  return {
    subject: 'Verify your email address',
    ...layout({
      heading: `Welcome, ${name}`,
      paragraphs: ['Please confirm your email address to finish setting up your account. This link expires in 24 hours.'],
      action: { label: 'Verify email', url },
    }),
  };
}

export function passwordResetEmail({ name, token }) {
  const url = `${env.CLIENT_URL}/reset-password?token=${encodeURIComponent(token)}`;
  return {
    subject: 'Reset your password',
    ...layout({
      heading: `Hello ${name}`,
      paragraphs: [
        'We received a request to reset your password. This link expires in 1 hour and can be used once.',
        'If you did not request this, you can ignore this email — your password will not change.',
      ],
      action: { label: 'Reset password', url },
    }),
  };
}

/** Account security notices (two-factor sign-in turned on or off, recovery code used). */
export function securityEmail({ name, heading, paragraphs }) {
  return {
    subject: heading,
    ...layout({ heading, paragraphs: [`Hello ${name},`, ...paragraphs], action: { label: 'Review your account', url: `${env.CLIENT_URL}/account` } }),
  };
}

export function notificationEmail({ title, body, link }) {
  return {
    subject: title,
    ...layout({
      heading: title,
      paragraphs: [body],
      action: link ? { label: 'Open the platform', url: `${env.CLIENT_URL}${link}` } : undefined,
    }),
  };
}
