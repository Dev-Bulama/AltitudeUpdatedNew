// Phase 1 has no database, so a reviewer's own order lives in their browser
// (an httpOnly cookie) and only the example orders can be looked up.
import crypto from 'node:crypto';
import { z } from 'zod';
import { codeBatches, demoOrders } from '../data/demo/commerce.js';
import { getBooksByIds } from './catalogue.js';
import { parseCart, priceCart } from './cart.js';

export const newOrderNumber = () => `AW-P${crypto.randomInt(10_000, 99_999)}`;

const STEPS = ['paid', 'packed', 'shipped', 'delivered'];
const LABELS = { paid: 'Paid', packed: 'Packed', shipped: 'On its way', delivered: 'Delivered', complete: 'Complete', processing: 'Getting it ready' };

const withItems = async (order) => {
  const books = await getBooksByIds([...new Set(order.items.map(([id]) => id))]);
  const items = order.items.map(([id, type, qty]) => { const book = books.find((b) => b.id === id); return { book, qty, format: book.formats.find((f) => f.type === type) }; });
  const posted = Boolean(order.delivery);
  return { ...order, items, status_label: LABELS[order.status], timeline: (posted ? STEPS : ['paid']).map((s) => ({ status: s, label: LABELS[s], ...order.events.find((e) => e.status === s), is_done: order.events.some((e) => e.status === s) })) };
};
/** Number and email must both match. The caller must not say which was wrong. */
export async function findOrder(number, email) {
  const order = demoOrders.find((o) => o.number === number.trim().toUpperCase() && o.email === email.trim().toLowerCase());
  return order ? withItems(order) : null;
}

const Saved = z.object({ n: z.string(), s: z.literal('paid'), at: z.iso.datetime(), cart: z.unknown(), d: z.record(z.string(), z.string()), m: z.string(), p: z.string(), r: z.number().optional() });

/** Rebuilds a paid preview order, and what it entitles its owner to. */
export async function openOrder(value) {
  const saved = Saved.safeParse(value).data;
  if (!saved) return null;
  const cart = parseCart(saved.cart);
  if (!cart.i.length) return null;
  const totals = await priceCart(cart, { country: saved.d.country, state: saved.d.state, method: saved.m, now: new Date(saved.at) });
  if (totals.has_physical && !totals.delivery) return null;
  return { number: saved.n, placed_at: saved.at, details: saved.d, provider: saved.p, is_redeemed: Boolean(saved.r), ...totals };
}
export const owns = (order, book_id, kind) => Boolean(order?.lines.some((l) => l.book.id === book_id && l[kind === 'audio' ? 'has_audio' : 'has_ebook']));

export const getCodeBatch = async () => { const b = codeBatches[0]; return { ...b, book: (await getBooksByIds([b.book_id]))[0], used: b.codes.filter((c) => c.used_at).length }; };
export async function findCode(input) {
  const code = input.trim().toUpperCase();
  for (const b of codeBatches) { const row = b.codes.find((c) => c.code === code); if (row) return { ...row, book_id: b.book_id, type: b.type }; }
  return null;
}
