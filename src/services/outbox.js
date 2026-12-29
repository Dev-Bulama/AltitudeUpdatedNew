// Every email but account links. A row is written with the change it reports, then sent
// straight after. What cannot be sent stays, to be tried again.
import { db, json, sqlDate } from '../db/connection.js';
import { digest, newToken } from '../lib/secrets.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { inline, money } from '../lib/format.js';
import { canSend, sendNow } from './mail.js';
import { composeStep, textFor } from './sequences.js';
import { resultValues } from './growth.js';
import { composeReminder } from './reminders.js';

/** A new way into one order. Only a fingerprint of the token is stored. */
export async function newLink(order_id, purpose, hours = Number(settingOf(store.groups, 'link_hours')), trx = db) {
  const token = newToken(); await trx('order_links').insert({ id: digest(token), order_id, purpose, expires_at: sqlDate(Date.now() + hours * 3600_000), created_at: sqlDate() }); return token;
}
/** Writes an email once: a second with the same key changes nothing. */
export const queueEmail = async (kind, { key, to, order_id = null, data = {}, send_at = new Date() }, trx = db) => trx('email_queue').insert({ dedupe_key: key, kind, to_address: to, order_id, data: JSON.stringify(data), send_at: sqlDate(send_at), created_at: sqlDate() }).onConflict('dedupe_key').ignore();

const notes = (list) => list.filter(Boolean).join('\n\n');
/** What the merge tags stand for in an email about an order. */
const VALUES = {
  order: (o, d) => ({ order_items: d.items, order_total: money(o.total_kobo), order_notes: notes([d.digital && 'The button works for a limited time. You can ask for a new one from Track an order whenever you like.', d.codes && 'You also have codes to share. They are on the same page as your downloads.', o.delivery && 'We will email you when your parcel leaves us.']) }),
  links: () => ({}),
  status: (o, d) => ({ update_title: d.label, update_text: d.text, tracking: d.tracking ? `${d.courier || 'Courier'}, tracking number ${d.tracking}` : '' }),
  refund: (o, d) => ({ refund_amount: money(d.amount_kobo), refund_note: d.full ? 'The digital copies from this order are now closed.' : '' }),
  gift: (o, d) => ({ gift_from: d.from, gift_to: d.to, gift_message: d.msg && `“${d.msg}”`, book_title: `${d.title} (${inline(d.label)})`, code: d.code }),
  code: (o, d) => ({ gift_from: d.from, first_name: d.name, book_title: `${d.title} (${inline(d.label)})`, code: d.code }),
  quote: (o, d) => ({ organisation: d.organisation, order_items: d.items, order_total: money(o.total_kobo), quote_note: d.note }),
  subscribe: () => ({}),
  audit: (o, d) => ({ ...resultValues(d), first_name: d.name }), resource: (o, d) => ({ resource_title: d.title, resource_link: `${d.origin}/free-resources/${d.slug}?k=${d.k}` }),
};
async function deliver(row) {
  // Names and messages come from customers: keep each on one line, without
  // brackets, so none can pass for a merge tag.
  const data = Object.fromEntries(Object.entries(json(row.data, {})).map(([k, v]) => [k, typeof v === 'string' && !['items', 'message'].includes(k) ? v.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim() : v])), order = row.order_id && await db('orders').where({ id: row.order_id }).first(), origin = data.origin; if (order) order.delivery = json(order.delivery);
  if (row.kind === 'step') { const mail = await composeStep(row, origin); if (!mail) return 'skipped'; return (await sendNow(row.to_address, mail.step, mail.values, mail.options)) ? 'sent' : 'failed'; }
  if (row.kind === 'contact') return (await sendNow(row.to_address, { subject: 'Message from {{name}}', body: '# Message from {{name}}\n\n{{message}}\n\n{{about}}\n\nTo answer, reply to this email.' }, { name: data.name, message: data.message, about: [data.reason && `About: ${data.reason}`, data.order && `Order ${data.order}`].filter(Boolean).join('. ') }, { origin, replyTo: data.from })) ? 'sent' : 'failed';
  // Whatever is true now counts: a refunded gift must not go out tomorrow.
  if (['gift', 'code'].includes(row.kind) && !(await db('codes').where({ code: data.code, order_id: row.order_id }).whereNull('used_at').first())) return 'skipped';
  const extra = row.kind === 'reminder' ? await composeReminder(row, origin) : {}; if (!extra) return 'skipped';
  const values = { order_number: order?.number, first_name: (order?.name || '').split(' ')[0], order_link: `${origin}/track`, store_name: store.settings.store_name || 'Altitude Within', ...VALUES[row.kind]?.(order, data), ...extra.values };
  if (['order', 'links'].includes(row.kind) && (data.digital || row.kind === 'links')) values.download_url = `${origin}/d/${await newLink(row.order_id, 'email')}`;
  if (row.kind === 'quote') values.pay_link = `${origin}/pay/${await newLink(row.order_id, 'pay', 24 * 30)}`;
  if (row.kind === 'subscribe' || data.join) { if (data.join) values.join_note = 'You also ticked the box for our emails. Confirm it here and we will start. If you do nothing, you will not get them.'; const token = newToken(); await db('email_queue').where({ id: row.id }).update({ token: digest(token) }); values.confirm_link = `${origin}/join/${token}`; }
  return (await sendNow(row.to_address, await textFor(row.kind), values, extra.options || { origin })) ? 'sent' : 'failed';
}
export const MAX_TRIES = 5;
/** Sends what is due. Safe to run from several places at once: each row is
 *  claimed before it is sent. Emails about orders go before letters, and none
 *  go beyond the hourly limit of the mailbox. */
