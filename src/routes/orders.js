import path from 'node:path';
import express, { Router } from 'express';
import { z } from 'zod';
import { readCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import { listTiers, MAX_LINES, MAX_QTY, priceCart, setItem } from '../services/cart.js';
import { FORMAT_LABELS, listTitles } from '../services/catalogue.js';
import { db } from '../db/connection.js';
import { emailLinks, redeemCode, saveQuote, sendCodes } from '../services/commerce.js';
import { csvRows } from '../services/editor.js';
import { allow } from '../services/limits.js';
import { canSend } from '../services/mail.js';
import { findCode, findOrder, getCodeBatch, listCodes, newOrderNumber, openLink, openOrder, owns } from '../services/orders.js';
import { getOrder, ownsBook } from '../services/account.js';
import { listPaymentMethods } from '../services/payments.js';
import { readCart, saveCart } from './cart.js';

export const orders = Router();
const FILES = path.resolve(import.meta.dirname, '../data/demo/files');

orders.get('/order/complete', async (req, res) => {
  const saved = readCookie(req, 'order'), order = db ? (await openLink(saved?.t))?.order : await openOrder(saved);
  if (!order || order.status === 'pending') return res.status(404).page('pages/message', { title: 'No recent order here', message: 'We could not find a recent order in this browser. You can look one up with your order number and email address.', action: ['Track an order', '/track'], noindex: true });
  const charge = db ? await db('payments').where({ order_id: order.id, status: 'paid' }).first('provider', 'currency', 'amount_minor') : saved.charge || null, used = charge?.provider || order.provider;
  return res.page('pages/order-complete', { title: `Order ${order.number}`, noindex: true, order, hasCodes: db ? (await listCodes(order)).length > 0 : false, canSend: canSend(), charge, method: (await listPaymentMethods()).find((m) => m.id === used) });
});

// The preview's placeholder files.
orders.get('/download/:slug/:file', async (req, res, next) => {
  if (db) return next(); // real files are in files.js
  const kind = { pdf: ['ebook', 'demo-ebook.pdf'], epub: ['ebook', 'demo-ebook.epub'], mp3: ['audio', '../../../../public/audio/demo-sample.mp3'] }[req.params.file];
  const order = await openOrder(readCookie(req, 'order')), book = (await listTitles()).find((b) => b.slug === req.params.slug);
  if (!kind || !book) return next();
  if (!owns(order, book.id, kind[0]) && !(await ownsBook(res.locals.viewer, book.id, kind[0]))) return res.status(403).page('pages/message', { title: 'That download is not open', message: 'The link has expired, or belongs to a different order. If you bought this book, find your order to get a fresh link.', action: ['Track an order', '/track'], noindex: true });
  res.set('Cache-Control', 'private, no-store');
  return res.download(path.join(FILES, kind[1]), `${book.slug}.${req.params.file}`, { cacheControl: false }, (err) => { if (err && err.code !== 'ECONNABORTED' && !res.headersSent) next(err); });
});

const trackPage = (res, data = {}) => res.page('pages/track', { sentLinks: false, canSend: canSend(), title: 'Track an order', description: 'See where your order is with its number and your email address.', values: {}, errors: {}, order: null, missing: false, ...data });
orders.get('/track', (req, res) => trackPage(res));
// POST, so an email address never ends up in a URL or a server log.
orders.post('/track', form, async (req, res) => {
  const values = { number: String(req.body.number || '').slice(0, 20), email: String(req.body.email || '').slice(0, 254) };
  const parsed = z.object({ number: z.string().trim().min(1, 'Enter the order number. It starts with AW.'), email: z.string().trim().pipe(z.email('Enter the email address you ordered with.')) }).safeParse(values);
  if (!parsed.success) { res.status(422); return trackPage(res, { values, errors: fieldErrors(parsed.error) }); }
  if (!(await allow(`track:${req.ip}`, 30, 60))) { res.status(429); return trackPage(res, { values, errors: { number: 'Too many tries. Wait a while and try again.' } }); }
  const order = await findOrder(parsed.data.number, parsed.data.email), links = db && req.body.action === 'links' && order?.has_digital && !order.is_closed;
  // The new link goes to the address on the order, never to this screen.
  if (links && await allow(`links:${order.id}`, 5, 60)) { await emailLinks(order, res.locals.origin, req); return trackPage(res, { values, order, sentLinks: true }); }
  if (!order) res.status(404);
  return trackPage(res, { values, order, missing: !order });
});

const redeemPage = (res, data = {}) => res.page('pages/redeem', { title: 'Redeem a code', description: 'Turn a gift or group code into your book.', code: '', error: '', ...data });
orders.get('/redeem', (req, res) => redeemPage(res, { code: typeof req.query.code === 'string' ? req.query.code.slice(0, 30) : '' }));
orders.post('/redeem', form, async (req, res) => {
  const code = String(req.body.code || '').slice(0, 30);
  if (db) {
    if (!(await allow(`redeem:${req.ip}`, 20, 60))) return redeemPage(res.status(429), { code, error: 'Too many tries. Wait a while and try again.' });
    const r = await redeemCode(code, res.locals.viewer); if (r.problem) return redeemPage(res.status(422), { code, error: r.problem });
    writeCookie(res, 'order', { t: r.token }, 86400 * 3); return res.redirect(303, '/order/complete');
  }
  const found = await findCode(code);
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
    if (!Object.keys(errors).length && db) { if (await allow(`quote:${req.ip}`, 5, 60)) await saveQuote({ ...parsed.data, notes: values.notes }, totals); else errors.rows = 'You have asked for several quotes already. Wait an hour and try again.'; }
    sent = !Object.keys(errors).length;
  }
  if (Object.keys(errors).length) res.status(422);
  return res.page('pages/bulk', { title: 'Bulk and institutional orders', description: 'Order print, ebook and audiobook copies for a school, church, company or book club, with a discount from 10 copies.', titles, rows, totals, tiers: await listTiers(), needs_quote, values, errors, sent, labels: FORMAT_LABELS, canAdd: rows.length < MAX_LINES });
}
orders.get('/bulk-orders', bulk);
orders.post('/bulk-orders', form, bulk);
const codesPage = (res, data) => res.page('pages/codes', { title: 'Your group codes', noindex: true, order: null, problem: '', sent: 0, people: '', ...data });
orders.get('/bulk-orders/codes', async (req, res) => codesPage(res, { batches: [await getCodeBatch()] }));
// Codes for a real order: its owner, or the browser that holds its link.
const codesFor = async (req, res) => {
  if (!db) return null;
  const order = (res.locals.viewer && await getOrder(res.locals.viewer, req.params.number)) || (await openLink(readCookie(req, 'order')?.t))?.order; if (!order || order.number !== req.params.number || order.is_closed) return null;
  const batches = await listCodes(order); return batches.length && !order.is_redeemed ? { order, batches } : null;
};
orders.get('/orders/:number/codes', async (req, res, next) => { const data = await codesFor(req, res); return data ? codesPage(res, data) : next(); });
orders.post('/orders/:number/codes', express.urlencoded({ extended: false, limit: '200kb' }), form, async (req, res, next) => {
  const data = await codesFor(req, res); if (!data) return next();
  const text = String(req.body.people || '').slice(0, 100000), batch = data.batches[Number(req.body.batch)] || data.batches[0], fail = (problem) => codesPage(res.status(422), { ...data, problem, people: text });
  const rows = csvRows(text).map((r) => r.map((c) => c.trim())).filter((r, i) => i || r.some((c) => c.includes('@'))), people = [];
  for (const [i, r] of rows.entries()) { const at = r.findIndex((c) => c.includes('@')), email = z.email().max(254).safeParse((r[at] || '').toLowerCase()); if (!email.success) return fail(`Line ${i + 1} has no email address we can use: ${r.join(', ').slice(0, 80)}`); people.push({ email: email.data, name: (r.find((c, n) => n !== at && c) || '').slice(0, 80) }); }
  if (!people.length) return fail('Add at least one email address.'); if (!(await allow(`codes:${data.order.id}`, 20, 60))) return fail('That is a lot of lists in one hour. Wait a while and try again.');
  const r = await sendCodes(data.order, batch.book_id, batch.type, people, res.locals.origin, req); if (r.problem) return fail(r.problem);
  return codesPage(res, { order: data.order, batches: await listCodes(data.order), sent: r.sent });
});
