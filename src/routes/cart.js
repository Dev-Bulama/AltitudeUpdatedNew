import { Router } from 'express';
import { z } from 'zod';
import { inline } from '../lib/format.js';
import { clearCookie, readCookie, writeCookie } from '../lib/cookies.js';
import { form } from '../lib/forms.js';
import { emptyCart, MAX_QTY, parseCart, priceCart, setItem } from '../services/cart.js';
import { openLink } from '../services/orders.js';
import { bringBack } from '../services/reminders.js';
import { printOwner } from '../services/account.js';
import { FORMAT_LABELS, getBooksByIds, listBooks, listTitles } from '../services/catalogue.js';

export const cart = Router();
const MONTH = 60 * 60 * 24 * 30;
export const readCart = (req) => parseCart(readCookie(req, 'cart'));
export const saveCart = (res, value) => (value.i.length ? writeCookie(res, 'cart', value, MONTH) : clearCookie(res, 'cart'));
const text = (max) => z.string().trim().catch('').transform((s) => s.slice(0, max));
const quantity = z.coerce.number().int().min(0).max(MAX_QTY);

cart.get('/cart', async (req, res) => {
  const current = readCart(req), totals = await priceCart(current, { owned: await printOwner(res.locals.viewer) });
  await res.page('pages/cart', { title: 'Your cart', noindex: true, cart: current, totals, suggestions: totals.lines.length ? [] : (await listBooks()).items.slice(0, 6) });
});

// The button in a cart reminder. It brings back the books, never the address:
// the email may have been typed wrong.
cart.get('/cart/back/:token', async (req, res) => {
  const found = await openLink(req.params.token, ['cart']); if (!found) return res.redirect(303, '/cart');
  const next = await bringBack(found.link.order_id, readCart(req)); if (!next) return res.redirect(303, '/track');
  saveCart(res, next); return res.redirect(303, '/cart');
});

cart.post('/cart/add', form, async (req, res) => {
  const type = z.enum(Object.keys(FORMAT_LABELS)).safeParse(req.body.format).data, qty = quantity.catch(1).parse(req.body.qty ?? 1) || 1;
  const book = (await listTitles()).find((b) => b.slug === req.body.book), format = book?.formats.find((f) => f.type === type);
  const fail = (status, message) => (req.get('x-fragment') ? res.status(status).fragment('partials/cart-added', { problem: message, book: null }) : res.status(status).page('pages/message', { title: 'That did not go in', message, noindex: true }));
  if (!format) return fail(404, 'We could not find that book. Go back and try again.');
  if (!format.is_available) return fail(409, `The ${inline(format.label)} of ${book.title} ${format.why_not === 'Coming soon' ? 'is not on sale yet' : 'has just sold out'}. Other formats may be available.`);
  const next = setItem(readCart(req), book.id, type, (n) => n + qty);
  if (!next) return fail(409, 'Your cart is full. Check out, or remove something first.');
  saveCart(res, next);
  if (!req.get('x-fragment')) return res.redirect(303, '/cart');
  const totals = await priceCart(next, { owned: await printOwner(res.locals.viewer) });
  return res.fragment('partials/cart-added', { problem: '', book, format, totals, cartCount: totals.count });
});

cart.post('/cart/update', form, (req, res) => {
  const m = /^(\d{1,6})-(\w+)$/.exec(req.body.key || ''), qty = quantity.safeParse(req.body.set ?? req.body.qty);
  if (m && qty.success && Object.hasOwn(FORMAT_LABELS, m[2])) saveCart(res, setItem(readCart(req), Number(m[1]), m[2], () => qty.data) || emptyCart());
  res.redirect(303, '/cart');
});
// Three separate formats become one Complete Edition.
cart.post('/cart/upgrade', form, async (req, res) => {
  const [book] = await getBooksByIds([Number(req.body.book)]); let next = readCart(req);
  const parts = ['physical', 'ebook', 'audiobook'];
  if (book?.formats.some((f) => f.type === 'complete' && f.is_available) && parts.every((t) => next.i.some(([id, type]) => id === book.id && type === t))) {
    for (const t of parts) next = setItem(next, book.id, t, (n) => n - 1);
    next = setItem(next, book.id, 'complete', (n) => n + 1);
    if (next) saveCart(res, next);
  }
  res.redirect(303, '/cart');
});
cart.post('/cart/coupon', form, (req, res) => { saveCart(res, { ...readCart(req), c: text(30).parse(req.body.code).toUpperCase() }); res.redirect(303, '/cart'); });
// Words the author signs with. Kept only for a line that is in the cart.
cart.post('/cart/dedication', form, (req, res) => {
  const now = readCart(req), key = String(req.body.key || ''), words = req.body.remove ? '' : text(80).parse(req.body.words).replace(/\s+/g, ' '), d = { ...now.d };
  if (now.i.some(([id, type]) => `${id}-${type}` === key)) { if (words) d[key] = words; else delete d[key]; saveCart(res, parseCart({ ...now, d })); }
  res.redirect(303, '/cart');
});
cart.post('/cart/gift', form, (req, res) => {
  const email = z.email().max(254).safeParse(text(254).parse(req.body.email).toLowerCase()).data || '', day = String(req.body.on || ''), today = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const on = z.iso.date().safeParse(day).success && day > today && day < `${Number(today.slice(0, 4)) + 1}${today.slice(4)}` ? day : '';
  saveCart(res, { ...readCart(req), g: req.body.is_gift ? { to: text(60).parse(req.body.to), msg: text(200).parse(req.body.msg), email, on } : null });
  res.redirect(303, '/cart');
});
