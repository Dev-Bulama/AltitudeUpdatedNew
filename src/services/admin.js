// Read side of the admin area. Phase 2 and 3 replace the arrays with queries.
import * as data from '../data/demo/admin.js';
import { coupons, deliveryRates, deliverySettings, deliveryZones, demoOrders, bulkTiers } from '../data/demo/commerce.js';
import { authors, bookFormats, categories, collections, reviews, series } from '../data/demo/catalogue.js';
import { journalEntries, pages } from '../data/demo/content.js';
import { sitePages } from '../data/demo/pages.js';
import { getBooksByIds, listTitles } from './catalogue.js';
import { findOrder } from './orders.js';

const newest = (key) => (a, b) => String(b[key]).localeCompare(String(a[key]));
export const listAdminOrders = async ({ q = '', status = '' } = {}) => (await Promise.all(demoOrders.map((o) => findOrder(o.number, o.email))))
  .filter((o) => (!status || o.status === status) && (!q || `${o.number} ${o.email}`.toLowerCase().includes(q.toLowerCase())))
  .map((o) => ({ ...o, total_kobo: o.items.reduce((n, i) => n + i.format.current_price_kobo * i.qty, 0) })).sort(newest('placed_at'));
export const getAdminOrder = async (number) => (await listAdminOrders()).find((o) => o.number === number) || null;
export const listAdminBooks = async (q = '') => (await listTitles()).filter((b) => !q || `${b.title} ${b.authors[0].name}`.toLowerCase().includes(q.toLowerCase()));
export const getAdminBook = async (id) => (await getBooksByIds([id]))[0] || null;
export const getTaxonomy = async () => ({ authors, categories, series, collections });
export const lowStock = async (limit = 10) => { const rows = bookFormats.filter((f) => f.type === 'physical' && f.stock <= limit), books = await getBooksByIds(rows.map((r) => r.book_id)); return rows.map((r) => ({ stock: r.stock, book: books.find((b) => b.id === r.book_id) })); };

export async function getDashboard() {
  const days = data.dailySales, sum = (list, k) => list.reduce((n, d) => n + d[k], 0), week = days.slice(-7), before = days.slice(0, 7);
  return {
    days, formats: data.formatSales, low: await lowStock(), failed: data.emailQueue.filter((e) => e.status === 'failed'), activity: data.auditLogs.slice(0, 5), top: (await getBooksByIds([13, 2, 7, 5])).map((book, i) => ({ book, copies: [64, 41, 33, 29][i] })),
    revenue_kobo: sum(week, 'total_kobo'), revenue_change: Math.round((sum(week, 'total_kobo') / sum(before, 'total_kobo') - 1) * 100), orders: sum(week, 'orders'), to_send: demoOrders.filter((o) => ['paid', 'packed'].includes(o.status)).length,
  };
}
export const listCustomers = async (q = '') => data.customers.filter((c) => !q || `${c.name} ${c.email}`.toLowerCase().includes(q.toLowerCase()));
export const getCustomer = async (id) => {
  const person = [...data.customers, ...data.staff].find((c) => c.id === id); if (!person) return null;
  const timeline = data.auditLogs.filter((l) => l.actor === person.email), failed = timeline.filter((l) => l.action === 'Sign-in failed').length;
  return { ...person, timeline, order_list: (await listAdminOrders()).filter((o) => o.email === person.email), flags: failed >= 3 ? [`${failed} failed sign-ins within an hour`] : [] };
};
export const listStaff = async () => data.staff;
export async function listAudit({ user = '', role = '', action = '', from = '', to = '' } = {}) {
  return data.auditLogs.filter((l) => (!user || l.actor.includes(user.toLowerCase())) && (!role || l.role === role) && (!action || l.action === action) && (!from || l.created_at >= from) && (!to || l.created_at.slice(0, 10) <= to));
}
export const listAuditActions = async () => [...new Set(data.auditLogs.map((l) => l.action))].sort();
export const listAdminEntries = async () => { const books = await listTitles(); return [...journalEntries].sort(newest('published_at')).map((e) => ({ ...e, book: books.find((b) => b.id === e.book_id), author: authors.find((a) => a.id === e.author_id) })); };
export const listPages = async () => [...pages, ...sitePages];
export const getAdminPage = async (id) => (await listPages()).find((p) => p.id === id) || null;
export const listAdminReviews = async () => { const books = await listTitles(); return reviews.map((r) => ({ ...r, book: books.find((b) => b.id === r.book_id) })); };
export const getEmails = async () => ({ sequences: data.sequences, queue: data.emailQueue });
export const getEmailStep = async (id) => data.sequences.flatMap((s) => s.steps.map((step) => ({ ...step, sequence: s }))).find((s) => s.id === id) || null;
export const getMarketing = async () => ({ coupons, quotes: data.quotes, tiers: bulkTiers });
export const getScripts = async () => data.scripts;
export const getDelivery = async () => ({ zones: deliveryZones.map((z) => ({ ...z, rates: deliveryRates.filter((r) => r.zone_id === z.id) })), settings: deliverySettings });
export const listMedia = async () => ['journal-1', 'journal-2', 'journal-3', 'journal-4', 'journal-5', 'journal-6'].map((name, i) => ({ id: i + 1, name: `${name}.webp`, base: `/img/scenes/${name}`, src: `/img/scenes/${name}-480.webp`, alt: '', size: '1200 x 857', used: journalEntries.filter((e) => e.cover === name).map((e) => e.title) }));
