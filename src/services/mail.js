// Sends one email now, for account links. Phase 5 adds the queue around this.
import nodemailer from 'nodemailer';
import { config } from '../lib/config.js';
import { renderEmail } from '../lib/email-template.js';

const m = config.mail;
/** Replaced in tests. Null when no mailbox is set up. */
export const mailer = { transport: m && nodemailer.createTransport({ host: m.host, port: m.port, secure: m.port === 465, auth: m.user ? { user: m.user, pass: m.pass } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 }), from: m?.from || 'shop@example.invalid' };
export const canSend = () => Boolean(mailer.transport);

/** True when the mail server took it. Never throws, and never logs the content. */
export async function sendNow(to, email, data = {}, { origin = config.appUrl } = {}) {
  if (!mailer.transport) return false;
  const { subject, html, text } = renderEmail(email, data, { origin, isMarketing: false });
  try { await mailer.transport.sendMail({ from: mailer.from, to: { address: to, name: '' }, subject, html, text }); return true; } catch (err) { console.error('An email could not be sent:', err.code || err.message); return false; }
}
