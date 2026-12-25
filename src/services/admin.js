// Read side of the admin area.
import * as demo from '../data/demo/admin.js';
import { db, iso, json, sqlDate } from '../db/connection.js';
import { audit, auditActions, readAudit } from './audit.js';
import { demoOrders } from '../data/demo/commerce.js';
import { store } from '../lib/store.js';
import { count, naira } from '../lib/fields.js';
import { fromRow } from '../db/rows.js';
import { listScripts } from './scripts.js';
import { config } from '../lib/config.js';
import { hydrate } from './catalogue.js';
import { reminderReport } from './reminders.js';
import { lastRun } from './cron.js';
import { canSend } from './mail.js';
import { getStep, listSequences, listTexts, listTriggers } from './sequences.js';
import { listMedia } from './media.js';
import { findOrder, listCodes, present, presentMany } from './orders.js';

// With a database, example people, sales and activity must never look real.
const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
const orderRows = db ? [] : demoOrders;
/** Money taken, less money sent back. */
const TAKEN = 'CAST(total_kobo AS SIGNED) - CAST(refunded_kobo AS SIGNED)';
const newest = (key) => (a, b) => String(b[key]).localeCompare(String(a[key]));
export const ORDERS_PER_PAGE = 50;
export async function listAdminOrders(filters = {}) {
  if (!db) return listDemoOrders(filters);
  const { q = '', status = '', before = null } = filters, rows = db('orders').whereNot({ kind: 'code' }).orderBy('id', 'desc').limit(ORDERS_PER_PAGE); if (before) rows.where('id', '<', before);
  if (status === 'problem') rows.whereNotNull('problem'); else if (status) rows.where({ status }); else if (!q) rows.whereNot({ status: 'pending' });
  if (q) rows.where((w) => w.where('number', 'like', like(q)).orWhere('email', 'like', like(q)).orWhere('name', 'like', like(q)));
  return presentMany(await rows);
}
const listDemoOrders = async ({ q = '', status = '' } = {}) => (await Promise.all(orderRows.map((o) => findOrder(o.number, o.email))))
  .filter((o) => (!status || o.status === status) && (!q || `${o.number} ${o.email}`.toLowerCase().includes(q.toLowerCase())))
  .map((o) => ({ ...o, total_kobo: o.items.reduce((n, i) => n + i.format.current_price_kobo * i.qty, 0) })).sort(newest('placed_at'));
