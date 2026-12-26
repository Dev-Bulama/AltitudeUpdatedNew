import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { examplePrices } from './fixtures.js';
import { app } from '../src/app.js';
import { pack } from '../src/lib/cookies.js';
import { emptyCart, parseCart, priceCart } from '../src/services/cart.js';
import { COUNTRIES, getDeliveryOptions, NIGERIAN_STATES, workingDays } from '../src/services/delivery.js';
import { moneyIn } from '../src/lib/format.js';
import { chargeFor, foreignPrice, fromDollars } from '../src/services/payments.js';

await examplePrices();
const cartOf = (i, c = '') => ({ i, c, g: null });
const contact = { name: 'Demo Reader', email: 'reader@example.com' };
const address = { recipient: 'Demo Reader', phone: '0800 000 0000', country: 'NG', state: 'Lagos', city: 'Ikeja', lga: 'Ikeja', address: '1 Example Street', method: 'lagos-standard' };
const buyer = (cart) => {
  const agent = request.agent(app);
  if (cart) agent.jar.setCookies([`cart=${pack(cart)}; Path=/`]);
  return { get: (u) => agent.get(u), post: (u, body) => agent.post(u).type('form').send(body) };
};
const pay = async (b, details) => { expect((await b.post('/checkout', { action: 'pay', ...details })).headers.location).toBe('/checkout/pay'); return b.post('/checkout/pay', { result: 'paid' }); };

describe('cart', () => {
  it('adds, changes and removes, taking prices from the shop only', async () => {
    const b = buyer();
    expect((await b.post('/cart/add', { book: 'no-excuses-no-miracles', format: 'physical', price_kobo: 1, qty: 1 })).headers.location).toBe('/cart');
    expect((await b.get('/cart')).text).toContain('₦15,000');
    await b.post('/cart/update', { key: '13-physical', qty: '3' });
    expect((await b.get('/cart')).text).toContain('Cart, 3 items');
    await b.post('/cart/update', { key: '13-physical', qty: '3', set: '0' });
    expect((await b.get('/cart')).text).toContain('Your cart is empty');
  });
  it('refuses sold-out books, unknown books and too many copies', async () => {
    expect((await buyer().post('/cart/add', { book: 'maps-my-mother-folded', format: 'physical' })).status).toBe(409);
    expect((await buyer().post('/cart/add', { book: 'nope', format: 'ebook' })).status).toBe(404);
    // Print and Complete Edition draw on the same four printed copies.
    expect((await priceCart(cartOf([[7, 'physical', 3], [7, 'complete', 2]]))).has_problem).toBe(true);
    expect((await buyer(cartOf([[7, 'physical', 5]])).get('/checkout')).headers.location).toBe('/cart');
  });
  it('ignores damaged cookies', async () => {
    for (const v of ['x', pack({ i: 'no' }), pack({ i: [[1, 'constructor', 1]] }), pack({ i: [[1, 'ebook', -4]] }), pack(null)]) for (const u of ['/cart', '/checkout', '/checkout/pay', '/order/complete']) expect((await request(app).get(u).set('Cookie', `cart=${v}; order=${v}; pay_preview=${v}`)).status, u).toBeLessThan(500);
    expect((await request(app).get('/order/complete').set('Cookie', `order=${pack({ s: 'paid', cart: cartOf([[1, 'physical', 1]]) })}`)).status).toBe(404);
    expect(parseCart({ i: [[1, 'ebook', 1e9]] })).toEqual(emptyCart());
  });
  it('applies codes and quantity discounts, never both', async () => {
    expect((await priceCart(cartOf([[13, 'physical', 1]], 'WELCOME10'))).discount_kobo).toBe(150000);
    expect((await priceCart(cartOf([[13, 'physical', 1]], 'SHELF2000'))).coupon.is_valid).toBe(false);
    expect((await priceCart(cartOf([[13, 'physical', 1]], 'HARMATTAN'), { now: new Date('2026-12-20') })).coupon.message).toContain('expired');
    const bulk = await priceCart(cartOf([[13, 'physical', 10]], 'WELCOME10'));
    expect(bulk.tier.percent).toBe(10); expect(bulk.coupon.is_valid).toBe(false); expect(bulk.goods_kobo).toBe(13500000);
  });
  it('swaps three formats for one Complete Edition', async () => {
    const b = buyer(cartOf([[13, 'physical', 1], [13, 'ebook', 1], [13, 'audiobook', 1]]));
    expect((await b.get('/cart')).text).toContain('₦6,000 less');
    await b.post('/cart/upgrade', { book: '13' });
    const { text } = await b.get('/cart'); expect(text).toContain('₦25,000'); expect(text).toContain('Cart, 1 item"');
  });
});

