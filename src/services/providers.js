// The payment companies, behind one shape. Each can: `start` a payment and
// give the address to send the customer to, `check` what really happened,
// `read` a webhook after proving who sent it, and `refund`. To add another
// company, add another object like these and its keys in payments.js.
import crypto from 'node:crypto';
import { paymentKeys } from './payments.js';

/** Replaced in tests. */
export const net = { fetch: (...a) => fetch(...a) };
export class ProviderError extends Error { constructor(message, { sure = false, code = '' } = {}) { super(message); this.sure = sure; this.code = code; } }
/** `sure` means the company answered and refused, so nothing happened there. */
async function call(url, { method = 'GET', headers = {}, body } = {}) {
  let res, data;
  try { res = await net.fetch(url, { method, headers: { Accept: 'application/json', ...headers }, body, signal: AbortSignal.timeout(20_000) }); data = await res.json().catch(() => ({})); } catch (err) { throw new ProviderError(`No answer: ${err.name}`); }
  if (!res.ok) throw new ProviderError(`Refused with ${res.status}: ${String(data.message || data.error_description || data.name || '').slice(0, 160)}`, { sure: res.status < 500 && res.status !== 408 && res.status !== 429, code: data.details?.[0]?.issue || '' });
  return data;
}
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const PS = 'https://api.paystack.co', psHead = () => ({ Authorization: `Bearer ${paymentKeys('paystack').secret_key}`, 'Content-Type': 'application/json' });
const paystack = {
  /** Fails when the keys are wrong. Moves nothing. */
  async ping() { await call(`${PS}/balance`, { headers: psHead() }); },
  async start({ reference, email, currency, amount_minor, number, back, cancel }) {
    const { data } = await call(`${PS}/transaction/initialize`, { method: 'POST', headers: psHead(), body: JSON.stringify({ email, amount: amount_minor, currency, reference, callback_url: back, metadata: { order_number: number, cancel_action: cancel } }) });
    return { url: data.authorization_url, provider_id: null };
  },
  async check({ reference }) {
    let data; try { ({ data } = await call(`${PS}/transaction/verify/${encodeURIComponent(reference)}`, { headers: psHead() })); } catch (err) { if (err.sure) return { status: 'pending' }; throw err; } // not started there yet
    const status = data.status === 'success' ? 'paid' : ['failed', 'reversed'].includes(data.status) ? 'failed' : 'pending';
    return { status, reference: data.reference, currency: data.currency, amount_minor: data.amount, capture_id: String(data.id) };
  },
  async read(raw, headers) {
    const secret = paymentKeys('paystack').secret_key; if (!secret || !safeEqual(crypto.createHmac('sha512', secret).update(raw).digest('hex'), headers['x-paystack-signature'] || '')) return null;
    const { event, data = {} } = JSON.parse(raw);
    const refund = event?.startsWith('refund.') ? { status: { 'refund.processed': 'done', 'refund.failed': 'failed' }[event] || 'sent', provider_id: String(data.id ?? data.refund_reference ?? ''), amount_minor: Number(data.amount) } : null;
    return { event_id: `${event}:${data.id ?? data.reference ?? data.transaction_reference}`, kind: String(event), reference: data.reference || data.transaction_reference || data.transaction?.reference || null, refund };
  },
  async refund({ payment, amount_minor, reason }) {
    const { data } = await call(`${PS}/refund`, { method: 'POST', headers: psHead(), body: JSON.stringify({ transaction: payment.reference, amount: amount_minor, currency: payment.currency, merchant_note: reason }) });
    return { provider_id: String(data.id ?? ''), status: data.status === 'processed' ? 'done' : 'sent' };
  },
};

