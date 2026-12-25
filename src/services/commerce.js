// Everything that changes an order. Money is checked with the payment company
// here and nowhere else, and one row lock decides who fulfils an order, so a
// webhook and a returning customer can arrive together, in any order, often.
import crypto from 'node:crypto';
import { db, locked, json, sqlDate } from '../db/connection.js';
import { naira } from '../lib/fields.js';
import { digest } from '../lib/secrets.js';
import { settingOf } from '../lib/settings.js';
import { refresh, store } from '../lib/store.js';
import { audit } from './audit.js';
import { newLink, queueEmail, sendSoon } from './outbox.js';
import { makeSoon, planCopies } from './copies.js';
import { enroll, stopForOrder } from './sequences.js';
import { keyStatus } from './payments.js';
import { providers } from './providers.js';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // nothing that looks like something else
const newCode = () => Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? '-' : '') + LETTERS[crypto.randomInt(LETTERS.length)]).join('');
const event = (trx, order_id, status, note, user_id = null) => trx('order_events').insert({ order_id, status, note: note.slice(0, 1000), user_id, created_at: sqlDate() });
const flag = (trx, id, problem) => trx('orders').where({ id }).update({ problem: trx.raw('LEFT(CONCAT_WS(?, problem, ?), 300)', [' ', problem]) });
const isDigital = (type) => type !== 'physical', isPost = (i) => ['physical', 'complete'].includes(i.type);
const listed = (items) => items.map((i) => `${i.title}, ${i.label}${i.qty > 1 ? `, ${i.qty} copies` : ''}${i.dedication ? `, signed for ${i.dedication}` : ''}`).join('\n');
const bySystem = { id: null, email: 'system', role: '' };

/** Saves an order from a priced cart. Nothing is taken from stock until it is paid. */
export async function createOrder({ totals, details = {}, email, name, user = null, kind = 'order', parent_id = null }) {
  return locked(async (trx) => {
    const { delivery: d } = totals, row = {
      kind, parent_id, user_id: user?.id ?? null, email, name: name || '', status: 'pending', placed_at: sqlDate(),
      subtotal_kobo: totals.subtotal_kobo, tier_percent: totals.tier?.percent ?? null, tier_discount_kobo: totals.tier_discount_kobo || 0, coupon_code: totals.coupon?.is_valid ? totals.coupon.code : null, coupon_discount_kobo: totals.coupon?.discount_kobo || 0,
      delivery_kobo: d?.price_kobo || 0, total_kobo: totals.total_kobo, tax_rate: Number(settingOf(store.groups, 'tax_rate')) || 0,
      address: totals.has_physical ? JSON.stringify(details) : null, delivery: d ? JSON.stringify({ id: d.id, name: d.name, eta: d.eta, price_kobo: d.price_kobo, state: details.state || '' }) : null, gift: totals.gift ? JSON.stringify(totals.gift) : null,
    };
    let id; for (let tries = 0; !id; tries += 1) try { [id] = await trx('orders').insert({ ...row, number: `AW-${crypto.randomInt(100_000, 1_000_000)}` }); } catch (err) { if (err.code !== 'ER_DUP_ENTRY' || tries > 8) throw err; }
    await trx('order_items').insert(totals.lines.map((l) => ({ order_id: id, book_id: l.book.id, type: l.format.type, title: l.book.title, label: l.format.label, qty: l.qty, unit_kobo: l.unit_kobo ?? l.format.current_price_kobo, dedication: l.dedication || null, is_shared: Boolean(totals.gift?.email) && !l.needs_post })));
    return trx('orders').where({ id }).first();
  });
}

/** Starts paying for a saved order. Returns the address to send the person to. */
export async function startPayment(order, method, charge, origin) {
  if (!keyStatus(method.id).ready) return { problem: `${method.name} is not set up yet. Choose another way to pay, or write to us.` };
  const reference = `${order.number}-${crypto.randomBytes(9).toString('hex')}`;
  const [id] = await db('payments').insert({ order_id: order.id, provider: method.id, reference, currency: charge.currency, amount_minor: charge.amount_minor });
  try {
    const { url, provider_id } = await providers[method.id].start({ reference, email: order.email, ...charge, number: order.number, shop: store.settings.store_name, back: `${origin}/checkout/return/${reference}`, cancel: `${origin}/checkout/cancelled/${reference}` });
    if (provider_id) await db('payments').where({ id }).update({ provider_id }); return { url };
  } catch (err) {
    console.error(`${method.name} could not start a payment:`, err.message); await db('payments').where({ id }).update({ status: 'failed' });
    return { problem: `We could not reach ${method.name} just now. You have not been charged. Try again, or choose another way to pay.` };
  }
}

