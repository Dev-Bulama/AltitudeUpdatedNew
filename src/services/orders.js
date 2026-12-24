// Reading orders. With a database they come from its tables. Without one, a
// reviewer's own order lives in their browser and only examples can be looked up.
import crypto from 'node:crypto';
import { z } from 'zod';
import { codeBatches, demoOrders } from '../data/demo/commerce.js';
import { db, iso, json } from '../db/connection.js';
import { digest } from '../lib/secrets.js';
import { store } from '../lib/store.js';
import { getBooksByIds, hydrate } from './catalogue.js';
import { isClosed } from './commerce.js';
import { MAX_ZIP } from './zip.js';
import { parseCart, priceCart } from './cart.js';

export const newOrderNumber = () => `AW-P${crypto.randomInt(10_000, 99_999)}`;

const STEPS = ['paid', 'packed', 'shipped', 'delivered'];
const LABELS = { paid: 'Paid', packed: 'Packed', shipped: 'On its way', delivered: 'Delivered', complete: 'Complete', processing: 'Getting it ready', pending: 'Not paid', returned: 'Returned', cancelled: 'Cancelled' };

const withItems = async (order) => {
  const books = await getBooksByIds([...new Set(order.items.map(([id]) => id))]);
  const items = order.items.map(([id, type, qty]) => { const book = books.find((b) => b.id === id); return { book, qty, format: book.formats.find((f) => f.type === type) }; });
  const posted = Boolean(order.delivery);
  return { ...order, items, status_label: LABELS[order.status], timeline: (posted ? STEPS : ['paid']).map((s) => ({ status: s, label: LABELS[s], ...order.events.find((e) => e.status === s), is_done: order.events.some((e) => e.status === s) })) };
};
/** Number and email must both match. The caller must not say which was wrong. */
export async function findOrder(number, email) {
  if (db) { const row = await db('orders').where({ number: number.trim().toUpperCase(), email: email.trim().toLowerCase() }).whereNot({ status: 'pending' }).whereNot({ kind: 'code' }).first(); return row ? present(row) : null; }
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
  for (const l of totals.lines) l.digital = await digitalFor(l.book, l);
  return { number: saved.n, placed_at: saved.at, details: saved.d, provider: saved.p, is_redeemed: Boolean(saved.r), ...totals };
}
export const owns = (order, book_id, kind) => Boolean(order?.lines.some((l) => l.book.id === book_id && l[kind === 'audio' ? 'has_audio' : 'has_ebook']));

export const getCodeBatch = async () => { const b = codeBatches[0]; return { label: 'Ebook', ...b, book: (await getBooksByIds([b.book_id]))[0], used: b.codes.filter((c) => c.used_at).length }; };
export async function findCode(input) {
  const code = input.trim().toUpperCase();
  for (const b of codeBatches) { const row = b.codes.find((c) => c.code === code); if (row) return { ...row, book_id: b.book_id, type: b.type }; }
  return null;
}

