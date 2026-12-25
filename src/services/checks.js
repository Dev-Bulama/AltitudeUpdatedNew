// What still needs setting up, tested for real where that is possible.
import crypto from 'node:crypto';
import { config } from '../lib/config.js';
import { db } from '../db/connection.js';
import { canEncrypt } from '../lib/secrets.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { lastRun } from './cron.js';
import { canSend, mailer } from './mail.js';
import { getPaymentMethods, keyStatus, paymentKeys } from './payments.js';
import * as storage from './storage.js';

const within = (job, ms) => Promise.race([job, new Promise((_, no) => { setTimeout(no, ms, new Error('No answer in time')).unref(); })]);
async function files() {
  if (storage.storageProblem) return [false, storage.storageProblem];
  const name = `check-${crypto.randomBytes(8).toString('hex')}.txt`;
  try { await within((async () => { await storage.save('private', name, Buffer.from('ok')); try { if (String(await storage.readAll('private', name)) !== 'ok') throw new Error('It came back changed'); } finally { await storage.remove('private', name); } })(), 15_000); return [true, `A test file was saved, read back and removed${config.storageDriver === 's3' ? ', in your bucket' : ''}.`]; } catch (err) { return [false, `A test file could not be saved: ${err.code || err.message}. Check the folder or the bucket keys.`]; }
}
async function email() {
  if (!canSend()) return [false, 'Add the SMTP settings and MAIL_FROM. Until then no receipts or password links can go out.'];
  try { await within(mailer.transport.verify(), 15_000); return [true, 'The mail server accepted the sign-in. Send yourself a test from Emails to see it arrive.']; } catch (err) { return [false, `The mail server refused: ${err.code || err.message}. Check the SMTP settings.`]; }
}
/** [{ name, ok, note }]. `req` shows how the host passes visitors on. */
export async function runChecks(req) {
  if (!db) return { list: [], ip: '' };
  const [stored, mailed, cron, methods] = await Promise.all([files(), email(), lastRun(), getPaymentMethods()]), test = methods.filter((m) => !keyStatus(m.id).live), real = store.books.filter((b) => b.status === 'published' && !b.is_demo);
  const priced = real.filter((b) => store.bookFormats.some((f) => f.book_id === b.id && f.is_active)), demos = store.books.some((b) => b.is_demo), drafts = store.pages.filter((p) => p.is_draft_policy && p.status === 'published').map((p) => p.title);
  const out = [
    ['Shop address', config.appUrl.startsWith('https://'), config.appUrl.startsWith('https://') ? config.appUrl : 'Set APP_URL to the full address, starting with https://. Links in emails and secure browsing depend on it.'],
    ['Files', ...stored], ['Email', ...mailed],
    ['Cron job', Boolean(cron && !cron.is_late), !config.cronSecret ? 'Add CRON_SECRET, then the cron job. DEPLOYMENT.md has the command.' : !cron ? 'It has never run. Add the cron job in hPanel.' : cron.is_late ? 'It has not run for over half an hour. Check the cron job in hPanel.' : 'It ran in the last half hour.'],
    ['Payments', methods.length > 0 && !test.length, !methods.length ? 'No way to pay is ready. Add keys under Payments.' : test.length ? `${test.map((m) => m.name).join(' and ')} still in test mode. No real money moves.` : `${methods.map((m) => m.name).join(' and ')} ready, with live keys.`],
    ...(keyStatus('paypal').ready && !paymentKeys('paypal').webhook_id ? [['PayPal webhook', false, 'Payments work without it, but add the webhook ID so an order is confirmed even when the buyer closes PayPal early.']] : []),
    ['Encryption key', canEncrypt, canEncrypt ? 'Set. Keep a copy somewhere safe.' : 'Add ENCRYPTION_KEY, 32 characters or more. Payment keys and two-step sign-in need it.'],
    ['Setup token', !config.setupToken, config.setupToken ? 'Remove SETUP_TOKEN. It has done its job.' : 'Removed.'],
    ['Books on sale', priced.length > 0 && !demos, demos ? 'Example books are still in the shop. Remove them with: npm run db -- remove-demo' : priced.length ? `${priced.length} published with a price.` : 'No published book has a price yet.'],
    ['Contact email', Boolean(settingOf(store.groups, 'reply_to')), settingOf(store.groups, 'reply_to') ? 'Set.' : 'Add a reply address in Settings, so customers can write back.'],
    ['Policies', !drafts.length, drafts.length ? `Still marked as drafts: ${drafts.join(', ')}. Read and publish your own words in Pages.` : 'Published in your own words.'],
  ].map(([name, ok, note]) => ({ name, ok, note }));
  return { list: out, ip: req.ip };
}