/**
 * Asks the payment company what happened, and fulfils the order once if it was
 * paid in full. Returns the payment's status, or null for an unknown reference.
 */
export async function settle(reference, { origin = '', req = null } = {}) {
  const payment = typeof reference === 'string' && reference.length <= 60 && await db('payments').where({ reference }).first(); if (!payment) return null;
  if (['paid', 'mismatch'].includes(payment.status)) return payment.status;
  const r = await providers[payment.provider].check(payment);
  if (r.status === 'pending') return 'pending';
  if (r.status === 'failed') { await db('payments').where({ id: payment.id, status: 'pending' }).update({ status: 'failed' }); return 'failed'; }
  if (r.reference !== reference || r.currency !== payment.currency || Number(r.amount_minor) !== Number(payment.amount_minor)) {
    if (await db('payments').where({ id: payment.id }).whereNot({ status: 'mismatch' }).update({ status: 'mismatch', capture_id: r.capture_id })) { await flag(db, payment.order_id, `${payment.provider} reports a different amount or currency from the order. Check it before sending anything.`); await audit(req, 'Payment did not match', reference, { who: bySystem }); }
    return 'mismatch';
  }
  const status = await locked(async (trx) => {
    const order = await trx('orders').where({ id: payment.order_id }).forUpdate().first(), now = await trx('payments').where({ id: payment.id }).forUpdate().first();
    if (now.status === 'paid') return 'paid'; // someone else just did it
    await trx('payments').where({ id: payment.id }).update({ status: 'paid', paid_at: sqlDate(), capture_id: r.capture_id });
    if (order.status !== 'pending') { await flag(trx, order.id, order.paid_at ? 'Paid twice. Refund the extra payment with the payment company.' : 'Paid after it was cancelled. Send it, or refund it.'); return 'paid'; }
    await fulfil(trx, order, origin); return 'paid';
  });
  await refresh().catch(() => {}); sendSoon(); makeSoon(); return status;
}
/** For an order with nothing to pay, such as a full discount. */
export async function settleFree(id, origin) {
  await locked(async (trx) => { const order = await trx('orders').where({ id }).forUpdate().first(); if (order.status === 'pending' && Number(order.total_kobo) === 0) await fulfil(trx, order, origin); });
  await refresh().catch(() => {}); sendSoon(); makeSoon();
}