export async function getAdminOrder(number) {
  if (!db) return (await listDemoOrders()).find((o) => o.number === number) || null;
  const row = await db('orders').where({ number }).first(); if (!row) return null;
  const order = await present(row), people = await db('order_events as e').leftJoin('users as u', 'u.id', 'e.user_id').where('e.order_id', row.id).orderBy('e.id', 'desc').select('e.*', 'u.name as by');
  return {
    ...order, history: people.map((e) => ({ ...e, at: iso(e.created_at) })), payments: (await db('payments').where({ order_id: row.id }).orderBy('id')).map((p) => ({ ...p, amount_minor: Number(p.amount_minor), at: iso(p.paid_at || p.created_at) })),
    refunds: (await db('refunds').where({ order_id: row.id }).orderBy('id')).map((r) => ({ ...r, amount_kobo: Number(r.amount_kobo), at: iso(r.created_at) })), codes: await listCodes(order), emails: (await db('email_queue').where({ order_id: row.id }).orderBy('id')).map((e) => ({ ...e, at: iso(e.sent_at || e.send_at) })), quote: await db('quotes').where({ order_id: row.id }).first(),
  };
}
export async function getQuote(id) { const q = db && await db('quotes as q').leftJoin('orders as o', 'o.id', 'q.order_id').where('q.id', id).first('q.*', 'o.number as order_number'); return q ? { ...q, items: json(q.items), total_kobo: Number(q.total_kobo), created_at: iso(q.created_at) } : null; }
const QUOTE = { new: 'New', sent: 'Price sent', paid: 'Paid', declined: 'Declined' };
const listQuotes = async () => (db ? (await db('quotes').orderBy('id', 'desc').limit(100)).map((q) => ({ ...q, total_kobo: Number(q.total_kobo), status: QUOTE[q.status], created_at: iso(q.created_at) })) : demo.quotes);
const EMAIL = { reminder: 'Cart reminder', order: 'Order confirmation and downloads', links: 'New download link', status: 'Delivery news', refund: 'Refund', gift: 'Gift', code: 'Group code', quote: 'Price and payment link', subscribe: 'Newsletter confirmation', contact: 'Message from the contact form', audit: 'Altitude Audit result', resource: 'Free resource' };
const listQueue = async () => (db ? (await db('email_queue as e').leftJoin('email_steps as s', 's.id', 'e.step_id').whereIn('e.status', ['waiting', 'sending', 'failed']).orderByRaw("e.status = 'failed' DESC, e.send_at").limit(100).select('e.*', 's.name as step_name')).map((e) => ({ ...e, to: e.to_address, step: e.step_name || EMAIL[e.kind] || e.kind, send_at: iso(e.send_at) })) : demo.emailQueue);
/** The same shapes the example figures have, from real orders. */
async function sales() {
  if (!db) return { days: demo.dailySales, formats: demo.formatSales, top: [[13, 64], [2, 41], [7, 33], [5, 29]], to_send: orderRows.filter((o) => ['paid', 'packed'].includes(o.status)).length, problems: [] };
  const first = new Date(Date.parse(today()) - 13 * 86400_000).toISOString().slice(0, 10), paid = () => db('orders').whereNotNull('paid_at').whereNot({ kind: 'code' });
  const rows = await paid().where('paid_at', '>=', sqlDate(`${first}T00:00:00+01:00`)).select(db.raw("DATE_FORMAT(paid_at + INTERVAL 1 HOUR, '%Y-%m-%d') as day"), db.raw(`SUM(${TAKEN}) as total`), db.raw('COUNT(*) as orders')).groupBy('day');
  const sold = () => db('order_items as i').join('orders as o', 'o.id', 'i.order_id').whereNotNull('o.paid_at').whereNot('o.kind', 'code').whereNot('o.status', 'cancelled').where('o.paid_at', '>=', sqlDate(Date.now() - 30 * 86400_000));
  const types = await sold().select('i.type').sum('i.qty as n').groupBy('i.type'), top = await sold().select('i.book_id').sum('i.qty as n').groupBy('i.book_id').orderBy('n', 'desc').limit(4);
  return {
    days: Array.from({ length: 14 }, (_, i) => { const date = new Date(Date.parse(first) + i * 86400_000).toISOString().slice(0, 10), r = rows.find((x) => x.day === date); return { date, total_kobo: Number(r?.total || 0), orders: Number(r?.orders || 0) }; }),
    formats: ['physical', 'ebook', 'audiobook', 'complete'].map((type) => ({ type, copies: Number(types.find((t) => t.type === type)?.n || 0) })), top: top.map((t) => [t.book_id, Number(t.n)]),
    to_send: Number((await db('orders').whereIn('status', ['paid', 'packed']).count('* as n').first()).n), problems: await db('orders').whereNotNull('problem').orderBy('id', 'desc').limit(10).select('number', 'problem'),
  };
}
// Staff see every book: drafts, planned ones, and formats that are switched off.
const everyBook = () => store.books.map((b) => hydrate(b, { hidden: true })).sort((a, b) => a.title.localeCompare(b.title));
export const listAdminBooks = async (q = '') => everyBook().filter((b) => !q || `${b.title} ${b.authors.map((a) => a?.name).join(' ')}`.toLowerCase().includes(q.toLowerCase()));
export const listFiles = async (book_id) => store.bookFiles.filter((f) => f.book_id === book_id);
export const listPictures = async () => (await listMedia()).filter((m) => m.kind === 'image').map((m) => [m.base, m.name]);
export const getGroups = async () => store.groups;
export const getAdminBook = async (id) => { const book = everyBook().find((b) => b.id === id); return book ? { ...book, files: await listFiles(id) } : null; };
export const getTaxonomy = async () => ({ authors: store.authors, categories: store.categories, series: store.series, collections: store.collections });
export const lowStock = async (limit = 10) => store.bookFormats.filter((f) => f.type === 'physical' && f.is_active && f.stock <= limit).map((r) => ({ stock: r.stock, book: everyBook().find((b) => b.id === r.book_id) })).filter((r) => r.book.status !== 'archived');

