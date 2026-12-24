import { Router } from 'express';
import { z } from 'zod';
import { clearCookie, readCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import { parseCart, priceCart } from '../services/cart.js';
import { COUNTRIES, NIGERIAN_STATES } from '../services/delivery.js';
import { newOrderNumber } from '../services/orders.js';
import { chargeFor, getPaymentMethods } from '../services/payments.js';
import { readCart } from './cart.js';

export const checkout = Router();
const need = (max, message) => z.string().trim().min(1, message).max(max, `Keep this under ${max} characters.`);
const optional = (max) => z.string().trim().max(max, `Keep this under ${max} characters.`).default('');
const Contact = z.object({ name: need(80, 'Enter your name.'), email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter an email address like name@example.com.')) });
const Address = z.object({
  recipient: need(80, 'Enter the name of the person receiving the parcel.'),
  phone: z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, 'Enter a phone number the courier can call.'),
  country: z.enum(Object.keys(COUNTRIES), 'Choose a country.'), state: need(60, 'Choose or enter a state.'),
  city: need(60, 'Enter a city or town.'), lga: optional(60), address: need(120, 'Enter the street address.'), landmark: optional(100), note: optional(160),
}).superRefine((v, ctx) => {
  if (v.country !== 'NG') return;
  if (!NIGERIAN_STATES.includes(v.state)) ctx.addIssue({ code: 'custom', path: ['state'], message: 'Choose a state.' });
  if (!v.lga) ctx.addIssue({ code: 'custom', path: ['lga'], message: 'Enter the local government area.' });
});
const FIELDS = ['name', 'email', 'recipient', 'phone', 'country', 'state', 'city', 'lga', 'address', 'landmark', 'note', 'method', 'payment', 'offers'];
const HOUR = 3600;

/** Only known fields, only strings, all bounded. */
const readValues = (body) => ({ ...Object.fromEntries(FIELDS.map((k) => [k, typeof body[k] === 'string' ? body[k].slice(0, 300) : ''])), country: Object.hasOwn(COUNTRIES, body.country || '') ? body.country : 'NG' });
const previewSettings = (req) => readCookie(req, 'pay_preview');

async function show(req, res, values, { status = 200, errors = {}, notice = '' } = {}) {
  const totals = await priceCart(readCart(req), values);
  if (!totals.lines.length || totals.has_problem) return res.redirect(303, '/cart');
  const methods = (await getPaymentMethods(previewSettings(req))).map((m) => ({ ...m, charge: chargeFor(m, totals.total_kobo) }));
  return res.status(status).page('pages/checkout', { title: 'Checkout', noindex: true, totals, values, errors, notice, methods, chosen: methods.find((m) => m.id === values.payment) || methods[0], countries: COUNTRIES, states: NIGERIAN_STATES });
}

const NOTICES = { declined: 'The payment did not go through, and you have not been charged. Try again, or choose another way to pay.', cancelled: 'You left before paying. Nothing was charged, and your details are still here.', changed: 'The price of something in your cart changed while you were paying. You have not been charged. Check the new total below.' };
checkout.get('/checkout', async (req, res) => {
  const saved = readCookie(req, 'order'), pending = saved?.s === 'pending' ? saved : null;
  const values = readValues({ ...pending?.d, method: pending?.m, payment: pending?.p });
  await show(req, res, values, { notice: NOTICES[req.query.payment] || '' });
});

checkout.post('/checkout', form, async (req, res) => {
  const values = readValues(req.body);
  if (req.body.action === 'update') return show(req, res, values); // address or choice changed
  const cart = readCart(req), totals = await priceCart(cart, values);
  if (!totals.lines.length || totals.has_problem) return res.redirect(303, '/cart');
  const errors = {}, contact = Contact.safeParse(values), address = totals.has_physical ? Address.safeParse(values) : null;
  if (!contact.success) Object.assign(errors, fieldErrors(contact.error));
  if (address && !address.success) Object.assign(errors, fieldErrors(address.error));
  if (address?.success && totals.delivery?.id !== values.method) errors.method = 'Choose a delivery method.';
  const method = (await getPaymentMethods(previewSettings(req))).find((m) => m.id === values.payment);
  if (!method) errors.payment = 'Choose how you would like to pay.';
  if (Object.keys(errors).length) return show(req, res, values, { status: 422, errors });
  const order = { n: newOrderNumber(), s: 'pending', at: new Date().toISOString(), cart, d: { ...contact.data, ...address?.data, offers: values.offers === '1' ? '1' : '' }, m: totals.delivery?.id || '', p: method.id, t: totals.total_kobo, charge: chargeFor(method, totals.total_kobo) };
  if (!writeCookie(res, 'order', order, HOUR)) return show(req, res, values, { status: 422, errors: { note: 'Your notes are too long for us to keep. Shorten the delivery note or gift message.' } });
  return res.redirect(303, '/checkout/pay');
});

// Stands in for the payment company's own page. Phase 4 replaces it with a
// redirect to Paystack or PayPal, then checks status, amount, currency and
// reference with them before anything is marked paid.
const pending = async (req) => {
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