const ppBase = () => (paymentKeys('paypal').mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
const amount = (currency, minor) => ({ currency_code: currency, value: (Number(minor) / 100).toFixed(2) });
async function signIn() {
  const k = paymentKeys('paypal');
  return (await call(`${ppBase()}/v1/oauth2/token`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${k.client_id}:${k.client_secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' })).access_token;
}
async function pp(path, { method = 'GET', body, once } = {}) {
  const access_token = await signIn();
  return call(ppBase() + path, { method, headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(once ? { 'PayPal-Request-Id': once } : {}) }, body: body && JSON.stringify(body) });
}
const paypal = {
  async ping() { await signIn(); },
  async start({ reference, currency, amount_minor, number, back, cancel, shop }) {
    const o = await pp('/v2/checkout/orders', { method: 'POST', once: reference, body: { intent: 'CAPTURE', purchase_units: [{ custom_id: reference, invoice_id: reference, description: `Order ${number}`, amount: amount(currency, amount_minor) }], payment_source: { paypal: { experience_context: { brand_name: shop, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', return_url: back, cancel_url: cancel } } } } });
    return { url: o.links.find((l) => ['payer-action', 'approve'].includes(l.rel)).href, provider_id: o.id };
  },
  async check({ provider_id, reference }) {
    if (!provider_id) return { status: 'pending' };
    const path = `/v2/checkout/orders/${encodeURIComponent(provider_id)}`; let o = await pp(path);
    // Approved means the customer agreed. The money moves only when we capture.
    if (o.status === 'APPROVED') try { o = await pp(`${path}/capture`, { method: 'POST', once: `${reference}-capture`, body: {} }); } catch (err) { if (!err.sure) throw err; if (err.code === 'INSTRUMENT_DECLINED') return { status: 'failed' }; o = await pp(path); }
    const unit = o.purchase_units?.[0], c = unit?.payments?.captures?.[0]; if (!c) return { status: o.status === 'VOIDED' ? 'failed' : 'pending' };
    return { status: c.status === 'COMPLETED' || c.status === 'REFUNDED' || c.status === 'PARTIALLY_REFUNDED' ? 'paid' : ['DECLINED', 'FAILED'].includes(c.status) ? 'failed' : 'pending', reference: c.custom_id || unit.custom_id, currency: c.amount.currency_code, amount_minor: Math.round(Number(c.amount.value) * 100), capture_id: c.id };
  },
  async read(raw, headers) {
    const { webhook_id } = paymentKeys('paypal'), h = (n) => headers[`paypal-${n}`]; if (!webhook_id || !h('transmission-sig')) return null;
    let event; try { event = JSON.parse(raw); } catch { return null; }
    const { verification_status } = await pp('/v1/notifications/verify-webhook-signature', { method: 'POST', body: { auth_algo: h('auth-algo'), cert_url: h('cert-url'), transmission_id: h('transmission-id'), transmission_sig: h('transmission-sig'), transmission_time: h('transmission-time'), webhook_id, webhook_event: event } });
    if (verification_status !== 'SUCCESS') return null;
    const r = event.resource || {}, refund = event.event_type === 'PAYMENT.CAPTURE.REFUNDED' ? { status: 'done', provider_id: String(r.id), amount_minor: Math.round(Number(r.amount?.value) * 100) } : null;
    return { event_id: String(event.id), kind: String(event.event_type), reference: r.custom_id || r.purchase_units?.[0]?.custom_id || null, refund };
  },
  async refund({ payment, refund_id, amount_minor, reason }) {
    const r = await pp(`/v2/payments/captures/${encodeURIComponent(payment.capture_id)}/refund`, { method: 'POST', once: `refund-${refund_id}`, body: { amount: amount(payment.currency, amount_minor), note_to_payer: reason.slice(0, 250) || undefined } });
    return { provider_id: String(r.id), status: r.status === 'COMPLETED' ? 'done' : 'sent' };
  },
};
export const providers = { paystack, paypal };
/** Do the saved keys work? { ok, note }, in words staff can act on. */
export async function testKeys(id) {
  const name = id === 'paypal' ? 'PayPal' : 'Paystack', { mode } = paymentKeys(id);
  try { await providers[id].ping(); return { ok: true, note: `${name} accepted these keys.` }; } catch (err) {
    if (!err.sure) return { ok: false, note: `${name} did not answer. Try the test again in a minute.` };
    return { ok: false, note: `${name} refused these keys. ${id === 'paypal' ? `They must come from the ${mode === 'live' ? 'Live' : 'Sandbox'} tab of your app, because the mode is set to ${mode === 'live' ? 'Live' : 'Test'}.` : 'Copy them again from your Paystack account.'}` };
  }
}
