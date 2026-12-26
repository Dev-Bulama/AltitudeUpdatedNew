// Buying, against a real database. The payment companies are played by a small
// stand-in that keeps their rules: signatures, captures, refusals, and silence.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { browserFor, emptyDatabase, TEST_DB_NAME } from './database.js';
import { examplePrices } from './fixtures.js';

const PASS = 'a quiet climb upward', SECRET = `sk_test_${'k'.repeat(30)}`;
let app, db, folder, staff, support, settle, sendDue, net, bank, sent, refresh;
const address = { recipient: 'Ada Reader', phone: '08030000000', country: 'NG', state: 'Lagos', city: 'Ikeja', lga: 'Ikeja', address: '1 Test Road', method: 'lagos-standard' };
const signIn = async (email, role) => { const { hashPassword } = await import('../src/lib/secrets.js'); await db('users').insert({ email, name: 'Test Person', role, password_hash: await hashPassword(PASS), verified_at: '2026-01-01 00:00:00' }); const b = browserFor(app); await b.post('/sign-in', { email, password: PASS }); await b.get('/account/emails'); return b; };
const add = async (b, format, qty = 1) => b.post('/cart/add', { book: 'no-excuses-no-miracles', format, qty });
/** Fills a cart and goes to pay. Returns the payment's row. */
async function checkout(b, items, more = {}) {
  for (const [f, q] of items) expect((await add(b, f, q)).status).toBe(303);
  const r = await b.post('/checkout', { name: 'Ada Reader', email: 'ada@example.com', payment: 'paystack', action: 'pay', ...(items.some(([f]) => ['physical', 'complete'].includes(f)) ? address : {}), ...more });
  expect(r.status, /class="error"[^>]*>([^<]*)/.exec(r.text)?.[1]).toBe(303); return db('payments').orderBy('id', 'desc').first();
}
const buy = async (b, items, more) => { const p = await checkout(b, items, more); bank.pay(p); expect((await b.get(`/checkout/return/${p.reference}`)).headers.location).toBe('/order/complete'); return db('orders').where({ id: p.order_id }).first(); };
const hook = (reference, event = 'charge.success', data = {}) => { const raw = JSON.stringify({ event, data: { id: 77, reference, ...data } }); return request(app).post('/webhooks/paystack').set('Content-Type', 'application/json').set('x-paystack-signature', crypto.createHmac('sha512', SECRET).update(raw).digest('hex')).send(raw); };
const stock = async () => (await db('book_formats').where({ book_id: 13, type: 'physical' }).first()).stock;
const order = (id) => db('orders').where({ id }).first();
/** Emails also leave on their own after a change, so wait for those too. */
const mail = async (text) => { for (let i = 0; i < 40; i += 1) { await sendDue(50); if (!(await db('email_queue').where({ status: 'sending' }).first())) break; await new Promise((r) => { setTimeout(r, 25); }); } return sent.filter((m) => `${m.subject} ${m.text}`.toLowerCase().includes(text.toLowerCase())); };

function makeBank() {
  const paid = new Map(), pp = new Map(), calls = [], json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const b = {
    calls, silent: false, refuse: false, pay: (p, over = {}) => paid.set(p.reference, { id: 5000 + p.id, status: 'success', reference: p.reference, currency: p.currency, amount: Number(p.amount_minor), ...over }), approve: (id) => { pp.get(id).status = 'APPROVED'; },
    async fetch(url, { method, headers, body }) {
      calls.push({ url, method, headers, body }); if (b.silent) throw new TypeError('fetch failed');
      const { pathname, host } = new URL(url), data = body?.startsWith('{') ? JSON.parse(body) : null;
      if (host === 'api.paystack.co') {
        if (headers.Authorization !== `Bearer ${SECRET}`) return json({ message: 'Invalid key' }, 401);
        if (pathname === '/transaction/initialize') return json({ data: { authorization_url: `https://checkout.paystack.com/${data.reference}` } });
        if (pathname.startsWith('/transaction/verify/')) { const t = paid.get(pathname.split('/').pop()); return t ? json({ data: t }) : json({ message: 'Transaction reference not found.' }, 400); }
        if (pathname === '/refund') return b.refuse ? json({ message: 'Not enough balance' }, 400) : json({ data: { id: 900 + calls.length, status: 'pending' } });
      }
      if (host === 'api-m.sandbox.paypal.com') {
        if (pathname === '/v1/oauth2/token') return json({ access_token: 't' });
        if (pathname === '/v1/notifications/verify-webhook-signature') return json({ verification_status: data.transmission_sig === 'good' ? 'SUCCESS' : 'FAILURE' });
        if (pathname === '/v2/checkout/orders') { const o = { id: `PP${pp.size + 1}`, status: 'PAYER_ACTION_REQUIRED', purchase_units: data.purchase_units }; pp.set(o.id, o); return json({ ...o, links: [{ rel: 'payer-action', href: `https://www.sandbox.paypal.com/checkoutnow?token=${o.id}` }] }); }
        const [, id, action] = /orders\/(\w+)(\/capture)?$/.exec(pathname) || [], o = pp.get(id);
        if (action) { if (o.status !== 'APPROVED') return json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: o.status === 'COMPLETED' ? 'ORDER_ALREADY_CAPTURED' : 'ORDER_NOT_APPROVED' }] }, 422); o.status = 'COMPLETED'; o.purchase_units[0].payments = { captures: [{ id: `CAP${id}`, status: 'COMPLETED', amount: o.purchase_units[0].amount, custom_id: o.purchase_units[0].custom_id }] }; }
        if (o) return json(o);
        if (pathname.endsWith('/refund')) return json({ id: 'RF1', status: 'COMPLETED' });
      }
      return json({ message: `unexpected ${pathname}` }, 404);
    },
  };
  return b;
}

