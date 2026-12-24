// The cart itself holds only ids and quantities. Every price is worked out
// here, on the server, each time. The cart itself stays in the browser's cookie.
import { z } from 'zod';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { FORMAT_LABELS, getBooksByIds } from './catalogue.js';
import { defaultWeight, freeDeliveryFrom, getDeliveryOptions } from './delivery.js';

export const MAX_LINES = 12, MAX_QTY = 500;
const Cart = z.object({
  i: z.array(z.tuple([z.number().int(), z.enum(Object.keys(FORMAT_LABELS)), z.number().int().min(1).max(MAX_QTY)])).max(MAX_LINES),
  c: z.string().max(30).default(''),
  d: z.record(z.string().regex(/^\d{1,6}-(physical|complete)$/), z.string().min(1).max(80)).optional(),
  g: z.object({ to: z.string().max(60), msg: z.string().max(200), email: z.string().max(254).default(''), on: z.string().max(10).default('') }).nullable().default(null),
});
export const emptyCart = () => ({ i: [], c: '', g: null });
export const parseCart = (value) => Cart.safeParse(value).data || emptyCart();
export const countItems = (cart) => cart.i.reduce((n, [, , qty]) => n + qty, 0);

/** Returns a new cart, or null when it is full. */
export function setItem(cart, id, type, change) {
  const items = cart.i.map((x) => [...x]), found = items.find((x) => x[0] === id && x[1] === type);
  const qty = Math.max(0, Math.min(MAX_QTY, change(found?.[2] || 0)));
  if (found) found[2] = qty; else if (qty) items.push([id, type, qty]);
  const kept = items.filter((x) => x[2] > 0);
  return kept.length > MAX_LINES ? null : { ...cart, i: kept };
}

export const wholeNaira = (kobo) => Math.floor(kobo / 100) * 100;
/** A lower price for one ebook or audiobook, for people who have the book in print. */
export const readerPrice = (kobo) => { const off = Number(settingOf(store.groups || {}, 'upgrade_percent')) || 0; return off ? wholeNaira(kobo * (1 - off / 100)) : kobo; };
const needsPost = (type) => type === 'physical' || type === 'complete';
export const tierFor = (count) => store.bulkTiers.filter((t) => count >= t.from).at(-1) || null;
export const listTiers = async () => store.bulkTiers;

function applyCoupon(code, subtotal, tier, now) {
  if (!code) return null;
  const c = store.coupons.find((x) => x.code === code && x.is_active), no = (message) => ({ code, discount_kobo: 0, is_valid: false, message });
  if (!c) return no('We do not recognise that code. Check the spelling and try again.');
  if (c.ends_at && now.toISOString().slice(0, 10) > c.ends_at) return no('That code has expired.');
  if (tier) return no('This code cannot be combined with your quantity discount.');
  if (subtotal < c.min_kobo) return no(`That code needs a cart of ₦${(c.min_kobo / 100).toLocaleString('en-NG')} or more.`);
  return { code, is_valid: true, message: '', discount_kobo: wholeNaira(Math.min(subtotal, c.kind === 'percent' ? (subtotal * c.value) / 100 : c.value)) };
}

/** Prices a cart, with delivery when an address is given. */
export async function priceCart(cart, { country = 'NG', state = '', method = '', now = new Date(), owned = null } = {}) {
  const books = await getBooksByIds([...new Set(cart.i.map(([id]) => id))]);
  const wanted = {}; // print copies per title, shared between Print and Complete Edition
  for (const [id, type, qty] of cart.i) if (needsPost(type)) wanted[id] = (wanted[id] || 0) + qty;
  const lines = cart.i.map(([id, type, qty]) => {
    const book = books.find((b) => b.id === id), format = book?.formats.find((f) => f.type === type);
    if (!format) return null;
    const print = book.formats.find((f) => f.type === 'physical'), stock = needsPost(type) ? print.stock : Infinity;
    const problem = !format.is_available ? (format.why_not === 'Coming soon' ? 'This format is not on sale yet. Remove it to carry on.' : 'This format has sold out. Remove it to carry on.') : needsPost(type) && wanted[id] > stock ? `Only ${stock} printed ${stock === 1 ? 'copy is' : 'copies are'} left. Lower the quantity to carry on.` : '';
    const base = format.current_price_kobo, reader = !cart.g && qty === 1 && owned?.get(id)?.[type] ? readerPrice(base) : base;
    const offer = needsPost(type) && book.dedication_kobo ? book.dedication_kobo : 0, dedication = offer ? cart.d?.[`${id}-${type}`] || '' : '', unit_kobo = reader + (dedication ? offer : 0);
    return { key: `${id}-${type}`, book, format, qty, problem, unit_kobo, reader_saving_kobo: base - reader, dedication, dedication_kobo: offer, needs_post: needsPost(type), has_ebook: type === 'ebook' || type === 'complete', has_audio: type === 'audiobook' || type === 'complete', max_qty: Math.min(MAX_QTY, stock), total_kobo: unit_kobo * qty, weight_g: needsPost(type) ? (print.weight_g || defaultWeight()) * qty : 0 };
  }).filter(Boolean);
  const sum = (k) => lines.reduce((n, l) => n + l[k], 0);
  const count = sum('qty'), subtotal_kobo = sum('total_kobo'), tier = tierFor(count);
  const tier_discount_kobo = tier ? wholeNaira((subtotal_kobo * tier.percent) / 100) : 0;
  const coupon = applyCoupon(cart.c, subtotal_kobo, tier, now);
  const discount_kobo = tier_discount_kobo + (coupon?.discount_kobo || 0), goods_kobo = subtotal_kobo - discount_kobo;
  const has_physical = lines.some((l) => l.needs_post), has_digital = lines.some((l) => l.has_ebook || l.has_audio);
  const options = has_physical ? await getDeliveryOptions({ country, state, weight_g: sum('weight_g'), goods_kobo, now }) : [];
  const delivery = options.find((o) => o.id === method) || options.find((o) => !o.is_pickup) || options[0] || null; // never assume someone wants to collect
  // Someone buying all three formats apart should hear about the cheaper way.
  const upgrade = books.map((book) => {
    const complete = book.formats.find((f) => f.type === 'complete' && f.is_available);
    return complete?.saving_kobo > 0 && ['physical', 'ebook', 'audiobook'].every((t) => cart.i.some(([id, type]) => id === book.id && type === t)) ? { book, saving_kobo: complete.saving_kobo } : null;
  }).find(Boolean) || null;
  return {
    lines, count, subtotal_kobo, tier, tier_discount_kobo, coupon, discount_kobo, goods_kobo, has_physical, has_digital, options, delivery, upgrade, gift: cart.g && (has_physical || cart.g.email) ? { ...cart.g, email: has_digital ? cart.g.email : '' } : null,
    has_problem: lines.some((l) => l.problem), free_from_kobo: freeDeliveryFrom(), total_kobo: goods_kobo + (delivery?.price_kobo || 0),
  };
}
