// Which ways to pay are offered, and what each will charge.
import { z } from 'zod';
import { paymentMethods } from '../data/demo/commerce.js';

export const PAYPAL_CURRENCIES = { USD: 'US dollars', GBP: 'British pounds', EUR: 'Euros' };

const Preview = z.object({ paystack: z.object({ is_enabled: z.boolean() }), paypal: z.object({ is_enabled: z.boolean(), currency: z.enum(Object.keys(PAYPAL_CURRENCIES)), rate_kobo: z.number().int().positive() }) });

/**
 * All methods with the admin's choices applied. `preview` is the Phase 1
 * stand-in for the settings table: choices live in the reviewer's own browser.
 * Phase 2 reads the table and drops the argument.
 */
export const listPaymentMethods = async (preview = null) => { const choices = Preview.safeParse(preview).data; return paymentMethods.map((m) => ({ ...m, ...choices?.[m.id] })); };
export const getPaymentMethods = async (preview) => (await listPaymentMethods(preview)).filter((m) => m.is_enabled);

/** What a method charges, in the smallest unit of its currency. Rounds up. */
export function chargeFor(method, total_kobo) {
  if (method.currency === 'NGN') return { currency: 'NGN', amount_minor: total_kobo };
  return { currency: method.currency, amount_minor: Math.ceil((total_kobo * 100) / method.rate_kobo) };
}
