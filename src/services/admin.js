// Read side of the admin area. Phase 2 and 3 replace the arrays with queries.
import * as demo from '../data/demo/admin.js';
import { db, iso } from '../db/connection.js';
import { auditActions, readAudit } from './audit.js';
import { demoOrders } from '../data/demo/commerce.js';
import { store } from '../lib/store.js';
import { getBooksByIds, listTitles } from './catalogue.js';
import { findOrder } from './orders.js';

// With a database, example people, sales and activity must never look real.
// Orders and email figures stay empty until Phases 4 and 5 fill them.
const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
const empty = () => ({ dailySales: Array.from({ length: 14 }, (_, i) => ({ date: new Date(Date.parse(today()) - (13 - i) * 86400_000).toISOString().slice(0, 10), total_kobo: 0, orders: 0 })), formatSales: demo.formatSales.map((f) => ({ ...f, copies: 0 })), quotes: [], emailQueue: [], scripts: [], sequences: demo.sequences.map((s) => ({ ...s, is_active: false, steps: s.steps.map((x) => ({ ...x, sent: 0, clicked: 0 })) })) });
const source = () => (db ? empty() : demo);
const orderRows = db ? [] : demoOrders;
const newest = (key) => (a, b) => String(b[key]).localeCompare(String(a[key]));
export const listAdminOrders = async ({ q = '', status = '' } = {}) => (await Promise.all(orderRows.map((o) => findOrder(o.number, o.email))))
  .filter((o) => (!status || o.status === status) && (!q || `${o.number} ${o.email}`.toLowerCase().includes(q.toLowerCase())))
  .map((o) => ({ ...o, total_kobo: o.items.reduce((n, i) => n + i.format.current_price_kobo * i.qty, 0) })).sort(newest('placed_at'));
export const getAdminOrder = async (number) => (await listAdminOrders()).find((o) => o.number === number) || null;
export const listAdminBooks = async (q = '') => (await listTitles()).filter((b) => !q || `${b.title} ${b.authors[0].name}`.toLowerCase().includes(q.toLowerCase()));
export const getAdminBook = async (id) => (await getBooksByIds([id]))[0] || null;
export const getTaxonomy = async () => ({ authors: store.authors, categories: store.categories, series: store.series, collections: store.collections });
export const lowStock = async (limit = 10) => { const rows = store.bookFormats.filter((f) => f.type === 'physical' && f.stock <= limit), books = await getBooksByIds(rows.map((r) => r.book_id)); return rows.map((r) => ({ stock: r.stock, book: books.find((b) => b.id === r.book_id) })); };

export async function getDashboard() {
  const data = source(), days = data.dailySales, sum = (list, k) => list.reduce((n, d) => n + d[k], 0), week = days.slice(-7), before = days.slice(0, 7);
  return {
    days, formats: data.formatSales, low: await lowStock(), failed: data.emailQueue.filter((e) => e.status === 'failed'), activity: await listAudit({ limit: 5 }), top: (await getBooksByIds(db ? [] : [13, 2, 7, 5])).map((book, i) => ({ book, copies: [64, 41, 33, 29][i] })),
    revenue_kobo: sum(week, 'total_kobo'), revenue_change: sum(before, 'total_kobo') ? Math.round((sum(week, 'total_kobo') / sum(before, 'total_kobo') - 1) * 100) : null, orders: sum(week, 'orders'), to_send: orderRows.filter((o) => ['paid', 'packed'].includes(o.status)).length,
  };
}
const person = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, joined_at: iso(u.created_at), last_seen_at: iso(u.last_seen_at), has_two_factor: Boolean(u.totp_secret), orders: 0, spent_kobo: 0 });
const like = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
export const PER_PAGE = 50;
export async function listCustomers(q = '', before = null) {
  if (!db) return demo.customers.filter((c) => !q || `${c.name} ${c.email}`.toLowerCase().includes(q.toLowerCase()));
  const rows = db('users').where({ role: 'customer' }).orderBy('id', 'desc').limit(PER_PAGE); if (before) rows.where('id', '<', before);
  if (q) rows.where((w) => w.where('email', 'like', like(q)).orWhere('name', 'like', like(q)));
  return (await rows).map(person);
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
  return { ...who, timeline, order_list: (await listAdminOrders()).filter((o) => o.email === who.email), flags: findFlags(timeline) };
}
export const listStaff = async () => (db ? (await db('users').whereNot({ role: 'customer' }).orderBy('id')).map(person) : demo.staff);
export async function listAudit(filters = {}) {
  if (db) return readAudit(filters);
  const { user = '', role = '', action = '', from = '', to = '', limit = Infinity } = filters;
  return demo.auditLogs.filter((l) => (!user || l.actor.includes(user.toLowerCase())) && (!role || l.role === role) && (!action || l.action === action) && (!from || l.created_at >= from) && (!to || l.created_at.slice(0, 10) <= to)).slice(0, limit);
}
export const listAuditActions = async () => (db ? auditActions() : [...new Set(demo.auditLogs.map((l) => l.action))].sort());
export const listAdminEntries = async () => { const books = await listTitles(); return [...store.journalEntries].sort(newest('published_at')).map((e) => ({ ...e, book: books.find((b) => b.id === e.book_id), author: store.authors.find((a) => a.id === e.author_id) })); };
export const listPages = async () => store.pages;
export const getAdminPage = async (id) => (await listPages()).find((p) => p.id === id) || null;
export const listAdminReviews = async () => { const books = await listTitles(); return store.reviews.map((r) => ({ ...r, book: books.find((b) => b.id === r.book_id) })); };
export const getEmails = async () => { const d = source(); return { sequences: d.sequences, queue: d.emailQueue }; };
export const getEmailStep = async (id) => source().sequences.flatMap((s) => s.steps.map((step) => ({ ...step, sequence: s }))).find((s) => s.id === id) || null;
export const getMarketing = async () => ({ coupons: store.coupons, quotes: source().quotes, tiers: store.bulkTiers });
export const getScripts = async () => source().scripts;
export const getDelivery = async () => ({ zones: store.deliveryZones.map((z) => ({ ...z, rates: store.deliveryRates.filter((r) => r.zone_id === z.id) })), settings: store.deliverySettings });
export const listMedia = async () => ['journal-1', 'journal-2', 'journal-3', 'journal-4', 'journal-5', 'journal-6'].map((name, i) => ({ id: i + 1, name: `${name}.webp`, base: `/img/scenes/${name}`, src: `/img/scenes/${name}-480.webp`, alt: '', size: '1200 x 857', used: store.journalEntries.filter((e) => e.cover === name).map((e) => e.title) }));