export async function sendDue(limit = 10, until = Infinity) {
  if (!db || !canSend()) return 0;
  const lastHour = Number((await db('email_queue').where({ status: 'sent' }).where('sent_at', '>', sqlDate(Date.now() - 3600_000)).count('* as n').first()).n), room = Math.min(limit, Number(settingOf(store.groups, 'hourly_limit')) - lastHour); if (room <= 0) return 0;
  // A row left "sending" by a stopped process is picked up again.
  // Looked up first, then changed by id: a change over a range can deadlock with another sender.
  const stuck = await db('email_queue').where({ status: 'sending' }).where('send_at', '<', sqlDate(Date.now() - 15 * 60_000)).pluck('id');
  if (stuck.length) await db('email_queue').whereIn('id', stuck).where({ status: 'sending' }).where('send_at', '<', sqlDate(Date.now() - 15 * 60_000)).update({ status: 'waiting' });
  let n = 0;
  for (const { id } of await db('email_queue').where({ status: 'waiting' }).where('send_at', '<=', sqlDate()).orderByRaw("kind IN ('step', 'reminder'), send_at, id").limit(room).select('id')) {
    if (Date.now() > until) break;
    if (!(await db('email_queue').where({ id, status: 'waiting' }).update({ status: 'sending', send_at: sqlDate(), attempts: db.raw('attempts + 1') }))) continue;
    const row = await db('email_queue').where({ id }).first(); let result = 'failed', last_error = null;
    try { result = await deliver(row); if (result === 'failed') last_error = 'The mail server did not take it.'; } catch (err) { last_error = String(err.message).slice(0, 200); console.error('Email', id, 'failed:', err.code || err.message); }
    if (result === 'failed') await db('email_queue').where({ id }).update({ last_error, status: row.attempts >= MAX_TRIES ? 'failed' : 'waiting', send_at: sqlDate(Date.now() + 5 * 60_000 * 2 ** (row.attempts - 1)) });
    else { await db('email_queue').where({ id }).update({ status: result, sent_at: sqlDate(), last_error: null }); n += 1; }
  }
  return n;
}
/** Sends after the current answer has gone out, so nobody waits for it. */
export const sendSoon = () => { sendDue().catch((e) => console.error('Sending emails:', e.code || e.message)); };
