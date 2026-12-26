import express, { Router } from 'express';
import { z } from 'zod';
import { clearCookie, readCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import { parseCart, priceCart } from '../services/cart.js';
import { db, json } from '../db/connection.js';
import { refresh } from '../lib/store.js';
import { getAddresses, printOwner } from '../services/account.js';
import { saveConsent } from '../services/auth.js';
import { createOrder, settle, settleFree, startPayment, takeWebhook } from '../services/commerce.js';
import { newLink } from '../services/outbox.js';
import { newOrderNumber, openLink } from '../services/orders.js';
import { providers } from '../services/providers.js';
import { remindersOn } from '../services/reminders.js';
import { allow } from '../services/limits.js';
import { deliveryCountries, NIGERIAN_STATES } from '../services/delivery.js';
import { chargeFor, getPaymentMethods } from '../services/payments.js';
import { readCart } from './cart.js';

export const checkout = Router();
const need = (max, message) => z.string().trim().min(1, message).max(max, `Keep this under ${max} characters.`);
const optional = (max) => z.string().trim().max(max, `Keep this under ${max} characters.`).default('');
const Contact = z.object({ name: need(80, 'Enter your name.'), email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter an email address like name@example.com.')) });
const Address = z.object({
  recipient: need(80, 'Enter the name of the person receiving the parcel.'),
  phone: z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, 'Enter a phone number the courier can call.'),
  country: z.string().refine((v) => Object.hasOwn(deliveryCountries(), v), 'Choose a country.'), state: need(60, 'Choose or enter a state.'),
  city: need(60, 'Enter a city or town.'), lga: optional(60), address: need(120, 'Enter the street address.'), landmark: optional(100), note: optional(160),
}).superRefine((v, ctx) => {
  if (v.country !== 'NG') return;
  if (!NIGERIAN_STATES.includes(v.state)) ctx.addIssue({ code: 'custom', path: ['state'], message: 'Choose a state.' });
  if (!v.lga) ctx.addIssue({ code: 'custom', path: ['lga'], message: 'Enter the local government area.' });
});
const FIELDS = ['name', 'email', 'recipient', 'phone', 'country', 'state', 'city', 'lga', 'address', 'landmark', 'note', 'method', 'payment', 'offers'];
const HOUR = 3600;

/** Only known fields, only strings, all bounded. */
const readValues = (body) => ({ ...Object.fromEntries(FIELDS.map((k) => [k, typeof body[k] === 'string' ? body[k].slice(0, 300) : ''])), country: Object.hasOwn(deliveryCountries(), body.country || '') ? body.country : 'NG' });
const previewSettings = (req) => readCookie(req, 'pay_preview');

async function show(req, res, values, { status = 200, errors = {}, notice = '' } = {}) {
  const totals = await priceCart(readCart(req), { ...values, owned: await printOwner(res.locals.viewer) });
  if (!totals.lines.length || totals.has_problem) return res.redirect(303, '/cart');
  const methods = (await getPaymentMethods(previewSettings(req))).map((m) => ({ ...m, charge: chargeFor(m, totals.total_kobo) }));
  return res.status(status).page('pages/checkout', { title: 'Checkout', noindex: true, reminds: Boolean(db) && remindersOn(), totals, values, errors, notice, methods, chosen: methods.find((m) => m.id === values.payment) || methods[0], countries: deliveryCountries(), states: NIGERIAN_STATES });
}

const NOTICES = { declined: 'The payment did not go through, and you have not been charged. Try again, or choose another way to pay.', cancelled: 'You left before paying. Nothing was charged, and your details are still here.', changed: 'The price of something in your cart changed while you were paying. You have not been charged. Check the new total below.' };
checkout.get('/checkout', async (req, res) => {
  const saved = readCookie(req, 'order'), pending = saved?.s === 'pending' ? saved : null, viewer = db && res.locals.viewer;
  const [home] = viewer ? await getAddresses(viewer) : [], kept = db && (await openLink(saved?.t))?.order, unpaid = kept?.status === 'pending' ? kept : null;
  // Someone back from a payment that failed finds everything as they left it.
  const values = readValues(unpaid ? { ...unpaid.details, method: unpaid.delivery?.id } : { name: viewer?.name, email: viewer?.email, ...home, ...pending?.d, method: pending?.m, payment: pending?.p });
  await show(req, res, values, { notice: NOTICES[req.query.payment] || '' });
});

checkout.post('/checkout', form, async (req, res) => {
  const values = readValues(req.body);
  if (req.body.action === 'update') return show(req, res, values); // address or choice changed
  if (db) { if (!(await allow(`checkout:${req.ip}`, 40, 60))) return show(req, res, values, { status: 429, notice: 'That is a lot of orders in one hour. Wait a while and try again.' }); await refresh().catch(() => {}); } // prices and stock as they are this second
  const cart = readCart(req), totals = await priceCart(cart, { ...values, owned: await printOwner(res.locals.viewer) });
  if (!totals.lines.length || totals.has_problem) return res.redirect(303, '/cart');
  const errors = {}, contact = Contact.safeParse(values), address = totals.has_physical ? Address.safeParse(values) : null;
  if (!contact.success) Object.assign(errors, fieldErrors(contact.error));
  if (address && !address.success) Object.assign(errors, fieldErrors(address.error));
  if (address?.success && totals.delivery?.id !== values.method) errors.method = 'Choose a delivery method.';
  const method = (await getPaymentMethods(previewSettings(req))).find((m) => m.id === values.payment);
  if (!method && totals.total_kobo) errors.payment = 'Choose how you would like to pay.';
  if (Object.keys(errors).length) return show(req, res, values, { status: 422, errors });
  if (db) return pay(req, res, values, { totals, contact: contact.data, address: address?.data, method });
  const order = { n: newOrderNumber(), s: 'pending', at: new Date().toISOString(), cart, d: { ...contact.data, ...address?.data, offers: values.offers === '1' ? '1' : '' }, m: totals.delivery?.id || '', p: method.id, t: totals.total_kobo, charge: chargeFor(method, totals.total_kobo) };
  if (!writeCookie(res, 'order', order, HOUR)) return show(req, res, values, { status: 422, errors: { note: 'Your notes are too long for us to keep. Shorten the delivery note or gift message.' } });
  return res.redirect(303, '/checkout/pay');
});

/** Saves the order, then hands over to the payment company's own page. */
async function pay(req, res, values, { totals, contact, address, method }) {
  const viewer = res.locals.viewer, order = await createOrder({ totals, details: address, email: contact.email, name: contact.name, user: viewer });
  if (values.offers === '1') for (const topic of ['recommendations', 'new_books']) await saveConsent(req, { id: viewer?.email === contact.email ? viewer.id : null, email: contact.email }, topic, true, 'Checkout');
  writeCookie(res, 'order', { t: await newLink(order.id, 'browser') }, HOUR * 72);
  if (Number(order.total_kobo) === 0) { await settleFree(order.id, res.locals.origin); clearCookie(res, 'cart'); return res.redirect(303, '/order/complete'); }
  const started = await startPayment(order, method, chargeFor(method, Number(order.total_kobo)), res.locals.origin);
  return started.url ? res.redirect(303, started.url) : show(req, res, values, { status: 502, notice: started.problem });
}
const waiting = (res) => res.page('pages/message', { title: 'Waiting for your payment', message: 'The payment company has not confirmed it yet. This can take a few minutes for a bank transfer. We will email you as soon as it arrives, so you can close this page.', action: ['Check again', res.locals.path], noindex: true });
if (db) {
  // The customer comes back here, but it is the payment company that says
  // whether they paid. The webhook may already have done all of this.
  checkout.get('/checkout/return/:reference', async (req, res, next) => {
    let status; try { status = await settle(req.params.reference, { origin: res.locals.origin }); } catch (err) { console.error('Checking a payment:', err.message); status = 'pending'; }
    if (status === null) return next(); if (status === 'pending') return waiting(res); if (status === 'failed') return res.redirect(303, '/checkout?payment=declined');
    if (status === 'mismatch') return res.page('pages/message', { title: 'We are checking your payment', message: 'The amount we received is not what we expected, so a person will look at it and write to you. Nothing is lost.', action: ['Contact us', '/contact'], noindex: true });
    clearCookie(res, 'cart');
    return (await openLink(readCookie(req, 'order')?.t)) ? res.redirect(303, '/order/complete') : res.page('pages/message', { title: 'Payment received', message: 'Thank you. Your order is confirmed. If you paid on another device, open the link in your confirmation email, or find your order here.', action: ['Find my order', '/track'], noindex: true });
  });
  checkout.get('/checkout/cancelled/:reference', async (req, res) => { const status = await settle(req.params.reference, { origin: res.locals.origin }).catch(() => 'pending'); return res.redirect(303, status === 'paid' ? `/checkout/return/${encodeURIComponent(req.params.reference)}` : '/checkout?payment=cancelled'); });
  // Signed messages from the payment companies. The exact bytes are needed to
  // check the signature. Anything but 2xx makes them send it again later.
  checkout.post('/webhooks/:provider', express.raw({ type: () => true, limit: '1mb' }), async (req, res, next) => {
    if (!Object.hasOwn(providers, req.params.provider)) return next();
    try { const ok = Buffer.isBuffer(req.body) && await takeWebhook(req.params.provider, req.body.toString('utf8'), req.headers, res.locals.origin); return res.status(ok ? 200 : 401).json({ ok }); } catch (err) { console.error(`${req.params.provider} webhook:`, err.message); return res.status(500).json({ ok: false }); }
  });

  // A price staff agreed with a school or company, with a private link to pay.
  const payPage = async (req, res, order, data = {}) => res.page('pages/pay', { title: `Pay for order ${order.number}`, noindex: true, order, values: readValues({ ...order.details, recipient: order.details.recipient || order.name }), errors: {}, notice: '', countries: deliveryCountries(), states: NIGERIAN_STATES, methods: (await getPaymentMethods()).map((m) => ({ ...m, charge: chargeFor(m, order.total_kobo) })), ...data });
  const payable = async (req, res) => { const found = await openLink(req.params.token, ['pay']); if (found?.order.status === 'pending') return found.order; res.status(found ? 200 : 410).page('pages/message', found ? { title: found.order.status === 'cancelled' ? 'This order was cancelled' : 'Already paid', message: found.order.status === 'cancelled' ? 'Write to us if you still need the books.' : 'Thank you. The confirmation email has everything you need.', action: ['Find my order', '/track'], noindex: true } : { title: 'This link has expired', message: 'Write to us and we will send you a new one.', action: ['Contact us', '/contact'], noindex: true }); return null; };
  checkout.get('/pay/:token', async (req, res) => { const order = await payable(req, res); return order && payPage(req, res, order); });
  checkout.post('/pay/:token', form, async (req, res) => {
    const order = await payable(req, res); if (!order) return undefined;
    const values = readValues(req.body), address = order.has_physical ? Address.safeParse(values) : null, errors = address && !address.success ? fieldErrors(address.error) : {}, method = (await getPaymentMethods()).find((m) => m.id === values.payment); if (!method) errors.payment = 'Choose how you would like to pay.';
    if (Object.keys(errors).length) return payPage(req, res.status(422), order, { values, errors });
    if (address) { const row = await db('orders').where({ id: order.id }).first('delivery'); await db('orders').where({ id: order.id }).update({ address: JSON.stringify(address.data), delivery: JSON.stringify({ ...json(row.delivery), state: address.data.state }) }); }
    writeCookie(res, 'order', { t: await newLink(order.id, 'browser') }, HOUR * 72);
    const started = await startPayment(order, method, chargeFor(method, order.total_kobo), res.locals.origin); return started.url ? res.redirect(303, started.url) : payPage(req, res.status(502), order, { values, notice: started.problem });
  });
}

// With no database, this stands in for the payment company's own page.
const pending = async (req) => {
  if (db) return null;
  const order = readCookie(req, 'order');
  if (order?.s !== 'pending' || !order.charge || !order.d) return null;
  const method = (await getPaymentMethods(previewSettings(req))).find((m) => m.id === order.p);
  return method ? { order, method } : null;
};
checkout.get('/checkout/pay', async (req, res) => {
  const p = await pending(req);
  if (!p) return res.redirect(303, '/checkout');
  return res.page('pages/pay-preview', { title: 'Payment preview', noindex: true, order: p.order, method: p.method });
});
checkout.post('/checkout/pay', form, async (req, res) => {
  const p = await pending(req);
  if (!p) return res.redirect(303, '/checkout');
  if (req.body.result !== 'paid') return res.redirect(303, `/checkout?payment=${req.body.result === 'declined' ? 'declined' : 'cancelled'}`);
  const { order, method } = p, totals = await priceCart(parseCart(order.cart), { ...order.d, method: order.m });
  const now = chargeFor(method, totals.total_kobo);
  if (totals.total_kobo !== order.t || now.amount_minor !== order.charge.amount_minor || now.currency !== order.charge.currency) return res.redirect(303, '/checkout?payment=changed');
  writeCookie(res, 'order', { ...order, s: 'paid' }, HOUR * 24);
  clearCookie(res, 'cart');
  return res.redirect(303, '/order/complete');
});