describe('delivery', () => {
  it('covers all 36 states, the capital and every listed country', async () => {
    expect(new Set(NIGERIAN_STATES).size).toBe(37);
    for (const state of NIGERIAN_STATES) expect((await getDeliveryOptions({ country: 'NG', state, weight_g: 500, goods_kobo: 1 })).length, state).toBeGreaterThan(0);
    for (const country of Object.keys(COUNTRIES)) if (country !== 'NG') expect((await getDeliveryOptions({ country, state: '', weight_g: 500, goods_kobo: 1 })).length).toBeGreaterThan(0);
    expect(await getDeliveryOptions({ country: 'constructor', state: '', weight_g: 1, goods_kobo: 1 })).toEqual([]);
  });
  it('charges by weight, never ships free however large the order, and skips weekends', async () => {
    const price = async (weight_g, goods_kobo) => (await getDeliveryOptions({ country: 'NG', state: 'Lagos', weight_g, goods_kobo })).find((o) => o.id === 'lagos-standard').price_kobo;
    expect(await price(1000, 1)).toBe(250000); expect(await price(1001, 1)).toBe(300000); expect(await price(5000, 5000000)).toBe(450000);
    expect(workingDays(new Date('2026-12-18T10:00:00Z'), 1)).toBe('2026-12-21'); expect(workingDays(new Date('2026-12-24T10:00:00Z'), 1)).toBe('2026-12-28');
  });
});

describe('checkout', () => {
  it('asks digital buyers for no address, and charges no delivery', async () => {
    const b = buyer(cartOf([[13, 'ebook', 1]])), { text } = await b.get('/checkout');
    expect(text).not.toContain('Street address'); expect(text).not.toContain('Delivery method');
    expect((await pay(b, { ...contact, payment: 'paystack' })).headers.location).toBe('/order/complete');
    const done = (await b.get('/order/complete')).text;
    expect(done).toContain('data-autostart'); expect(done).not.toContain('What we are shipping');
    expect((await b.get('/cart')).text).toContain('Your cart is empty');
  });
  it('makes print buyers give an address, and says what is missing', async () => {
    const b = buyer(cartOf([[13, 'physical', 1]])), res = await b.post('/checkout', { action: 'pay', ...contact, payment: 'paystack' });
    expect(res.status).toBe(422); for (const m of ['Enter the street address', 'Choose a state', 'local government area', 'phone number the courier']) expect(res.text).toContain(m);
    await pay(b, { ...contact, ...address, payment: 'paystack' });
    const done = (await b.get('/order/complete')).text;
    expect(done).toContain('₦17,500'); expect(done).toContain('What we are shipping'); expect(done).not.toContain('data-autostart');
  });
  it('releases the digital part of a mixed order and ships the rest', async () => {
    const b = buyer(cartOf([[13, 'complete', 1]])); await pay(b, { ...contact, ...address, payment: 'paypal' });
    const done = (await b.get('/order/complete')).text; expect(done).toContain('data-autostart'); expect(done).toContain('data-chapters'); expect(done).toContain('What we are shipping');
  });
  it('stops if the amount changed during payment', async () => {
    const b = buyer(cartOf([[13, 'ebook', 1]])); await b.post('/checkout', { action: 'pay', ...contact, payment: 'paypal' });
    await b.post('/admin/settings/payments', { paystack: '1', paypal: '1', currency: 'USD', rate: '1000' });
    expect((await b.post('/checkout/pay', { result: 'paid' })).headers.location).toBe('/checkout?payment=changed');
    expect((await b.get('/order/complete')).status).toBe(404);
  });
  it('keeps the cart and details when payment fails', async () => {
    const b = buyer(cartOf([[13, 'ebook', 1]])); await b.post('/checkout', { action: 'pay', ...contact, payment: 'paystack' });
    const back = await b.post('/checkout/pay', { result: 'declined' }), { text } = await b.get(back.headers.location);
    expect(text).toContain('you have not been charged'); expect(text).toContain('value="reader@example.com"');
  });
  it('refuses forms sent from another site', async () => {
    for (const u of ['/cart/add', '/checkout', '/admin/settings/payments']) expect((await request(app).post(u).set('Sec-Fetch-Site', 'cross-site').type('form').send({ book: 'x' })).status).toBe(403);
  });
});