describe.skipIf(!TEST_DB_NAME)('buying', () => {
  beforeAll(async () => {
    folder = await fs.mkdtemp(path.join(os.tmpdir(), 'aw-sales-'));
    ({ db } = await emptyDatabase('_sales', { STORAGE_PATH: folder, ENCRYPTION_KEY: 'k'.repeat(40), PAYSTACK_PUBLIC_KEY: 'pk_test_x', PAYSTACK_SECRET_KEY: SECRET, PAYPAL_CLIENT_ID: 'client', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_WEBHOOK_ID: 'WH-1' }));
    ({ app } = await import('../src/app.js')); ({ settle } = await import('../src/services/commerce.js')); ({ sendDue } = await import('../src/services/outbox.js')); ({ net } = await import('../src/services/providers.js')); ({ refresh } = await import('../src/lib/store.js'));
    const { mailer } = await import('../src/services/mail.js'); mailer.transport = { sendMail: async (m) => { sent.push(m); } }; sent = []; bank = makeBank(); net.fetch = (...a) => bank.fetch(...a);
    await request(app).get('/'); await fs.mkdir(path.join(folder, 'private'));
    for (const [kind, title, body, mime] of [['epub', 'Ebook', 'EPUB CONTENT', 'application/epub+zip'], ['pdf', 'Ebook', '%PDF-1.7 CONTENT', 'application/pdf'], ['audio', 'Chapter one', `ID3${'a'.repeat(997)}`, 'audio/mpeg'], ['audio', 'Chapter: two', `ID3${'b'.repeat(1997)}`, 'audio/mpeg']]) { const file_key = `${crypto.randomBytes(16).toString('hex')}.${kind === 'audio' ? 'mp3' : kind}`; await (await import('../src/services/storage.js')).save('private', file_key, body); await db('book_files').insert({ book_id: 13, kind, title, file_key, mime, size_bytes: body.length, crc32: kind === 'audio' ? zlib.crc32(body) : null, position: 1 }); }
    await examplePrices(db); staff = await signIn('manager@example.com', 'manager'); support = await signIn('support@example.com', 'support');
  }, 60000);
  beforeEach(async () => { bank.silent = false; bank.refuse = false; await db?.('rate_limits').del(); });
  afterAll(async () => { await new Promise((r) => { setTimeout(r, 200); }); await db?.destroy(); if (folder) await fs.rm(folder, { recursive: true }); });

  it('a digital order asks for no address, opens after payment, and downloads', async () => {
    const b = browserFor(app); await add(b, 'ebook'); expect((await b.get('/checkout')).text).not.toContain('name="recipient"');
    const p = await checkout(b, []); expect((await b.get('/order/complete')).status).toBe(404); expect((await b.get('/files/1')).status).toBe(403);
    expect((await b.get(`/checkout/return/${p.reference}`)).text).toContain('Waiting for your payment'); expect((await order(p.order_id)).status).toBe('pending');
    bank.pay(p); expect((await b.get(`/checkout/return/${p.reference}`)).headers.location).toBe('/order/complete'); const done = (await b.get('/order/complete')).text;
    for (const t of ['data-autostart', 'Download EPUB', 'Download PDF', 'ada@example.com', '₦6,500', 'Paid with Paystack']) expect(done).toContain(t); expect(done).not.toMatch(/This is a preview|undefined|NaN/); expect((await b.get('/cart')).text).toContain('Your cart is empty');
    const f = await b.get('/files/1'); expect(f.status).toBe(200); expect(f.headers['content-disposition']).toContain('No Excuses. No Miracles.epub'); expect((await b.get('/files/3')).status).toBe(403); // bought no audiobook
  });
  it('a mixed order opens the ebook at once and posts the rest', async () => {
    const b = browserFor(app), before = await stock(), o = await buy(b, [['ebook', 1], ['physical', 1]], { ...address, email: 'mixed@example.com' }); expect(o.status).toBe('paid'); expect(await stock()).toBe(before - 1); expect((await b.get('/files/1')).status).toBe(200);
    const page = (await b.get('/order/complete')).text; expect(page).toContain('Download EPUB'); expect(page).toContain('What we are shipping'); await db('book_formats').where({ book_id: 13, type: 'physical' }).update({ stock: before }); await refresh();
  });
  it('a print order needs an address, charges delivery once, and takes one copy', async () => {
    const b = browserFor(app), before = await stock(); await add(b, 'physical'); const bad = await b.post('/checkout', { name: 'A', email: 'ada@example.com', payment: 'paystack', action: 'pay' }); expect(bad.status).toBe(422); expect(await db('orders').where({ name: 'A' }).first()).toBeUndefined();
    const p = await checkout(b, [], address); expect(Number(p.amount_minor)).toBe(1500000 + 250000); expect(await stock()).toBe(before); bank.pay(p); await b.get(`/checkout/return/${p.reference}`); expect(await stock()).toBe(before - 1);
    const page = (await b.get('/order/complete')).text; expect(page).toContain('What we are shipping'); expect(page).toContain('1 Test Road'); expect((await b.get('/files/1')).status).toBe(403);
  });
  it('the same message three times, and the customer, fulfil once', async () => {
    const b = browserFor(app), before = await stock(), p = await checkout(b, [['complete', 1]], address); bank.pay(p);
    const all = await Promise.all([hook(p.reference), hook(p.reference), hook(p.reference), b.get(`/checkout/return/${p.reference}`)]); expect(all.map((r) => r.status)).toEqual([200, 200, 200, 303]);
    expect(await stock()).toBe(before - 1); expect(await db('stock_movements').where({ reason: 'Sold' }).where('reference', (await order(p.order_id)).number)).toHaveLength(1); expect(await db('order_events').where({ order_id: p.order_id })).toHaveLength(1); expect(await db('email_queue').where({ order_id: p.order_id })).toHaveLength(1);
    expect((await db('payment_events').where({ reference: p.reference })).map((e) => e.times_seen)).toEqual([3]); const text = (await b.get('/order/complete')).text; for (const t of ['Download EPUB', 'data-chapters', 'What we are shipping', 'Download all chapters']) expect(text).toContain(t);
  });
  it('refuses a message with a wrong signature, or about a payment nobody made', async () => {
    const p = await checkout(browserFor(app), [['ebook', 1]]); bank.pay(p); const raw = JSON.stringify({ event: 'charge.success', data: { reference: p.reference } });
    for (const sig of ['', 'x'.repeat(128), crypto.createHmac('sha512', 'other').update(raw).digest('hex')]) expect((await request(app).post('/webhooks/paystack').set('Content-Type', 'application/json').set('x-paystack-signature', sig).send(raw)).status).toBe(401);
    expect((await order(p.order_id)).status).toBe('pending'); expect((await request(app).post('/webhooks/constructor').send('{}')).status).toBe(404);
    const q = await checkout(browserFor(app), [['ebook', 1]]); expect((await hook(q.reference)).status).toBe(200); expect((await order(q.order_id)).status).toBe('pending'); // signed, but Paystack says it is not paid
    expect((await hook('AW-000000-none')).status).toBe(200);
  });
  it('a payment for less, or in another currency, sends nothing and is flagged', async () => {
    for (const over of [{ amount: 100 }, { currency: 'GHS' }]) { const b = browserFor(app), p = await checkout(b, [['ebook', 1]]); bank.pay(p, over); expect((await b.get(`/checkout/return/${p.reference}`)).text).toContain('checking your payment'); await hook(p.reference); const o = await order(p.order_id); expect(o.status).toBe('pending'); expect(o.problem).toContain('different amount'); expect((await b.get('/files/1')).status).toBe(403); }
  });
  it('two buyers paying for the last copy: one gets it, the other is flagged, stock stays at zero', async () => {
    const before = await stock(); await db('book_formats').where({ book_id: 13, type: 'physical' }).update({ stock: 1 }); await refresh();
    const a = await checkout(browserFor(app), [['physical', 1]], address), c = await checkout(browserFor(app), [['physical', 1]], address); bank.pay(a); bank.pay(c); await Promise.all([settle(a.reference), settle(c.reference)]);
    expect(await stock()).toBe(0); const rows = [await order(a.order_id), await order(c.order_id)]; expect(rows.map((o) => o.status)).toEqual(['paid', 'paid']); expect(rows.filter((o) => o.problem?.includes('not enough printed copies'))).toHaveLength(1);
    expect((await staff.get('/admin')).text).toContain('not enough printed copies'); expect((await add(browserFor(app), 'physical')).status).toBe(409); await db('book_formats').where({ book_id: 13, type: 'physical' }).update({ stock: before }); await refresh();
  });
  it('the company being out of reach charges nobody and loses nothing', async () => {
    const b = browserFor(app); await add(b, 'ebook'); bank.silent = true; const r = await b.post('/checkout', { name: 'Ada', email: 'ada@example.com', payment: 'paystack', action: 'pay' }); expect(r.status).toBe(502); expect(r.text).toContain('You have not been charged'); expect(r.text).toContain('value="ada@example.com"');
    bank.silent = false; const p = await checkout(b, []); bank.pay(p); bank.silent = true; expect((await b.get(`/checkout/return/${p.reference}`)).text).toContain('Waiting for your payment'); expect((await hook(p.reference)).status).toBe(500); bank.silent = false; expect((await hook(p.reference)).status).toBe(200); expect((await order(p.order_id)).status).toBe('complete');
  });
  it('a declined or abandoned payment goes back to checkout with everything kept', async () => {
    const b = browserFor(app), p = await checkout(b, [['physical', 1]], address); bank.pay(p, { status: 'failed' }); expect((await b.get(`/checkout/return/${p.reference}`)).headers.location).toBe('/checkout?payment=declined'); const back = (await b.get('/checkout?payment=declined')).text; expect(back).toContain('1 Test Road'); expect(back).toContain('did not go through');
    const q = await checkout(b, []  , address); expect((await b.get(`/checkout/cancelled/${q.reference}`)).headers.location).toBe('/checkout?payment=cancelled');
  });
  it('PayPal: charged in dollars, captured once, whoever arrives first', async () => {
    const b = browserFor(app), p = await checkout(b, [['ebook', 1]], { payment: 'paypal' }); expect([p.currency, Number(p.amount_minor)]).toEqual(['USD', 434]); expect((await b.get(`/checkout/return/${p.reference}`)).text).toContain('Waiting');
    bank.approve(p.provider_id); const raw = { id: 'WH-EV-1', event_type: 'CHECKOUT.ORDER.APPROVED', resource: { purchase_units: [{ custom_id: p.reference }] } }, send = (sig) => request(app).post('/webhooks/paypal').set('paypal-transmission-sig', sig).set('Content-Type', 'application/json').send(JSON.stringify(raw));
    expect((await send('bad')).status).toBe(401); const [h, back] = await Promise.all([send('good'), b.get(`/checkout/return/${p.reference}`)]); expect([h.status, back.headers.location]).toEqual([200, '/order/complete']); expect(await db('order_events').where({ order_id: p.order_id })).toHaveLength(1); expect((await db('payments').where({ id: p.id }).first()).capture_id).toBe(`CAP${p.provider_id}`);
    expect((await b.get('/order/complete')).text).toContain('US$4.34');
    expect((await staff.post(`/admin/orders/${(await order(p.order_id)).number}`, { action: 'refund', amount: '3250', reason: 'Half back' })).status).toBe(303); const call = bank.calls.at(-1); expect(call.url).toContain(`/captures/CAP${p.provider_id}/refund`); expect(JSON.parse(call.body).amount).toEqual({ currency_code: 'USD', value: '2.17' });
  });
  it('PayPal works before a webhook is added, and says plainly when keys are wrong', async () => {
    const id = process.env.PAYPAL_WEBHOOK_ID; delete process.env.PAYPAL_WEBHOOK_ID; const { testKeys } = await import('../src/services/providers.js');
    const b = browserFor(app), p = await checkout(b, [['ebook', 1]], { payment: 'paypal', email: 'nohook@example.com' }); bank.approve(p.provider_id); expect((await b.get(`/checkout/return/${p.reference}?token=${p.provider_id}&PayerID=X`)).headers.location).toBe('/order/complete'); expect((await order(p.order_id)).status).toBe('complete');
    expect((await testKeys('paypal')).ok).toBe(true); const real = net.fetch; net.fetch = async () => new Response('{"error":"invalid_client","error_description":"Client Authentication failed"}', { status: 401 }); const bad = await testKeys('paypal'); net.fetch = real; process.env.PAYPAL_WEBHOOK_ID = id; expect(bad).toMatchObject({ ok: false }); expect(bad.note).toContain('Sandbox');
  });
  it('reminds someone once about a cart they did not pay for, and never when they should be left alone', async () => {
    const { planReminders, reminderReport } = await import('../src/services/reminders.js'), URL_ = 'https://shop.example', old = (p, h = 5) => db('orders').where({ id: p.order_id }).update({ placed_at: new Date(Date.now() - h * 3600_000).toISOString().slice(0, 19).replace('T', ' ') });
    const start = async (email, items = [['ebook', 1]], more = {}) => { const b = browserFor(app), p = await checkout(b, items, { email, ...more }); return { b, p }; }, rows = (email) => db('email_queue').where({ to_address: email, kind: 'reminder' }), got = async (email) => { await mail('x'); return sent.filter((m) => m.to.address === email && m.subject.startsWith('You left something')); };
    await db('orders').where({ status: 'pending' }).update({ status: 'cancelled' }); expect((await start('see@example.com')).b && (await (await start('see@example.com')).b.get('/checkout')).text).toContain('we may email you one reminder');
    const fresh = await start('fresh@example.com'); await planReminders(URL_); expect(await rows('fresh@example.com')).toHaveLength(0); await old(fresh.p, 100); await planReminders(URL_); expect(await rows('fresh@example.com')).toHaveLength(0); // too soon, then too late
    // Two tries by one person, and two cron jobs at once: one email, about the newer.
    const first = await start('left@example.com'), second = await start('left@example.com', [['physical', 2]], address); await old(first.p, 6); await old(second.p); await Promise.all([planReminders(URL_), planReminders(URL_)]); expect((await rows('left@example.com')).map((r) => r.order_id)).toEqual([second.p.order_id]);
    const [m, extra] = await got('left@example.com'); expect(extra).toBeUndefined(); expect(m.html).toContain('No Excuses'); expect(m.html).toContain('because you started an order with us. <a'); expect(m.html).not.toContain('You agreed'); expect(m.html).not.toMatch(/\{\{|undefined|1 Test Road/); expect(m.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click'); await planReminders(URL_); expect(await rows('left@example.com')).toHaveLength(1);
    // The button works on another device: books back, prices fresh, address kept private.
    const hop = /https:\/\/shop\.example(\/c\/[\w-]{43}\?to=%2Fcart%2Fback[^\s"]+)/.exec(m.text)[1], other = browserFor(app); await add(other, 'ebook'); const back = (await other.get(hop)).headers.location; expect(back).toMatch(/^\/cart\/back\//); expect((await other.get(back)).headers.location).toBe('/cart'); const cart = (await other.get('/cart')).text; expect(cart).toContain('13-physical'); expect(cart).toContain('13-ebook'); expect((await other.get('/checkout')).text).not.toContain('1 Test Road');
    await other.get(back); expect((await other.get('/cart')).text.match(/name="key" value="13-physical"/g).length).toBe(cart.match(/name="key" value="13-physical"/g).length); expect((await browserFor(app).get(`/cart/back/${'x'.repeat(43)}`)).headers.location).toBe('/cart');
    const paid = await checkout(other, [], { ...address, email: 'left@example.com' }); bank.pay(paid); await other.get(`/checkout/return/${paid.reference}`); expect(await reminderReport()).toMatchObject({ on: true, sent: 1, clicked: 1, orders: 1, revenue_kobo: Number((await order(paid.order_id)).total_kobo) }); expect((await staff.get('/admin/emails')).text).toContain('Orders after a click');
    // Paid, but no webhook came: asked at the last moment, so they get the receipt and not a reminder.
    const quiet = await start('quiet@example.com'); await old(quiet.p); await planReminders(URL_); expect(await rows('quiet@example.com')).toHaveLength(1); bank.pay(quiet.p); expect(await got('quiet@example.com')).toHaveLength(0); expect((await rows('quiet@example.com'))[0].status).toBe('skipped'); expect((await order(quiet.p.order_id)).status).toBe('complete');
    // The payment company is down: wait, rather than guess.
    const down = await start('down@example.com'); await old(down.p); await planReminders(URL_); bank.silent = true; expect(await got('down@example.com')).toHaveLength(0); expect((await rows('down@example.com'))[0].status).toBe('waiting'); bank.silent = false; await db('email_queue').where({ to_address: 'down@example.com' }).update({ send_at: '2026-01-01 00:00:00' }); const [late] = await got('down@example.com'); expect(late).toBeTruthy();
    // One press stops them for good, and any earlier "no" counts too.
    const stop = late.headers['List-Unsubscribe'].slice(1, -1).replace(URL_, ''); expect((await request(app).post(stop).type('form').send('x=1')).status).toBe(200); await db('email_queue').where({ to_address: 'down@example.com' }).update({ created_at: '2026-01-01 00:00:00' }); const again = await start('down@example.com'); await old(again.p); await db('consents').insert({ email: 'no@example.com', topic: 'recommendations', is_granted: false, source: 'Test' }); const no = await start('no@example.com'); await old(no.p); await planReminders(URL_); expect(await rows('down@example.com')).toHaveLength(1); expect(await rows('no@example.com')).toHaveLength(0);
    // Sold out since, or switched off.
    const gone = await start('gone@example.com'); await old(gone.p); await planReminders(URL_); await db('book_formats').where({ book_id: 13, type: 'ebook' }).update({ is_active: false }); await refresh(); expect(await got('gone@example.com')).toHaveLength(0); await db('book_formats').where({ book_id: 13, type: 'ebook' }).update({ is_active: true });
    const off = await start('off@example.com', [['physical', 1]], address); await old(off.p); await db('settings').insert({ name: 'reminders', value: JSON.stringify({ reminders_on: 'no', reminder_hours: 3 }) }); await refresh(); await planReminders(URL_); expect(await rows('off@example.com')).toHaveLength(0); await db('settings').where({ name: 'reminders' }).del(); await refresh();
  });
  it('a full discount needs no payment, and the choice about emails is recorded', async () => {
    await staff.post('/admin/marketing', { action: 'coupon', code: 'FREE', kind: 'percent', value: '100' }); const b = browserFor(app); await add(b, 'ebook'); await b.post('/cart/coupon', { code: 'free' }); const n = bank.calls.length; const r = await b.post('/checkout', { name: 'Ada', email: 'free@example.com', payment: 'paystack', offers: '1', action: 'pay' });
    expect(r.headers.location).toBe('/order/complete'); expect(bank.calls).toHaveLength(n); expect((await b.get('/order/complete')).text).toContain('Nothing to pay'); expect(await db('consents').where({ email: 'free@example.com', is_granted: true })).toHaveLength(2);
  });

  it('email links: open once clicked, count downloads, let one resume, and run out', async () => {
    const b = browserFor(app); sent = []; await buy(b, [['ebook', 1]], { email: 'links@example.com' }); const [m] = await mail('is confirmed'); expect(m.to.address).toBe('links@example.com'); const token = /\/d\/([\w-]{43})/.exec(m.text)[1]; expect(JSON.stringify(await db('order_links'))).not.toContain(token); expect(JSON.stringify(await db('email_queue'))).not.toContain(token);
    const other = browserFor(app); expect((await other.get(`/d/${token}`)).headers.location).toBe('/order/complete'); const get = (range) => (range ? other.agent.get('/files/2').set('Range', range) : other.agent.get('/files/2'));
    for (let i = 0; i < 5; i += 1) expect((await get()).status).toBe(200); const part = await get('bytes=9-'); expect([part.status, part.text || part.body.toString()]).toEqual([206, 'CONTENT']); // carrying on is free
    const no = await get(); expect(no.status).toBe(429); expect(no.text).toContain('as many times as it allows'); expect((await other.get('/files/1')).status).toBe(200); // each file has its own count
    await db('order_links').where({ id: crypto.createHash('sha256').update(token).digest('hex') }).update({ expires_at: '2026-01-01 00:00:00' }); expect((await browserFor(app).get(`/d/${token}`)).status).toBe(410); expect((await other.get('/files/1')).status).toBe(403); expect((await browserFor(app).get('/files/1')).status).toBe(403);
  });
  it('guests get a new link by email only, never on screen', async () => {
    const o = await buy(browserFor(app), [['ebook', 1]], { email: 'guest@example.com' }); sent = []; const b = browserFor(app), ask = { number: o.number, email: 'Guest@example.com' }; expect((await b.post('/track', { ...ask, email: 'no@example.com' })).status).toBe(404);
    expect((await b.post('/track', ask)).text).toContain('Email me a new link'); const r = await b.post('/track', { ...ask, action: 'links' }); expect(r.text).toContain('on its way to guest@example.com'); expect(r.text).not.toContain('/d/'); const [m] = await mail('New links'); expect(m.to.address).toBe('guest@example.com'); expect((await b.get('/files/1')).status).toBe(403);
  });
  it('listens with seeking, and downloads all chapters as a real ZIP that resumes', async () => {
    const b = browserFor(app); await buy(b, [['audiobook', 1]]); const play = await b.agent.get('/files/3/play').set('Range', 'bytes=100-199'); expect([play.status, play.headers['content-range']]).toEqual([206, 'bytes 100-199/1000']);
    const bin = (r) => r.buffer(true).parse((res, done) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => done(null, Buffer.concat(c))); }); const zip = await bin(b.agent.get('/files/all/13')); expect(zip.status).toBe(200); expect(zip.body.length).toBe(Number(zip.headers['content-length']));
    const file = path.join(folder, 'all.zip'); await fs.writeFile(file, zip.body); const { execFileSync } = await import('node:child_process'); const list = execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), [(i.filename, i.file_size) for i in z.infolist()])', file]).toString(); expect(list).toContain("None [('01 Chapter one.mp3', 1000), ('02 Chapter two.mp3', 2000)]");
    const half = await bin(b.agent.get('/files/all/13').set('Range', 'bytes=1500-')); expect(half.status).toBe(206); expect(half.body).toEqual(zip.body.subarray(1500));
  });
  it('keeps purchases in My Library, for that person only', async () => {
    const mine = await signIn('mine@example.com', 'customer'), other = await signIn('other@example.com', 'customer'); const guest = await buy(browserFor(app), [['audiobook', 1]], { email: 'mine@example.com' }), o = await buy(mine, [['ebook', 1]], { email: 'mine@example.com' });
    const lib = (await mine.get('/account/library')).text; expect(lib).toContain('/files/1'); expect(lib).toContain('/account/library/13'); expect((await mine.get('/account/library/13')).text).toContain('data-chapters'); expect((await mine.get('/account/orders')).text).toContain(guest.number); expect((await mine.get(`/account/orders/${o.number}`)).status).toBe(200);
    expect((await other.get(`/account/orders/${o.number}`)).status).toBe(404); expect((await other.get('/files/1')).status).toBe(403); expect((await other.get('/account/library')).text).toContain('Nothing here yet');
    await db('users').insert({ email: 'unproven@example.com', name: 'X', role: 'customer', password_hash: (await db('users').first()).password_hash }); await buy(browserFor(app), [['ebook', 1]], { email: 'unproven@example.com' }); const x = browserFor(app); await x.post('/sign-in', { email: 'unproven@example.com', password: PASS }); expect((await x.get('/account/orders')).text).toContain('No orders yet'); // the address must be confirmed first
  });

  it('group copies become codes: one each, one use, tied to the order', async () => {
    const b = browserFor(app), o = await buy(b, [['ebook', 12]]); expect(Number(o.tier_discount_kobo)).toBe(Number(o.subtotal_kobo) / 10); const codes = await db('codes').where({ order_id: o.id }); expect(codes).toHaveLength(11); const page = `/orders/${o.number}/codes`;
    expect((await b.get(page)).text).toContain('0 of 11 codes used'); expect((await browserFor(app).get(page)).status).toBe(404);
    const reader = browserFor(app); expect((await reader.post('/redeem', { code: codes[0].code.toLowerCase().replaceAll('-', ' ') })).headers.location).toBe('/order/complete'); expect((await reader.get('/order/complete')).text).toContain('Your code worked'); expect((await reader.get('/files/1')).status).toBe(200); expect((await reader.get('/files/3')).status).toBe(403);
    const twice = await Promise.all([1, 2, 3].map(() => browserFor(app).post('/redeem', { code: codes[1].code }))); expect(twice.map((r) => r.status).sort()).toEqual([303, 422, 422]); expect((await browserFor(app).post('/redeem', { code: codes[0].code })).text).toContain('already been used');
    sent = []; const list = 'name,email\nOne,one@example.com\n"Two, B",two@example.com\n'; const r = await b.post(page, { people: list }); expect(r.text).toContain('2 codes are on the way'); expect((await mail('Your copy of')).map((m) => m.to.address).sort()).toEqual(['one@example.com', 'two@example.com']);
    expect((await b.post(page, { people: 'x\nnobody' })).status).toBe(422); expect((await b.post(page, { people: Array.from({ length: 30 }, (_, i) => `p${i}@example.com`).join('\n') })).text).toContain('codes are left to send');
  });
  it('a digital gift goes to the other person, on the day chosen, and not to the buyer', async () => {
    const b = browserFor(app), day = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10); await add(b, 'ebook'); await b.post('/cart/gift', { is_gift: '1', to: 'Bola', msg: 'Read this. {{first_name}}\n\n[Click](https://evil.example)', email: 'bola@example.com', on: day }); expect((await b.get('/checkout')).text).toContain('sent to bola@example.com'); sent = []; const o = await buy(b, []);
    expect((await b.get('/files/1')).status).toBe(403); expect((await b.get('/order/complete')).text).toContain('Your gift'); expect(await mail('sent you a book')).toHaveLength(0); await db('email_queue').where({ kind: 'gift', order_id: o.id }).update({ send_at: '2026-01-01 00:00:00' }); const [m] = await mail('sent you a book'); expect(m.to.address).toBe('bola@example.com'); expect(m.html).not.toContain('href="https://evil'); const [c] = await db('codes').where({ order_id: o.id }); expect(m.text).toContain(c.code); expect((await browserFor(app).get(`/redeem?code=${c.code}`)).text).toContain(c.code);
  });
  it('turns a quote into a price with a private link to pay', async () => {
    const b = browserFor(app); expect((await b.post('/bulk-orders', { book: 'no-excuses-no-miracles', format: 'physical', qty: '40', action: 'quote', organisation: 'Test School', contact: 'Ngozi', email: 'school@example.com', phone: '08030000000' })).text).toContain('We have your request');
    const q = await db('quotes').first(); expect((await staff.get('/admin/marketing')).text).toContain('Test School'); expect((await support.get(`/admin/quotes/${q.id}`)).status).toBe(403); expect((await staff.post(`/admin/quotes/${q.id}`, { action: 'send', total: '99999999' })).status).toBe(422); sent = []; expect((await staff.post(`/admin/quotes/${q.id}`, { action: 'send', total: '500000', delivery: '20000' })).status).toBe(303);
    const [m] = await mail('Your price'), link = /\/pay\/[\w-]{43}/.exec(m.text)[0], buyer = browserFor(app); expect((await buyer.get(link)).text).toContain('₦520,000'); expect((await buyer.post(link, { payment: 'paystack' })).status).toBe(422); const { method: _m, ...to } = address; expect((await buyer.post(link, { payment: 'paystack', ...to })).headers.location).toContain('checkout.paystack.com');
    const p = await db('payments').orderBy('id', 'desc').first(); expect(Number(p.amount_minor)).toBe(52000000); bank.pay(p); const before = await stock(); await buyer.get(`/checkout/return/${p.reference}`); expect(await stock()).toBe(before - 40); expect((await db('quotes').first()).status).toBe('paid'); expect((await buyer.get(link)).text).toContain('Already paid'); expect((await buyer.get('/order/complete')).status).toBe(200);
  });

  it('staff ship an order: status, tracking, email, timeline, slip and invoice', async () => {
    const o = await buy(browserFor(app), [['complete', 1]], { ...address, email: 'ship@example.com' }), url = `/admin/orders/${o.number}`; sent = []; expect((await support.post(url, { action: 'delivery', status: 'shipped', courier: 'Test Courier', tracking_number: 'T-1', tell: '1' })).status).toBe(303);
    const [m] = await mail('on its way'); expect(m.to.address).toBe('ship@example.com'); expect(m.text).toContain('T-1'); expect((await browserFor(app).post('/track', { number: o.number, email: 'ship@example.com' })).text).toContain('T-1'); expect((await support.post(url, { action: 'delivery', status: 'cancelled' })).status).toBe(403); expect((await support.post(url, { action: 'refund', amount: '1', reason: 'x' })).status).toBe(403);
    const slip = (await staff.get(`${url}/packing-slip`)).text; expect(slip).toContain('1 Test Road'); expect(slip).not.toContain('₦'); expect((await staff.get(`${url}/invoice`)).text).toContain('₦27,500'); await staff.post(url, { action: 'note', note: 'Rang the customer' }); const page = await staff.get(url); expect(page.text).toContain('Rang the customer'); expect(page.text).not.toMatch(/undefined|NaN|\[object/); expect((await browserFor(app).post('/track', { number: o.number, email: 'ship@example.com' })).text).not.toContain('Rang the customer');
    const before = await stock(); for (let i = 0; i < 2; i += 1) await staff.post(url, { action: 'delivery', status: 'returned', restock: '1' }); expect(await stock()).toBe(before + 1); // put back once, however often it is saved
  });
  it('refunds: part keeps access, all of it closes the downloads, and never more than was paid', async () => {
    const b = browserFor(app), o = await buy(b, [['ebook', 2]], { email: 'refund@example.com' }), url = `/admin/orders/${o.number}`, [c] = await db('codes').where({ order_id: o.id }); sent = [];
    expect((await staff.post(url, { action: 'refund', amount: '99999', reason: 'x' })).text).toContain('is left to refund'); expect((await staff.post(url, { action: 'refund', amount: '1000', reason: '' })).status).toBe(422); expect((await staff.post(url, { action: 'refund', amount: '1000', reason: 'Sorry' })).status).toBe(303); expect((await b.get('/files/1')).status).toBe(200);
    bank.refuse = true; expect((await staff.post(url, { action: 'refund', amount: '1000', reason: 'x' })).text).toContain('refused the refund'); bank.refuse = false; expect(Number((await order(o.id)).refunded_kobo)).toBe(100000);
    bank.silent = true; expect((await staff.post(url, { action: 'refund', amount: '1000', reason: 'x' })).text).toContain('cannot tell if the money moved'); bank.silent = false; expect(Number((await order(o.id)).refunded_kobo)).toBe(200000); // counted until someone checks
    const rest = await Promise.all([1, 2].map(() => staff.post(url, { action: 'refund', amount: '11000', reason: 'All of it' }))); expect(rest.map((r) => r.status).sort()).toEqual([303, 422]); expect((await b.get('/files/1')).status).toBe(403); expect((await browserFor(app).post('/redeem', { code: c.code })).text).toContain('no longer open'); expect((await mail('refunded')).length).toBe(2); expect((await b.get('/order/complete')).text).toContain('downloads are closed');
    const [r] = await db('refunds').where({ order_id: o.id, status: 'sent' }).orderBy('id', 'desc'); await hook(null, 'refund.failed', { id: r.provider_id, amount: 1 }); expect(Number((await order(o.id)).refunded_kobo)).toBe(200000); expect((await order(o.id)).problem).toContain('could not complete a refund');
  });
  it('a failing mailbox never loses an email or the order', async () => {
    const { mailer } = await import('../src/services/mail.js'), ok = mailer.transport; mailer.transport = { sendMail: async () => { throw new Error('mailbox full'); } }; const o = await buy(browserFor(app), [['ebook', 1]], { email: 'later@example.com' }); await mail(''); mailer.transport = ok;
    const row = () => db('email_queue').where({ order_id: o.id }).first(); await expect.poll(async () => (await row()).status, { timeout: 4000 }).toBe('waiting'); expect((await row()).attempts).toBeGreaterThan(0); sent = []; await db('email_queue').where({ order_id: o.id }).update({ send_at: '2026-01-01 00:00:00' }); expect(await mail('is confirmed')).toHaveLength(1); expect((await row()).status).toBe('sent');
  });
  it('shows real figures, orders and records to staff', async () => {
    const d = (await staff.get('/admin')).text; expect(d).toContain('Copies sold by format'); expect(d).not.toMatch(/undefined|NaN/); expect((await staff.get('/admin/orders')).text).toContain('ada@example.com'); expect((await staff.get('/admin/orders?status=problem')).text).toContain('Needs attention'); expect((await staff.get('/admin/orders?status=pending')).text).toContain('Not paid'); expect((await staff.get('/admin/orders?q=ship@')).text).toContain('ship@example.com');
    const u = await db('users').where({ email: 'mine@example.com' }).first(); expect((await staff.get(`/admin/customers/${u.id}`)).text).toContain('AW-'); expect((await staff.get('/admin/customers')).status).toBe(200); expect((await staff.get('/admin/emails')).status).toBe(200); expect((await db('audit_logs').where({ action: 'Downloaded' })).length).toBeGreaterThan(5); expect(JSON.stringify(bank.calls.map((c) => c.body)).includes('recipient')).toBe(false); // addresses stay with us
    });
});