/** One time only, inside the lock: stock, codes, record and email together. */
async function fulfil(trx, order, origin) {
  const items = await trx('order_items').where({ order_id: order.id }).orderBy('book_id'), gift = json(order.gift), short = [];
  for (const i of items.filter((x) => isPost(x) && order.delivery)) {
    const where = { book_id: i.book_id, type: 'physical' };
    // The condition and the change are one statement, so the last copy goes once.
    if (await trx('book_formats').where(where).where('stock', '>=', i.qty).update({ stock: trx.raw('stock - ?', [i.qty]) })) {
      const f = await trx('book_formats').where(where).first('id', 'stock'); await trx('order_items').where({ id: i.id }).update({ stock_taken: i.qty });
      await trx('stock_movements').insert({ format_id: f.id, change_by: -i.qty, stock_after: f.stock, reason: 'Sold', reference: order.number });
    } else short.push(`${i.title} (${i.qty})`);
  }
  // One digital copy opens for the buyer. The others, and gifts, become codes.
  const codes = [];
  if (order.kind !== 'code') for (const i of items.filter((x) => isDigital(x.type))) for (let n = i.is_shared ? 0 : 1; n < i.qty; n += 1) codes.push({ code: newCode(), order_id: order.id, book_id: i.book_id, type: i.type, sent_to: i.is_shared ? gift.email : null });
  if (codes.length) await trx.batchInsert('codes', codes, 200);
  const digital = items.some((i) => isDigital(i.type) && !i.is_shared);
  await trx('orders').where({ id: order.id }).update({ status: order.delivery ? 'paid' : 'complete', paid_at: sqlDate() });
  await event(trx, order.id, 'paid', order.kind === 'code' ? 'Opened with a code.' : `Payment confirmed.${digital ? ' The digital copies were released straight away.' : ''}`);
  if (short.length) await flag(trx, order.id, `Paid, but not enough printed copies were left: ${short.join(', ')}. Restock, or refund.`);
  if (order.kind === 'quote') await trx('quotes').where({ order_id: order.id }).update({ status: 'paid' });
  if (order.email && order.kind !== 'code') await queueEmail('order', { key: `order:${order.id}`, to: order.email, order_id: order.id, data: { origin, digital: digital || codes.length > 0, codes: codes.length > 0 && !gift?.email, items: listed(items) } }, trx);
  await planCopies(order.id, items.filter((i) => ['ebook', 'complete'].includes(i.type) && !i.is_shared).map((i) => i.book_id), trx);
  if (order.kind !== 'code') await enroll(trx, order, items, origin);
  if (gift?.email) for (const c of codes.filter((x) => x.sent_to)) { const i = items.find((x) => x.book_id === c.book_id && x.type === c.type); await queueEmail('gift', { key: `gift:${c.code}`, to: gift.email, order_id: order.id, data: { origin, code: c.code, title: i.title, label: i.label, to: gift.to, msg: gift.msg, from: order.name }, send_at: gift.on ? new Date(`${gift.on}T08:00:00+01:00`) : new Date() }, trx); }
  if (codes.some((c) => c.sent_to)) await trx('codes').where({ order_id: order.id }).whereNotNull('sent_to').update({ sent_at: gift.on ? sqlDate(`${gift.on}T08:00:00+01:00`) : sqlDate() });
  await audit(null, order.kind === 'code' ? 'Opened a code' : 'Order paid', order.number, { who: { id: order.user_id, email: order.email || 'guest', role: 'customer' }, after: { total: Number(order.total_kobo) / 100 }, trx });
}

/** Turns one code into one order that costs nothing and owns the digital copy. */
export async function redeemCode(input, user) {
  const code = String(input).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-');
  return locked(async (trx) => {
    const row = await trx('codes').where({ code }).forUpdate().first(); if (!row) return { problem: 'We do not recognise that code. Check for mixed-up letters and numbers.' };
    if (row.used_at) return { problem: 'That code has already been used. Each one opens a single copy.' };
    const source = await trx('orders').where({ id: row.order_id }).first(); if (isClosed(source)) return { problem: 'That code is no longer open. Ask the person who sent it.' };
    const item = await trx('order_items').where({ order_id: row.order_id, book_id: row.book_id, type: row.type }).first();
    let id; while (!id) try { [id] = await trx('orders').insert({ number: `AW-${crypto.randomInt(100_000, 1_000_000)}`, kind: 'code', parent_id: row.order_id, user_id: user?.id ?? null, email: user?.email || '', name: user?.name || '', placed_at: sqlDate() }); } catch (err) { if (err.code !== 'ER_DUP_ENTRY') throw err; }
    await trx('order_items').insert({ order_id: id, book_id: row.book_id, type: row.type, title: item.title, label: row.type === 'complete' ? 'Ebook and audiobook' : item.label, qty: 1, unit_kobo: 0 });
    await trx('codes').where({ id: row.id }).update({ used_at: sqlDate(), used_order_id: id });
    await fulfil(trx, await trx('orders').where({ id }).first(), ''); return { id, token: await newLink(id, 'browser', undefined, trx) };
  });
}
/** A full refund or a cancellation closes everything digital. */
export const isClosed = (o) => o.status === 'pending' || o.status === 'cancelled' || (Number(o.total_kobo) > 0 && Number(o.refunded_kobo) >= Number(o.total_kobo));