export async function getDashboard() {
  const data = await sales(), { days } = data, sum = (list, k) => list.reduce((n, d) => n + d[k], 0), week = days.slice(-7), before = days.slice(0, 7);
  return {
    days, formats: data.formats, problems: data.problems, low: await lowStock(), failed: (await listQueue()).filter((e) => e.status === 'failed'), activity: await listAudit({ limit: 5 }), top: data.top.map(([id, copies]) => ({ book: everyBook().find((b) => b.id === id), copies })),
    revenue_kobo: sum(week, 'total_kobo'), revenue_change: sum(before, 'total_kobo') ? Math.round((sum(week, 'total_kobo') / sum(before, 'total_kobo') - 1) * 100) : null, orders: sum(week, 'orders'), to_send: data.to_send,
  };
}
const person = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, joined_at: iso(u.created_at), last_seen_at: iso(u.last_seen_at), is_verified: Boolean(u.verified_at), has_two_factor: Boolean(u.totp_secret), orders: 0, spent_kobo: 0 });
const like = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
export const PER_PAGE = 50;
export async function listCustomers(q = '', before = null) {
  if (!db) return demo.customers.filter((c) => !q || `${c.name} ${c.email}`.toLowerCase().includes(q.toLowerCase()));
  const rows = db('users').where({ role: 'customer' }).orderBy('id', 'desc').limit(PER_PAGE); if (before) rows.where('id', '<', before);
  if (q) rows.where((w) => w.where('email', 'like', like(q)).orWhere('name', 'like', like(q)));
  const people = (await rows).map(person), spent = people.length ? await db('orders').whereIn('user_id', people.map((p) => p.id)).whereNotNull('paid_at').whereNot({ kind: 'code' }).select('user_id', db.raw(`SUM(${TAKEN}) as spent`), db.raw('COUNT(*) as n')).groupBy('user_id') : [];
  return people.map((p) => { const s = spent.find((x) => x.user_id === p.id); return { ...p, orders: Number(s?.n || 0), spent_kobo: Number(s?.spent || 0) }; });
}
/** Things worth a look. They never block anyone. */
export function findFlags(timeline) {
  const flags = [], hour = 3600_000, failed = timeline.filter((l) => l.action === 'Sign-in failed').map((l) => Date.parse(l.created_at)).sort((a, b) => a - b);
  const most = Math.max(0, ...failed.map((t, i) => failed.slice(i).filter((x) => x - t <= hour).length)); if (most >= 3) flags.push(`${most} failed sign-ins within an hour`);
  const day = Date.now() - 86400_000, places = new Set(timeline.filter((l) => l.action === 'Downloaded' && Date.parse(l.created_at) > day).map((l) => l.ip)); if (places.size >= 4) flags.push(`Downloads from ${places.size} different places in one day`);
  return flags;
}
export async function getCustomer(id) {
  const row = db ? await db('users').where({ id }).first() : [...demo.customers, ...demo.staff].find((c) => c.id === id); if (!row) return null;
  const who = db ? person(row) : row, timeline = db ? await readAudit({ user_id: id, limit: 200 }) : demo.auditLogs.filter((l) => l.actor === who.email);
  return { ...who, timeline, order_list: db ? await presentMany(await db('orders').where((w) => { w.where({ user_id: id }); if (who.is_verified) w.orWhere({ email: who.email }); }).whereNot({ status: 'pending' }).orderBy('id', 'desc').limit(100)) : (await listDemoOrders()).filter((o) => o.email === who.email), flags: findFlags(timeline) };
}
export const listStaff = async () => (db ? (await db('users').whereNot({ role: 'customer' }).orderBy('id')).map(person) : demo.staff);
export async function listAudit(filters = {}) {
  if (db) return readAudit(filters);
  const { user = '', role = '', action = '', from = '', to = '', limit = Infinity } = filters;
  return demo.auditLogs.filter((l) => (!user || l.actor.includes(user.toLowerCase())) && (!role || l.role === role) && (!action || l.action === action) && (!from || l.created_at >= from) && (!to || l.created_at.slice(0, 10) <= to)).slice(0, limit);
}
export const listAuditActions = async () => (db ? auditActions() : [...new Set(demo.auditLogs.map((l) => l.action))].sort());
export const listAdminEntries = async () => { const books = everyBook(); return [...(db ? await rawEntries() : store.journalEntries)].sort(newest('published_at')).map((e) => ({ ...e, book: books.find((b) => b.id === e.book_id), author: store.authors.find((a) => a.id === e.author_id) })); };
// The public copy marks entries of hidden books as hidden, so ask the table.
const rawEntries = async () => (await db('journal_entries')).map((r) => fromRow('journal_entries', r));
export async function listPages() {
  const drafts = db ? await db('page_versions').whereIn('kind', ['draft', 'scheduled']).select('page_id', 'kind') : [];
  return store.pages.map((p) => ({ ...p, pending: drafts.find((d) => d.page_id === p.id)?.kind || null }));
}
/** What the builder opens: unfinished work if there is any, else the live page. */
export async function getAdminPage(id) {
  const page = store.pages.find((p) => p.id === id); if (!page || !db) return page ? { ...page, versions: [] } : null;
  const rows = (await db('page_versions as v').leftJoin('users as u', 'u.id', 'v.user_id').where('v.page_id', id).orderBy('v.id', 'desc').select('v.*', 'u.name as by')).map((v) => ({ ...v, created_at: iso(v.created_at), content: json(v.content) }));
  const draft = rows.find((v) => v.kind !== 'published'); return { ...page, ...(draft ? draft.content : {}), pending: draft?.kind || null, versions: rows.filter((v) => v.kind === 'published') };
}
export const listAdminReviews = async () => { const books = everyBook(); return [...store.reviews].sort((a, b) => Number(a.status === 'approved') - Number(b.status === 'approved') || b.id - a.id).map((r) => ({ ...r, book: books.find((b) => b.id === r.book_id) })); };
export const getEmails = async () => ({ ...(db ? await listSequences() : { sequences: demo.sequences, letters: [] }), queue: await listQueue(), texts: await listTexts(), reminders: await reminderReport(), triggers: await listTriggers(), cron: await lastRun(), hasCron: Boolean(config.cronSecret), canSend: canSend() });
export const getEmailStep = async (id) => (db ? getStep(id) : demo.sequences.flatMap((s) => s.steps.map((step) => ({ ...step, sequence: s }))).find((s) => s.id === id) || null);
/** Puts failed emails back in line. */
export async function retryEmail(req, id) { const row = await db('email_queue').where({ id, status: 'failed' }).first(); if (row) { await db('email_queue').where({ id }).update({ status: 'waiting', attempts: 0, send_at: sqlDate() }); await audit(req, 'Tried an email again', row.to_address); } return {}; }
export const getMarketing = async () => ({ coupons: store.coupons, quotes: await listQuotes(), tiers: store.bulkTiers });
export const getScripts = async () => (db ? listScripts() : demo.scripts);
export const getDelivery = async () => ({ zones: store.deliveryZones.map((z) => ({ ...z, rates: store.deliveryRates.filter((r) => r.zone_id === z.id) })), settings: store.deliverySettings });
/** Delivery prices from the settings form, checked. */
export async function readDelivery(body) {
  const errors = {}, get = (name, schema) => { const p = schema.safeParse(body[name]); if (!p.success) { errors[name] = p.error.issues[0].message; return 0; } return p.data; };
  const free_from_kobo = get('free_from', naira), rates = store.deliveryRates.map((r) => ({ id: r.id, base_kobo: get(`${r.id}-base`, naira), per_kg_kobo: get(`${r.id}-kg`, naira), min_days: get(`${r.id}-min`, count(90)), max_days: get(`${r.id}-max`, count(90)) }));
  for (const r of rates) if (r.max_days < r.min_days) errors[`${r.id}-max`] = 'The slowest time cannot be shorter than the fastest.';
  return Object.keys(errors).length ? { errors } : { free_from_kobo, rates };
}
