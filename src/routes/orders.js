import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { readCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import { listTiers, MAX_LINES, MAX_QTY, priceCart, setItem } from '../services/cart.js';
import { FORMAT_LABELS, listTitles } from '../services/catalogue.js';
import { findCode, findOrder, getCodeBatch, newOrderNumber, openOrder, owns } from '../services/orders.js';
import { ownsBook } from '../services/account.js';
import { listPaymentMethods } from '../services/payments.js';
import { readCart, saveCart } from './cart.js';

export const orders = Router();
const FILES = path.resolve(import.meta.dirname, '../data/demo/files');

orders.get('/order/complete', async (req, res) => {
  const saved = readCookie(req, 'order'), order = await openOrder(saved);
  if (!order) return res.status(404).page('pages/message', { title: 'No recent order here', message: 'We could not find a recent order in this browser. You can look one up with your order number and email address.', action: ['Track an order', '/track'], noindex: true });
  return res.page('pages/order-complete', { title: `Order ${order.number}`, noindex: true, order, charge: saved.charge || null, method: (await listPaymentMethods()).find((m) => m.id === order.provider) });
});

// Rights are checked on every request. Phase 4 swaps this for expiring tokens.
orders.get('/download/:slug/:file', async (req, res, next) => {
  const kind = { pdf: ['ebook', 'demo-ebook.pdf'], epub: ['ebook', 'demo-ebook.epub'], mp3: ['audio', '../../../../public/audio/demo-sample.mp3'] }[req.params.file];
  const order = await openOrder(readCookie(req, 'order')), book = (await listTitles()).find((b) => b.slug === req.params.slug);
  if (!kind || !book) return next();
  if (!owns(order, book.id, kind[0]) && !(await ownsBook(res.locals.viewer, book.id, kind[0]))) return res.status(403).page('pages/message', { title: 'That download is not open', message: 'The link has expired, or belongs to a different order. If you bought this book, find your order to get a fresh link.', action: ['Track an order', '/track'], noindex: true });
  res.set('Cache-Control', 'private, no-store');
  return res.download(path.join(FILES, kind[1]), `${book.slug}.${req.params.file}`, { cacheControl: false }, (err) => { if (err && err.code !== 'ECONNABORTED' && !res.headersSent) next(err); });
});

const trackPage = (res, data = {}) => res.page('pages/track', { title: 'Track an order', description: 'See where your order is with its number and your email address.', values: {}, errors: {}, order: null, missing: false, ...data });
orders.get('/track', (req, res) => trackPage(res));
// POST, so an email address never ends up in a URL or a server log.
orders.post('/track', form, async (req, res) => {
  const values = { number: String(req.body.number || '').slice(0, 20), email: String(req.body.email || '').slice(0, 254) };
  const parsed = z.object({ number: z.string().trim().min(1, 'Enter the order number. It starts with AW.'), email: z.string().trim().pipe(z.email('Enter the email address you ordered with.')) }).safeParse(values);
  if (!parsed.success) { res.status(422); return trackPage(res, { values, errors: fieldErrors(parsed.error) }); }
  const order = await findOrder(parsed.data.number, parsed.data.email);
  if (!order) res.status(404);
  return trackPage(res, { values, order, missing: !order });
});

const redeemPage = (res, data = {}) => res.page('pages/redeem', { title: 'Redeem a code', description: 'Turn a gift or group code into your book.', code: '', error: '', ...data });
orders.get('/redeem', (req, res) => redeemPage(res));
orders.post('/redeem', form, async (req, res) => {
  const code = String(req.body.code || '').slice(0, 30), found = await findCode(code);
  if (!found || found.used_at) { res.status(422); return redeemPage(res, { code, error: found ? 'That code has already been used. Each one opens a single copy.' : 'We do not recognise that code. Check for mixed-up letters and numbers.' }); }
  writeCookie(res, 'order', { n: newOrderNumber(), s: 'paid', r: 1, at: new Date().toISOString(), cart: { i: [[found.book_id, found.type, 1]] }, d: { name: '', email: '', country: 'NG', state: '' }, m: '', p: '', t: 0 }, 86400);
  return res.redirect(303, '/order/complete');
});

const list = (v) => (v === undefined ? [] : [v].flat()).map(String);
const Quote = z.object({
  organisation: z.string().trim().min(1, 'Enter the name of the school, church, company or club.').max(120), contact: z.string().trim().min(1, 'Enter your name.').max(80),
  email: z.string().trim().max(254).pipe(z.email('Enter an email address like name@example.com.')), phone: z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, 'Enter a phone number we can call.'),
});
async function bulk(req, res) {
  const titles = await listTitles(), b = req.body || {}, books = list(b.book), formats = list(b.format), qtys = list(b.qty);
  let rows = books.slice(0, MAX_LINES).map((slug, i) => ({ slug, format: Object.hasOwn(FORMAT_LABELS, formats[i] || '') ? formats[i] : 'physical', qty: Math.max(0, Math.min(MAX_QTY, Math.floor(Number(qtys[i])) || 0)) }));
  if (!rows.length) rows = [{ slug: titles.find((t) => t.is_featured)?.slug, format: 'physical', qty: 25 }, { slug: '', format: 'ebook', qty: 0 }];
  if (b.action === 'more' && rows.length < MAX_LINES) rows.push({ slug: '', format: 'physical', qty: 0 });
  const values = Object.fromEntries(['organisation', 'contact', 'email', 'phone', 'notes'].map((k) => [k, typeof b[k] === 'string' ? b[k].slice(0, 600) : '']));
  let wanted = { i: [], c: '', g: null };
  for (const r of rows) {
    const book = titles.find((t) => t.slug === r.slug);
    r.problem = book && r.qty && !book.formats.some((f) => f.type === r.format) ? `${book.title} is not made in this format.` : '';
    if (book && r.qty && !r.problem) wanted = setItem(wanted, book.id, r.format, (n) => n + r.qty) || wanted;
  }
  const totals = await priceCart(wanted), needs_quote = totals.has_problem || totals.count >= 100;
  let errors = {}, sent = false;
  if (b.action === 'cart' && totals.count && !needs_quote) {
    let next = readCart(req);
    for (const [id, type, qty] of wanted.i) next = next && setItem(next, id, type, (n) => n + qty);
    if (next) { saveCart(res, next); return res.redirect(303, '/cart'); }
    errors = { rows: 'Your cart is full. Check out, or remove something first.' };
  }
  if (b.action === 'quote') {
    const parsed = Quote.safeParse(values); errors = parsed.success ? {} : fieldErrors(parsed.error);
    if (!totals.count) errors.rows = 'Choose at least one title and quantity.';
    sent = !Object.keys(errors).length;
  }
  if (Object.keys(errors).length) res.status(422);
  return res.page('pages/bulk', { title: 'Bulk and institutional orders', description: 'Order print, ebook and audiobook copies for a school, church, company or book club, with a discount from 10 copies.', titles, rows, totals, tiers: await listTiers(), needs_quote, values, errors, sent, labels: FORMAT_LABELS, canAdd: rows.length < MAX_LINES });
}
orders.get('/bulk-orders', bulk);
orders.post('/bulk-orders', form, bulk);
orders.get('/bulk-orders/codes', async (req, res) => res.page('pages/codes', { title: 'Your group codes', noindex: true, batch: await getCodeBatch() }));