/** Writes a list of people against unused codes and emails each one. */
export async function sendCodes(order, book_id, type, people, origin, req) {
  const r = await locked(async (trx) => {
    const free = await trx('codes').where({ order_id: order.id, book_id, type }).whereNull('used_at').whereNull('sent_to').orderBy('id').limit(people.length).forUpdate(); if (free.length < people.length) return { problem: `That list has ${people.length} people, and ${free.length} ${free.length === 1 ? 'code is' : 'codes are'} left to send.` };
    const item = await trx('order_items').where({ order_id: order.id, book_id, type }).first();
    for (const [n, p] of people.entries()) { await trx('codes').where({ id: free[n].id }).update({ sent_to: p.email, sent_at: sqlDate() }); await queueEmail('code', { key: `code:${free[n].code}`, to: p.email, order_id: order.id, data: { origin, code: free[n].code, title: item.title, label: item.label, name: p.name, from: order.name } }, trx); }
    await audit(req, 'Sent codes', order.number, { who: req.res.locals.viewer || { id: null, email: order.email, role: 'customer' }, after: { people: people.length }, trx }); return { sent: people.length };
  });
  if (r.sent) sendSoon(); return r;
}
export async function emailLinks(order, origin, req) {
  await queueEmail('links', { key: `links:${order.id}:${Math.floor(Date.now() / 60_000)}`, to: order.email, order_id: order.id, data: { origin } });
  await audit(req, 'Sent new download links', order.number); sendSoon();
}

const STATUS = { paid: ['Getting it ready', 'Your order is being prepared.'], packed: ['Packed', 'Your books are packed and waiting for the courier.'], shipped: ['On its way', 'Your parcel has left us.'], delivered: ['Delivered', 'The courier tells us your parcel has arrived. Enjoy it.'], returned: ['Returned', 'Your parcel came back to us.'], cancelled: ['Cancelled', 'Your order was cancelled.'] };
const putBack = async (trx, order, req) => {
  for (const i of await trx('order_items').where({ order_id: order.id }).where('stock_taken', '>', 0).orderBy('book_id')) {
    await trx('book_formats').where({ book_id: i.book_id, type: 'physical' }).update({ stock: trx.raw('stock + ?', [i.stock_taken]) }); const f = await trx('book_formats').where({ book_id: i.book_id, type: 'physical' }).first('id', 'stock');
    await trx('stock_movements').insert({ format_id: f.id, user_id: req.res.locals.viewer.id, change_by: i.stock_taken, stock_after: f.stock, reason: 'Put back', reference: order.number }); await trx('order_items').where({ id: i.id }).update({ stock_taken: 0 });
  }
};
export async function changeDelivery(req, number, { status, courier = '', tracking_number = '', tell, restock, origin }) {
  if (!Object.hasOwn(STATUS, status || '')) return { problem: 'Choose a status.' };
  const r = await locked(async (trx) => {
    const o = await trx('orders').where({ number }).forUpdate().first(); if (o.status === 'pending' && status !== 'cancelled') return { problem: 'This order has not been paid.' };
    if (!o.delivery && status !== 'cancelled') return { problem: 'There is nothing to deliver in this order.' };
    const after = { status, courier: courier || null, tracking_number: tracking_number || null }, before = { status: o.status, courier: o.courier, tracking_number: o.tracking_number };
    await trx('orders').where({ id: o.id }).update(after); if (o.status !== status) await event(trx, o.id, status, STATUS[status][1], req.res.locals.viewer.id);
    if (restock && ['returned', 'cancelled'].includes(status)) await putBack(trx, o, req);
    if (['returned', 'cancelled'].includes(status)) await stopForOrder(o.id, trx);
    await audit(req, 'Updated delivery', number, { before, after, trx });
    if (tell && o.email && o.status !== 'pending' && JSON.stringify(before) !== JSON.stringify(after)) await queueEmail('status', { key: `status:${o.id}:${digest(JSON.stringify([after, Date.now()])).slice(0, 16)}`, to: o.email, order_id: o.id, data: { origin, label: STATUS[status][0], text: STATUS[status][1], courier, tracking: tracking_number } }, trx);
    return {};
  });
  await refresh().catch(() => {}); sendSoon(); return r;
}
export async function addStaffNote(req, order, note) { await event(db, order.id, 'note', note, req.res.locals.viewer.id); await audit(req, 'Added an order note', order.number); }
export async function clearProblem(req, order) { await db('orders').where({ id: order.id }).update({ problem: null }); await event(db, order.id, 'note', `Marked as sorted: ${order.problem}`, req.res.locals.viewer.id); await audit(req, 'Cleared an order warning', order.number); }