describe('PayPal and payment settings', () => {
  it('converts naira without losing a kobo to rounding', () => {
    const m = { currency: 'USD', rate_kobo: 150000 };
    expect(chargeFor(m, 1500000)).toEqual({ currency: 'USD', amount_minor: 1000 });
    expect(chargeFor(m, 1500001).amount_minor).toBe(1001);
    expect(chargeFor({ currency: 'NGN' }, 1500000)).toEqual({ currency: 'NGN', amount_minor: 1500000 });
  });
  it('shows the exact dollar price beside naira, and takes a price typed in dollars', async () => {
    for (const typed of ['$9.99', 'US$10', '$ 0.01', '$123.45', '$1999.99']) { const kobo = Math.round(Number(fromDollars(typed)) * 100); expect(foreignPrice(kobo), typed).toBe(moneyIn(Math.round(Number(typed.replace(/[^\d.]/g, '')) * 100), 'USD')); }
    expect(fromDollars('15,000')).toBe('15,000'); expect(fromDollars('$abc')).toBe('$abc');
    expect((await request(app).get('/books/no-excuses-no-miracles')).text).toContain('or US$10.00 with PayPal'); const b = buyer(cartOf([[13, 'physical', 2]])); expect((await b.get('/cart')).text).toContain('US$20.00');
  });
  it('lets admin switch PayPal off, and change its currency and rate', async () => {
    const b = buyer(cartOf([[13, 'physical', 1]]));
    expect((await b.get('/checkout')).text).toContain('US$10.00');
    await b.post('/admin/settings/payments', { paystack: '1', paypal: '1', currency: 'GBP', rate: '2000' });
    expect((await b.get('/checkout')).text).toContain('£7.50');
    await b.post('/admin/settings/payments', { paystack: '1', currency: 'GBP', rate: '2000' });
    expect((await b.get('/checkout')).text).not.toContain('value="paypal"');
    expect((await b.post('/checkout', { action: 'pay', ...contact, ...address, payment: 'paypal' })).status).toBe(422);
  });
  it('refuses no payment method at all, a zero rate or an unknown currency', async () => {
    for (const x of [{ currency: 'USD', rate: '1500' }, { paypal: '1', currency: 'USD', rate: '0' }, { paypal: '1', currency: 'NGN', rate: '1500' }]) expect((await buyer().post('/admin/settings/payments', x)).status).toBe(422);
  });
  it('never accepts or repeats a key', async () => {
    const res = await buyer().post('/admin/settings/payments', { paystack: '1', paypal: '1', currency: 'USD', rate: 'bad', 'pp-sec': 'do-not-echo' });
    expect(res.text).not.toContain('do-not-echo'); for (const id of ['ps-pub', 'ps-sec', 'pp-id', 'pp-sec', 'pp-hook']) expect(res.text).toMatch(new RegExp(`id="${id}" disabled`));
  });
});

describe('downloads, tracking, codes and bulk', () => {
  it('refuses files to anyone who did not buy them', async () => {
    const b = buyer(cartOf([[13, 'ebook', 1]])); expect((await b.get('/download/no-excuses-no-miracles/epub')).status).toBe(403);
    await pay(b, { ...contact, payment: 'paystack' });
    const ok = await b.get('/download/no-excuses-no-miracles/epub'); expect(ok.status).toBe(200); expect(ok.headers['content-disposition']).toContain('attachment');
    expect((await b.get('/download/no-excuses-no-miracles/mp3')).status).toBe(403); expect((await b.get('/download/salt-roads-north/pdf')).status).toBe(403); expect((await b.get('/download/no-excuses-no-miracles/exe')).status).toBe(404);
  });
  it('shows an order only when number and email both match', async () => {
    expect((await buyer().post('/track', { number: 'aw-10241', email: 'Reader@example.com' })).text).toContain('DEMO-558-204');
    const wrong = (await buyer().post('/track', { number: 'AW-10241', email: 'other@example.com' })), none = await buyer().post('/track', { number: 'AW-1', email: 'reader@example.com' });
    for (const r of [wrong, none]) { expect(r.status).toBe(404); expect(r.text).toContain('No order matches that number and email together'); }
  });
  it('opens a book for an unused code only', async () => {
    const b = buyer(); expect((await b.post('/redeem', { code: 'gift-demo-2026' })).headers.location).toBe('/order/complete');
    expect((await b.get('/order/complete')).text).toContain('Your code worked');
    expect((await b.post('/redeem', { code: 'K7QM-4T2X-9RWA' })).text).toContain('already been used'); expect((await b.post('/redeem', { code: 'x' })).status).toBe(422);
  });
  it('prices bulk orders by tier, and sends large ones to a quote', async () => {
    const book = 'no-excuses-no-miracles', ask = (qty, action = 'price', more = {}) => buyer().post('/bulk-orders', { book, format: 'ebook', qty, action, ...more });
    expect((await ask(50)).text).toContain('Quantity discount, 15%'); expect((await ask(25, 'cart')).headers.location).toBe('/cart');
    const big = await ask(100, 'cart'); expect(big.status).toBe(200); expect(big.text).toContain('ask for a quote');
    expect((await ask(100, 'quote')).status).toBe(422);
    expect((await ask(100, 'quote', { organisation: 'Demo School', contact: 'Demo', email: 'demo@example.com', phone: '08000000000' })).text).toContain('nothing was sent or saved');
  });
});
