// One email to people who began to pay and stopped. The unpaid order is the
// record, so nothing extra is kept about anyone. Every rule is checked when the
// email is planned, and again at the moment it is sent.
import { db, iso, json, sqlDate } from '../db/connection.js';
import { REMINDER_WHY } from '../lib/email-template.js';
import { money } from '../lib/format.js';
import { digest, newToken } from '../lib/secrets.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { latestConsents } from './auth.js';
import { MAX_LINES, parseCart, priceCart } from './cart.js';
import { settle } from './commerce.js';
import { canSend } from './mail.js';
import { newLink, queueEmail } from './outbox.js';
import { letterOptions } from './sequences.js';

const HOUR = 3600_000, TOO_OLD = 72 * HOUR, QUIET = 14 * 24 * HOUR;
export const remindersOn = () => settingOf(store.groups, 'reminders_on') !== 'no';

/** The cart an unpaid order was made from. Prices are worked out afresh. */
async function cartOf(order) {
  const items = await db('order_items').where({ order_id: order.id }).orderBy('id'), gift = json(order.gift, null), signed = items.filter((i) => i.dedication).map((i) => [`${i.book_id}-${i.type}`, i.dedication]);
  return parseCart({ i: items.map((i) => [i.book_id, i.type, i.qty]), c: order.coupon_code || '', g: gift && { to: gift.to || '', msg: gift.msg || '', email: gift.email || '', on: gift.on || '' }, ...(signed.length ? { d: Object.fromEntries(signed) } : {}) });
}
/** Still unpaid, still wanted, and allowed. Any "no" they gave us counts. */
async function mayRemind(order) {
  if (!remindersOn() || order?.status !== 'pending' || order.kind !== 'order' || !order.email || !Number(order.total_kobo) || Date.now() - new Date(iso(order.placed_at)) > TOO_OLD + 24 * HOUR) return false;
  if (Object.values(await latestConsents(order.email)).includes(false)) return false;
  return !(await db('orders').where({ email: order.email }).whereNotNull('paid_at').where('paid_at', '>=', order.placed_at).first('id'));
}

/** Finds unfinished checkouts, for the cron job. The newest one for each
 *  address, and never twice in two weeks. */
export async function planReminders(origin, limit = 50) {
  if (!remindersOn() || !canSend()) return 0;
  const wait = Number(settingOf(store.groups, 'reminder_hours')) * HOUR, now = Date.now();
  const rows = await db('orders as o').where({ 'o.status': 'pending', 'o.kind': 'order' }).where('o.total_kobo', '>', 0).whereNot('o.email', '').whereBetween('o.placed_at', [sqlDate(now - TOO_OLD), sqlDate(now - wait)])
    .whereNotExists(db('orders as n').whereRaw('n.email = o.email').where('n.kind', 'order').where((w) => w.whereRaw('n.id > o.id').orWhereRaw('n.paid_at >= o.placed_at')))
    .whereNotExists(db('email_queue as q').whereRaw('q.to_address = o.email').where('q.kind', 'reminder').where('q.created_at', '>', sqlDate(now - QUIET)))
    .orderBy('o.id').limit(limit).select('o.*');
  let n = 0; for (const o of rows) if (await mayRemind(o)) { await queueEmail('reminder', { key: `reminder:${o.id}`, to: o.email, order_id: o.id, data: { origin } }); n += 1; }
  return n;
}

/** What the email needs, or null when it should not go out after all. */
export async function composeReminder(row, origin) {
  const load = () => db('orders').where({ id: row.order_id }).first(); let order = await load(); if (!(await mayRemind(order))) return null;
  // Ask the payment company one last time. Never chase someone who has paid.
  for (const p of await db('payments').where({ order_id: order.id, status: 'pending' })) try { await settle(p.reference, { origin }); } catch (err) { if (!err.sure) throw err; }
  if (await db('payments').where({ order_id: order.id }).whereIn('status', ['paid', 'mismatch']).first('id')) return null;
  order = await load(); if (!(await mayRemind(order))) return null;
  const { lines } = await priceCart(await cartOf(order)), good = lines.filter((l) => !l.problem); if (!good.length) return null; // nothing left to buy
  const token = newToken(); await db('email_queue').where({ id: row.id }).update({ token: digest(token) });
  const src = (b) => `${b.images.medium.startsWith('http') ? '' : origin}${b.images.medium}`;
  return {
    values: { why: REMINDER_WHY, cart_link: `${origin}/cart/back/${await newLink(order.id, 'cart', 24 * 14)}`, unsubscribe_link: `${origin}/u/${token}`, order_items: good.map((l) => `${l.book.title}, ${l.format.label}${l.qty > 1 ? `, ${l.qty} copies` : ''}`).join('\n'), cart: good.slice(0, 3).map((l) => ({ title: l.book.title, url: origin + l.book.url, image: src(l.book), price: `${l.format.label}, ${money(l.total_kobo)}` })) },
    options: letterOptions(origin, token),
  };
}

/** Puts the books of an unpaid order back beside whatever is in the cart now.
 *  Null when the order has since been paid or cancelled. */
export async function bringBack(order_id, current) {
  const order = await db('orders').where({ id: order_id }).first(); if (order?.status !== 'pending') return null;
  const old = await cartOf(order); if (!current.i.length) return old;
  const has = (x) => current.i.some(([id, type]) => id === x[0] && type === x[1]), i = [...current.i, ...old.i.filter((x) => !has(x))].slice(0, MAX_LINES);
  return { ...current, i, c: current.c || old.c, g: current.g || old.g, ...(old.d || current.d ? { d: { ...old.d, ...current.d } } : {}) };
}

/** For the Emails screen: what the reminders brought in. */
export async function reminderReport() {
  const base = { on: remindersOn(), hours: Number(settingOf(store.groups, 'reminder_hours')), sent: 0, clicked: 0, left: 0, orders: 0, revenue_kobo: 0 }; if (!db) return base;
  const r = await db('email_queue').where({ kind: 'reminder', status: 'sent' }).select(db.raw('COUNT(*) AS sent, SUM(clicked_at IS NOT NULL) AS clicked, SUM(unsubscribed_at IS NOT NULL) AS `left`')).first();
  const e = await db('orders as o').whereNotNull('o.paid_at').where('o.kind', 'order').whereExists(db('email_queue as q').where('q.kind', 'reminder').whereRaw('q.to_address = o.email').whereRaw('q.clicked_at <= o.paid_at AND q.clicked_at >= o.paid_at - INTERVAL 14 DAY')).select(db.raw('COUNT(*) AS orders, SUM(CAST(o.total_kobo AS SIGNED) - CAST(o.refunded_kobo AS SIGNED)) AS revenue_kobo')).first();
  return { ...base, ...Object.fromEntries(Object.entries({ ...r, ...e }).map(([k, v]) => [k, Number(v || 0)])) };
}