/** Sends money back. The row is written first and counts from then on, so two
 *  clicks, or a lost answer, can never refund more than was paid. */
export async function refundOrder(req, number, { amount, reason, origin }) {
  const kobo = naira.safeParse(amount); if (!kobo.success || !kobo.data) return { problem: kobo.success ? 'Enter an amount above zero.' : kobo.error.issues[0].message }; if (!reason) return { problem: 'Write a reason. It stays in the record.' };
  const begun = await locked(async (trx) => {
    const o = await trx('orders').where({ number }).forUpdate().first(), payment = await trx('payments').where({ order_id: o.id, status: 'paid' }).orderBy('id').first(), left = Number(o.total_kobo) - Number(o.refunded_kobo);
    if (!payment) return { problem: 'No payment was made through the shop for this order.' }; if (kobo.data > left) return { problem: `Only ₦${(left / 100).toLocaleString('en-NG')} is left to refund.` };
    const [{ sent }] = await trx('refunds').where({ payment_id: payment.id }).whereNot({ status: 'failed' }).sum('amount_minor as sent'), paid = Number(payment.amount_minor), full = kobo.data === left;
    // The last refund takes what remains, so rounding never leaves a cent behind.
    const amount_minor = full ? paid - Number(sent || 0) : Math.min(Math.round((kobo.data * paid) / Number(o.total_kobo)), paid - Number(sent || 0)); if (amount_minor < 1) return { problem: 'That amount is too small to refund in the currency they paid with.' };
    const [id] = await trx('refunds').insert({ order_id: o.id, payment_id: payment.id, user_id: req.res.locals.viewer.id, amount_kobo: kobo.data, amount_minor, reason, created_at: sqlDate() });
    await trx('orders').where({ id: o.id }).update({ refunded_kobo: trx.raw('refunded_kobo + ?', [kobo.data]) }); return { id, o, payment, amount_minor, full };
  });
  if (begun.problem) return begun; const { id, o, payment, amount_minor, full } = begun;
  try {
    const r = await providers[payment.provider].refund({ payment, refund_id: id, amount_minor, reason }); await db('refunds').where({ id }).where('status', 'sending').update({ status: r.status, provider_id: r.provider_id });
  } catch (err) {
    console.error('Refund', id, 'did not go through:', err.message);
    if (!err.sure) { await flag(db, o.id, 'A refund was sent but no answer came back. Check with the payment company before trying again.'); return { problem: 'No answer came back, so we cannot tell if the money moved. Check with the payment company before trying again.' }; }
    await undoRefund(id); return { problem: `The payment company refused the refund. ${err.message}` };
  }
  await locked(async (trx) => {
    await trx('orders').where({ id: o.id }).forUpdate().first('id'); // first, as every other change does
    await event(trx, o.id, 'refund', `Refunded ₦${(kobo.data / 100).toLocaleString('en-NG')}. ${reason}`, req.res.locals.viewer.id); await audit(req, 'Refunded an order', o.number, { after: { amount: kobo.data / 100, full, reason }, trx });
    if (full) await stopForOrder(o.id, trx);
    if (full && o.status === 'complete') await trx('orders').where({ id: o.id }).update({ status: 'cancelled' });
    if (o.email) await queueEmail('refund', { key: `refund:${id}`, to: o.email, order_id: o.id, data: { origin, amount_kobo: kobo.data, full } }, trx);
  });
  sendSoon(); return {};
}
/** Takes a refund that did not happen off the total, once. */
const undoRefund = async (id) => locked(async (trx) => {
  const { order_id } = await trx('refunds').where({ id }).first('order_id'); await trx('orders').where({ id: order_id }).forUpdate().first('id');
  const r = await trx('refunds').where({ id }).forUpdate().first(); if (r.status === 'failed') return;
  await trx('refunds').where({ id }).update({ status: 'failed' }); await trx('orders').where({ id: r.order_id }).update({ refunded_kobo: trx.raw('refunded_kobo - ?', [r.amount_kobo]) });
});