/** The files a buyer may open, with the addresses that check who is asking. */
export async function digitalFor(book, { has_ebook, has_audio }) {
  if (!db) return { ebooks: has_ebook ? ['EPUB', 'PDF'].map((label) => ({ label, url: `/download/${book.slug}/${label.toLowerCase()}` })) : [], chapters: has_audio ? (book.toc.length ? book.toc : ['Full audiobook']).map((title) => ({ title, url: `/download/${book.slug}/mp3`, play: '/audio/demo-sample.mp3' })) : [], all: null, read: null };
  const files = store.bookFiles.filter((f) => f.book_id === book.id), audio = files.filter((f) => f.kind === 'audio');
  return {
    read: has_ebook && files.some((f) => f.kind !== 'audio') ? `/read/${book.id}` : null,
    ebooks: has_ebook ? files.filter((f) => f.kind !== 'audio').sort((a, b) => a.kind.localeCompare(b.kind)).map((f) => ({ label: f.kind.toUpperCase(), url: `/files/${f.id}` })) : [],
    chapters: has_audio ? audio.map((f) => ({ id: f.id, title: f.title, url: `/files/${f.id}`, play: `/files/${f.id}/play` })) : [],
    all: has_audio && audio.length > 1 && audio.every((f) => f.crc32 !== null) && audio.reduce((n, f) => n + f.size_bytes, 0) < MAX_ZIP ? `/files/all/${book.id}` : null,
  };
}
const num = (o, keys) => Object.fromEntries(keys.map((k) => [k, Number(o[k] || 0)]));
/** One order row as every screen wants it. */
export async function present(row, items = null, events = null) {
  items ??= await db('order_items').where({ order_id: row.id }).orderBy('id'); events ??= await db('order_events').where({ order_id: row.id }).orderBy('id');
  const address = json(row.address), saved = json(row.delivery), delivery = saved && { ...saved, eta: saved.eta || null }, gift = json(row.gift), posted = Boolean(delivery), closed = isClosed(row);
  const lines = []; for (const i of items) {
    const book = hydrate(store.books.find((b) => b.id === i.book_id), { hidden: true }), has_ebook = !closed && !i.is_shared && ['ebook', 'complete'].includes(i.type), has_audio = !closed && !i.is_shared && ['audiobook', 'complete'].includes(i.type);
    lines.push({ key: `${i.book_id}-${i.type}`, book: { ...book, title: i.title }, qty: i.qty, dedication: i.dedication, is_shared: i.is_shared, needs_post: posted && ['physical', 'complete'].includes(i.type), has_ebook, has_audio, format: { type: i.type, label: i.label, current_price_kobo: Number(i.unit_kobo) }, total_kobo: Number(i.unit_kobo) * i.qty, stock_taken: i.stock_taken, digital: await digitalFor(book, { has_ebook, has_audio }) });
  }
  const at = events.map((e) => ({ ...e, at: iso(e.created_at) })), ended = ['returned', 'cancelled'].includes(row.status), steps = posted ? STEPS : ['paid'];
  const timeline = steps.map((s) => ({ status: s, label: LABELS[s], ...at.filter((e) => e.status === s).at(-1), is_done: at.some((e) => e.status === s) })).filter((s) => s.is_done || !ended); if (ended) timeline.push({ status: row.status, label: LABELS[row.status], note: '', at: iso(row.updated_at), ...at.filter((e) => e.status === row.status).at(-1), is_done: true });
  // A stage nobody recorded, before one that did happen, is left out.
  const last = timeline.findLastIndex((s) => s.is_done); for (let i = last; i >= 0; i -= 1) if (!timeline[i].is_done) timeline.splice(i, 1);
  const money = num(row, ['subtotal_kobo', 'tier_discount_kobo', 'coupon_discount_kobo', 'delivery_kobo', 'total_kobo', 'refunded_kobo']), rate = Number(row.tax_rate), goods_kobo = money.total_kobo - money.delivery_kobo;
  return {
    id: row.id, number: row.number, kind: row.kind, user_id: row.user_id, email: row.email, name: row.name, status: row.status, status_label: LABELS[row.status], placed_at: iso(row.placed_at), paid_at: iso(row.paid_at), problem: row.problem, courier: row.courier, tracking_number: row.tracking_number,
    ...money, goods_kobo, tier: money.tier_discount_kobo ? { percent: row.tier_percent } : null, coupon: money.coupon_discount_kobo ? { is_valid: true, code: row.coupon_code, discount_kobo: money.coupon_discount_kobo } : null,
    delivery: delivery && { ...delivery, price_kobo: money.delivery_kobo }, address, gift, details: { ...address, name: row.name, email: row.email }, tax_rate: rate, tax_kobo: rate ? Math.round((goods_kobo * rate) / (100 + rate)) : 0,
    items: lines, lines, count: lines.reduce((n, l) => n + l.qty, 0), has_physical: posted, has_digital: lines.some((l) => l.format.type !== 'physical'), is_closed: closed, is_redeemed: row.kind === 'code', timeline, history: at,
  };
}
export async function presentMany(rows) {
  const ids = rows.map((r) => r.id); if (!ids.length) return [];
  const items = await db('order_items').whereIn('order_id', ids).orderBy('id'), events = await db('order_events').whereIn('order_id', ids).orderBy('id'), of = (list, id) => list.filter((x) => x.order_id === id);
  return Promise.all(rows.map((r) => present(r, of(items, r.id), of(events, r.id))));
}
/** The order a private link opens, or null when it is unknown or too old. */
export async function openLink(token, purposes = ['browser', 'email']) {
  if (!db || !/^[\w-]{43}$/.test(token || '')) return null;
  const link = await db('order_links').where({ id: digest(token) }).whereIn('purpose', purposes).where('expires_at', '>', db.raw('UTC_TIMESTAMP()')).first(), row = link && await db('orders').where({ id: link.order_id }).first();
  return row ? { link, order: await present(row) } : null;
}
export async function listCodes(order) {
  const rows = await db('codes').where({ order_id: order.id }).orderBy('id');
  return order.lines.map((l) => ({ book_id: l.book.id, type: l.format.type, title: l.book.title, label: l.format.type === 'complete' ? 'Ebook and audiobook' : l.format.label, codes: rows.filter((c) => c.book_id === l.book.id && c.type === l.format.type).map((c) => ({ ...c, used_at: iso(c.used_at), sent_at: iso(c.sent_at) })) })).filter((b) => b.codes.length).map((b) => ({ ...b, used: b.codes.filter((c) => c.used_at).length, unsent: b.codes.filter((c) => !c.used_at && !c.sent_to).length }));
}
