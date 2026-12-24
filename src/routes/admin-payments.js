import { Router } from 'express';
import { z } from 'zod';
import { clearCookie, readCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import { chargeFor, listPaymentMethods, PAYPAL_CURRENCIES } from '../services/payments.js';

// Design preview of Settings > Payments. There are no accounts yet, so:
// - key fields are switched off and are never read here;
// - choices are kept in the reviewer's own browser and change only what they see.
// Phase 2 puts this behind the Super Admin permission before anything is stored.
export const adminPayments = Router();
const Settings = z.object({
  paystack: z.boolean(), paypal: z.boolean(), currency: z.enum(Object.keys(PAYPAL_CURRENCIES), 'Choose a currency.'),
  rate: z.coerce.number('Enter a number, such as 1500.').min(1, 'Enter how many naira equal one unit.').max(1_000_000, 'That rate looks too high.'),
}).refine((v) => v.paystack || v.paypal, { path: ['paystack'], message: 'Leave at least one way to pay switched on.' });

const page = async (req, res, data = {}) => {
  const [paystack, paypal] = await listPaymentMethods(data.preview ?? readCookie(req, 'pay_preview'));
  await res.page('pages/admin-payments', { layout: 'admin', title: 'Payments', noindex: true, currencies: PAYPAL_CURRENCIES, errors: {}, saved: false, values: { paystack: paystack.is_enabled, paypal: paypal.is_enabled, currency: paypal.currency, rate: String(paypal.rate_kobo / 100) }, examples: [6_500, 15_000, 25_000].map((n) => ({ kobo: n * 100, charge: chargeFor(paypal, n * 100) })), ...data });
};
adminPayments.get('/admin/settings/payments', (req, res) => page(req, res, { saved: req.query.saved === '1' }));
adminPayments.post('/admin/settings/payments', form, async (req, res) => {
  if (req.body.action === 'reset') { clearCookie(res, 'pay_preview'); return res.redirect(303, '/admin/settings/payments'); }
  const values = { paystack: req.body.paystack === '1', paypal: req.body.paypal === '1', currency: String(req.body.currency || ''), rate: String(req.body.rate || '').slice(0, 12) };
  const parsed = Settings.safeParse(values);
  if (!parsed.success) { res.status(422); return page(req, res, { values, errors: fieldErrors(parsed.error) }); }
  writeCookie(res, 'pay_preview', { paystack: { is_enabled: parsed.data.paystack }, paypal: { is_enabled: parsed.data.paypal, currency: parsed.data.currency, rate_kobo: Math.round(parsed.data.rate * 100) } }, 86400 * 7);
  return res.redirect(303, '/admin/settings/payments?saved=1');
});