/** A message from a payment company. False when it is not really from them. */
export async function takeWebhook(name, raw, headers, origin) {
  const e = await providers[name].read(raw, headers); if (!e) return false;
  const event_id = e.event_id.slice(0, 100);
  await db('payment_events').insert({ provider: name, event_id, kind: e.kind.slice(0, 60), reference: e.reference?.slice(0, 60) || null, created_at: sqlDate() }).onConflict(['provider', 'event_id']).merge({ times_seen: db.raw('times_seen + 1') });
  if (!e.refund) { await settle(e.reference, { origin }); return true; } // it asks them again, so a message alone never marks anything paid
  const known = await db('refunds').where({ provider_id: e.refund.provider_id }).first(), payment = await db('payments').where({ reference: e.reference || '' }).first();
  if (known && e.refund.status === 'done') await db('refunds').where({ id: known.id }).whereNot({ status: 'failed' }).update({ status: 'done' });
  else if (known && e.refund.status === 'failed' && known.status !== 'failed') { await undoRefund(known.id); await flag(db, known.order_id, 'The payment company could not complete a refund. Try again, or pay the customer another way.'); }
  else if (!known && payment && e.refund.status === 'done') { const o = await db('orders').where({ id: payment.order_id }).first(); if (!o.problem?.includes('outside this shop')) await flag(db, o.id, `A refund was made at ${name}, outside this shop. Access has not changed.`); }
  return true;
}

export async function saveQuote(values, totals) {
  const [id] = await db('quotes').insert({ ...values, items: JSON.stringify(totals.lines.map((l) => ({ book_id: l.book.id, type: l.format.type, title: l.book.title, label: l.format.label, qty: l.qty, unit_kobo: l.format.current_price_kobo }))), copies: totals.count, total_kobo: totals.total_kobo });
  await audit(null, 'Asked for a quote', values.organisation, { who: { id: null, email: values.email, role: 'customer' } }); return id;
}
/** A partnership request: no titles chosen yet, so nothing to price. */
export async function saveEnquiry(values) { await db('quotes').insert({ ...values, items: '[]', total_kobo: 0 }); await audit(null, 'Asked about a partnership', values.organisation, { who: { id: null, email: values.email, role: 'customer' } }); }
/** Staff set the price. The customer gets a link that shows it and takes payment. */
export async function answerQuote(req, id, { total, delivery, note, action, origin }) {
  const goods = naira.safeParse(total), post = naira.safeParse(delivery || '0'); const quote = await db('quotes').where({ id }).first(); if (!quote) return null;
  if (action === 'decline') { await db('quotes').where({ id }).whereNull('order_id').update({ status: 'declined' }); await audit(req, 'Declined a quote', quote.organisation); return {}; }
  if (!json(quote.items).length) return { problem: 'They have not chosen titles yet. Reply by email.' };
  if (quote.order_id) return { problem: 'This quote already has a price. Send the link again from its order.' };
  if (!goods.success || !goods.data) return { problem: 'Enter the price for the books in naira.' }; if (!post.success) return { problem: 'Enter the delivery price in naira, or 0.' };
  const items = json(quote.items), subtotal_kobo = items.reduce((n, i) => n + i.unit_kobo * i.qty, 0); if (goods.data > subtotal_kobo) return { problem: `That is more than the list price of ₦${(subtotal_kobo / 100).toLocaleString('en-NG')}.` };
  const has_physical = items.some(isPost), order = await createOrder({ kind: 'quote', email: quote.email, name: quote.contact, totals: { lines: items.map((i) => ({ book: { id: i.book_id, title: i.title }, format: { type: i.type, label: i.label, current_price_kobo: i.unit_kobo }, qty: i.qty })), subtotal_kobo, tier_discount_kobo: subtotal_kobo - goods.data, has_physical, delivery: has_physical ? { id: 'quote', name: 'Arranged delivery', eta: null, price_kobo: post.data } : null, total_kobo: goods.data + (has_physical ? post.data : 0) } });
  await db('quotes').where({ id }).update({ status: 'sent', order_id: order.id }); await audit(req, 'Priced a quote', quote.organisation, { after: { total: Number(order.total_kobo) / 100 } });
  await queueEmail('quote', { key: `quote:${id}`, to: quote.email, order_id: order.id, data: { origin, organisation: quote.organisation, items: listed(items), note } }); sendSoon(); return { number: order.number };
}
