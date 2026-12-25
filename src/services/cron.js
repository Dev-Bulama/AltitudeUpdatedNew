// Work that needs no visitor. The hosting cron job asks for it every five
// minutes. Each part stands alone, and all of it is safe to run twice at once.
import { config } from '../lib/config.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { db, json, sqlDate } from '../db/connection.js';
import { makeCopies, tidyCopies } from './copies.js';
import { settle } from './commerce.js';
import { planReminders } from './reminders.js';
import { sendDue } from './outbox.js';

const MINUTE = 60_000, DAY = 1440 * MINUTE;
/** Payments whose webhook never came: ask about a few from the last day. */
async function checkPayments(origin, until) {
  let n = 0; for (const { reference } of await db('payments').where({ status: 'pending' }).whereBetween('created_at', [sqlDate(Date.now() - DAY), sqlDate(Date.now() - 10 * MINUTE)]).orderByRaw('RAND()').limit(8).select('reference')) {
    if (Date.now() > until) break; if (await settle(reference, { origin }).catch((e) => { console.error('Checking a payment:', e.message); return null; }) === 'paid') n += 1;
  }
  return n;
}
async function tidy() {
  await db('rate_limits').where('resets_at', '<', sqlDate(Date.now() - DAY)).limit(2000).del();
  await db('order_links').where('expires_at', '<', sqlDate(Date.now() - 30 * DAY)).limit(500).del();
  await tidyCopies();
  const months = Number(settingOf(store.groups, 'retention')); if (months > 0) await db('audit_logs').whereRaw('created_at < UTC_TIMESTAMP() - INTERVAL ? MONTH', [months]).orderBy('id').limit(2000).del();
}
export async function runCron(origin) {
  const until = Date.now() + 60_000, links = config.appUrl || origin, done = { payments: 0, emails: 0 }, part = async (name, job) => { try { return await job(); } catch (e) { console.error(`Cron, ${name}:`, e.code || e.message); done.problem = name; return 0; } };
  done.payments = await part('payments', () => checkPayments(links, until - 30_000)); done.reminders = await part('reminders', () => planReminders(links)); done.emails = await part('emails', () => sendDue(50, until)); done.pdfs = await part('PDFs', () => makeCopies(until)); await part('tidying', tidy);
  await db('settings').insert({ name: 'cron', value: JSON.stringify({ at: new Date().toISOString(), ...done }) }).onConflict('name').merge(); return done;
}
export async function lastRun() { const row = db && await db('settings').where({ name: 'cron' }).first(), v = row && json(row.value); return v ? { ...v, is_late: Date.now() - new Date(v.at) > 30 * MINUTE } : null; }
