import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { clearCookie, readCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import { canEncrypt, encrypt } from '../lib/secrets.js';
import { audit } from '../services/audit.js';
import { confirmPassword } from '../services/auth.js';
import { saveGroup } from '../services/editor.js';
import { testKeys } from '../services/providers.js';
import { chargeFor, KEY_FIELDS, keyStatus, listPaymentMethods, PAYPAL_CURRENCIES } from '../services/payments.js';

// Settings > Payments, for Super Admins (checked before this router runs).
// With no database it is a preview: choices stay in the browser, keys are off.
export const adminPayments = Router();
const Settings = z.object({
  paystack: z.boolean(), paypal: z.boolean(), currency: z.enum(Object.keys(PAYPAL_CURRENCIES), 'Choose a currency.'),
  rate: z.coerce.number('Enter a number, such as 1500.').min(1, 'Enter how many naira equal one unit.').max(1_000_000, 'That rate looks too high.'),
}).refine((v) => v.paystack || v.paypal, { path: ['paystack'], message: 'Leave at least one way to pay switched on.' });
const key = (re, message) => z.string().trim().max(300).default('').refine((v) => !v || re.test(v), message);
const Keys = {
  paystack: z.object({ public_key: key(/^pk_(test|live)_\w{10,}$/, 'A public key starts with pk_test_ or pk_live_.'), secret_key: key(/^sk_(test|live)_\w{10,}$/, 'A secret key starts with sk_test_ or sk_live_.') }).refine((v) => !v.public_key || !v.secret_key || v.public_key.slice(3, 7) === v.secret_key.slice(3, 7), { path: ['secret_key'], message: 'Use two test keys or two live keys, not one of each.' }),
  paypal: z.object({ mode: z.enum(['sandbox', 'live']).default('sandbox'), client_id: key(/^[\w-]{20,}$/, 'That does not look like a PayPal client ID.'), client_secret: key(/^[\w-]{20,}$/, 'That does not look like a PayPal client secret.'), webhook_id: key(/^[\w-]{8,}$/, 'That does not look like a webhook ID.') }),
};

const page = async (req, res, data = {}) => {
  const [paystack, paypal] = await listPaymentMethods(data.preview ?? readCookie(req, 'pay_preview'));
  await res.page('pages/admin-payments', { layout: 'admin', title: 'Payments', noindex: true, currencies: PAYPAL_CURRENCIES, errors: {}, saved: false, tested: null, canEncrypt, status: { paystack: keyStatus('paystack'), paypal: keyStatus('paypal') }, values: { paystack: paystack.is_enabled, paypal: paypal.is_enabled, currency: paypal.currency, rate: String(paypal.rate_kobo / 100) }, examples: [6_500, 15_000, 25_000].map((n) => ({ kobo: n * 100, charge: chargeFor(paypal, n * 100) })), ...data });
};
adminPayments.get('/admin/settings/payments', async (req, res) => { const id = db && Object.hasOwn(Keys, req.query.tested || '') && keyStatus(req.query.tested).ready ? req.query.tested : null; return page(req, res, { saved: req.query.saved === '1', tested: id && await testKeys(id) }); });
// Keys need the password again, are encrypted before they are stored, and are
// never sent back to a browser.
adminPayments.post('/admin/settings/payments/keys', form, async (req, res, next) => {
  const id = req.body.method; if (!db || !Object.hasOwn(Keys, id || '')) return next();
  const viewer = res.locals.viewer, fail = (errors) => page(req, res.status(422), { errors });
  if (!canEncrypt) return fail({ [id]: 'Add an ENCRYPTION_KEY in the hosting settings first.' });
  if (keyStatus(id).from_env) return fail({ [id]: 'These keys come from the hosting settings. Change them there.' });
  const parsed = Keys[id].safeParse(req.body); if (!parsed.success) return fail(fieldErrors(parsed.error));
  if (!(await confirmPassword(req, viewer, req.body.current))) return fail({ [`current-${id}`]: 'That is not your current password.' });
  const clear = req.body.action === 'clear', given = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v));
  await saveGroup(req, 'payment_keys', (all) => { if (clear) delete all[id]; else all[id] = { ...all[id], ...Object.fromEntries(KEY_FIELDS[id].filter(([n]) => given[n]).map(([n, , secret]) => [n, secret ? encrypt(given[n]) : given[n]])) }; return all; }, { quiet: true, label: `${id === 'paypal' ? 'PayPal' : 'Paystack'} keys` });
  if (!clear) await audit(req, 'Changed payment keys', `${id}: ${Object.keys(given).join(', ')}`); return res.redirect(303, `/admin/settings/payments?saved=1${clear ? '' : `&tested=${id}`}`);
});
adminPayments.post('/admin/settings/payments', form, async (req, res) => {
  if (!db && req.body.action === 'reset') { clearCookie(res, 'pay_preview'); return res.redirect(303, '/admin/settings/payments'); }
  const values = { paystack: req.body.paystack === '1', paypal: req.body.paypal === '1', currency: String(req.body.currency || ''), rate: String(req.body.rate || '').slice(0, 12) };
  const parsed = Settings.safeParse(values);
  if (!parsed.success) { res.status(422); return page(req, res, { values, errors: fieldErrors(parsed.error) }); }
  const v = parsed.data, choices = { paystack: { is_enabled: v.paystack }, paypal: { is_enabled: v.paypal, currency: v.currency, rate_kobo: Math.round(v.rate * 100) } };
  if (db) await saveGroup(req, 'payment_methods', (list) => list.map((m) => ({ ...m, ...choices[m.id] })), { label: 'Ways to pay' });
  else writeCookie(res, 'pay_preview', choices, 86400 * 7);
  return res.redirect(303, '/admin/settings/payments?saved=1');
});
