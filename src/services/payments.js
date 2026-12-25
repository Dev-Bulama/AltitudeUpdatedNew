// Which ways to pay are offered, and what each will charge.
import { z } from 'zod';
import { db } from '../db/connection.js';
import { moneyIn } from '../lib/format.js';
import { decrypt } from '../lib/secrets.js';
import { store } from '../lib/store.js';

export const PAYPAL_CURRENCIES = { USD: 'US dollars', GBP: 'British pounds', EUR: 'Euros' };

const Preview = z.object({ paystack: z.object({ is_enabled: z.boolean() }), paypal: z.object({ is_enabled: z.boolean(), currency: z.enum(Object.keys(PAYPAL_CURRENCIES)), rate_kobo: z.number().int().positive() }) });

/**
 * All methods with the admin's choices applied. `preview` is only for the
 * design preview: with a database, a browser can never change what is offered.
 */
export const listPaymentMethods = async (preview = null) => { const choices = db ? null : Preview.safeParse(preview).data; return store.paymentMethods.map((m) => ({ ...m, ...choices?.[m.id] })); };
export const getPaymentMethods = async (preview) => (await listPaymentMethods(preview)).filter((m) => m.is_enabled && (!db || keyStatus(m.id).ready)); // never offer one that cannot work

/** What a method charges, in the smallest unit of its currency. Rounds up. */
export function chargeFor(method, total_kobo) {
  if (method.currency === 'NGN') return { currency: 'NGN', amount_minor: total_kobo };
  return { currency: method.currency, amount_minor: Math.ceil((total_kobo * 100) / method.rate_kobo) };
}

/** What PayPal would ask for this amount, or null when it is off or in naira. */
export function foreignPrice(kobo) {
  const m = store.paymentMethods.find((x) => x.id === 'paypal'); if (!m?.is_enabled || m.currency === 'NGN' || !kobo) return null;
  return moneyIn(chargeFor(m, kobo).amount_minor, m.currency);
}
/** Staff may type a price as $9.99. It is kept in naira, at the saved rate. */
export function fromDollars(typed) {
  const [, n] = /^\s*(?:US)?\$\s*(\d{1,6}(?:\.\d{1,2})?)\s*$/i.exec(typed ?? '') || [], m = store.paymentMethods.find((x) => x.id === 'paypal'); if (!n || m?.currency !== 'USD') return typed;
  return (Math.floor((Math.round(Number(n) * 100) * m.rate_kobo) / 100) / 100).toFixed(2);
}

const env = process.env;
// Keys from the hosting settings win over keys saved in admin.
export const KEY_FIELDS = {
  paystack: [['public_key', 'PAYSTACK_PUBLIC_KEY', false], ['secret_key', 'PAYSTACK_SECRET_KEY', true]],
  paypal: [['mode', 'PAYPAL_MODE', false], ['client_id', 'PAYPAL_CLIENT_ID', false], ['client_secret', 'PAYPAL_CLIENT_SECRET', true], ['webhook_id', 'PAYPAL_WEBHOOK_ID', false]],
};
/** The keys in use. For server code that talks to a payment company only. */
export function paymentKeys(id) {
  const saved = store.groups.payment_keys?.[id] || {}, fromEnv = KEY_FIELDS[id].some(([name, v]) => name !== 'mode' && env[v]);
  return Object.fromEntries(KEY_FIELDS[id].map(([name, v, secret]) => { let value = fromEnv ? env[v] : saved[name]; if (!fromEnv && secret && value) try { value = decrypt(value); } catch { value = ''; } return [name, value || (name === 'mode' ? 'sandbox' : '')]; }));
}
/** What the settings screen may show: never a secret, only its last four. */
export function keyStatus(id) {
  const keys = paymentKeys(id), needed = KEY_FIELDS[id].filter(([n]) => !['mode', 'webhook_id'].includes(n)); // without a webhook, the return page and the cron job still ask PayPal
  const live = id === 'paystack' ? /^sk_live_/.test(keys.secret_key) : keys.mode === 'live';
  return { from_env: KEY_FIELDS[id].some(([name, v]) => name !== 'mode' && env[v]), ready: needed.every(([n]) => keys[n]), live, shown: Object.fromEntries(KEY_FIELDS[id].map(([n, , secret]) => [n, secret ? (keys[n] ? `ends in ${keys[n].slice(-4)}` : '') : keys[n]])) };
}
