// Emails after a purchase, letters, consent and the cron job.
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkTemplate, renderEmail, tagsFor } from '../src/lib/email-template.js';
import { EMAIL_TEXTS, DEFAULT_SEQUENCE } from '../src/data/emails.js';
import { browserFor, emptyDatabase, TEST_DB_NAME } from './database.js';

describe('email templates', () => {
  it('has no broken tag in any original', () => {
    for (const [kind, t] of Object.entries(EMAIL_TEXTS)) expect(checkTemplate(`${t.subject}${t.preview}${t.body}`, tagsFor(kind)), kind).toEqual([]);
    for (const s of DEFAULT_SEQUENCE.steps) expect(checkTemplate(`${s.subject}${s.preview}${s.body}`)).toEqual([]);
  });
  it('leaves out a paragraph whose tags are empty, and keeps one with a fallback', () => {
    const m = renderEmail({ subject: 'x', body: 'One\n\n{{coupon_note}}\n\n{{first_name|Friend}}\n\n{{related_entry}}' }, {}, { isMarketing: false }); expect(m.text).toBe('One\n\nFriend'); expect(m.html).not.toContain('<p style="margin:0 0 18px"></p>');
  });
});

const PASS = 'a quiet climb upward', CRON = 'c'.repeat(24), URL = 'https://shop.example';
let app, db, staff, seq, out, mailer, sent = [], refresh;
const buy = async (email, items = [[13, 'ebook']], { consent = true, name = 'Ada Reader' } = {}) => {
  const { createOrder, settleFree } = await import('../src/services/commerce.js'), { priceCart } = await import('../src/services/cart.js');
  if (consent) await db('consents').insert({ email, topic: 'recommendations', is_granted: true, source: 'Checkout' });
  const totals = await priceCart({ i: items.map(([id, type]) => [id, type, 1]), c: '', g: null }), o = await createOrder({ totals: { ...totals, total_kobo: 0 }, details: null, email, name, user: null });
  await settleFree(o.id, URL); return db('orders').where({ id: o.id }).first();
};
const planned = (email) => db('email_queue').where({ to_address: email, kind: 'step' }).orderBy('send_at');
/** The app may be sending in the background, so a lost lock is tried again. */
const due = async (email, tries = 5) => { try { await db('email_queue').where({ to_address: email, status: 'waiting' }).update({ send_at: '2026-01-01 00:00:00' }); } catch (e) { if (e.code !== 'ER_LOCK_DEADLOCK' || !tries) throw e; await due(email, tries - 1); } };
const drain = async () => { for (let i = 0; i < 60; i += 1) { await out.sendDue(50); if (!(await db('email_queue').where({ status: 'sending' }).first())) return; await new Promise((r) => { setTimeout(r, 20); }); } };
const marketing = (email) => sent.filter((m) => m.to.address === email && m.headers);

describe.skipIf(!TEST_DB_NAME)('emails that sell', () => {
  beforeAll(async () => {
    ({ db } = await emptyDatabase('_mail', { ENCRYPTION_KEY: 'k'.repeat(40), CRON_SECRET: CRON, STORAGE_PATH: '' }));
    ({ app } = await import('../src/app.js')); ({ refresh } = await import('../src/lib/store.js')); seq = await import('../src/services/sequences.js'); out = await import('../src/services/outbox.js'); ({ mailer } = await import('../src/services/mail.js')); mailer.transport = { sendMail: async (m) => { sent.push(m); } };
    await request(app).get('/'); await (await import('../src/db/seed.js')).seedDemo(db);
    for (const f of await db('book_formats').whereIn('type', ['ebook', 'audiobook'])) await db('book_files').insert({ book_id: f.book_id, kind: f.type === 'ebook' ? 'epub' : 'audio', title: 'File', file_key: `${f.id}.x`, mime: 'x/y', size_bytes: 1 });
    await db('settings').insert({ name: 'email', value: JSON.stringify({ hourly_limit: 5000 }) }).onConflict('name').merge(); await refresh();
    const { hashPassword } = await import('../src/lib/secrets.js'); await db('users').insert({ email: 'manager@example.com', name: 'Test Manager', role: 'manager', password_hash: await hashPassword(PASS), verified_at: '2026-01-01 00:00:00' }); staff = browserFor(app); await staff.post('/sign-in', { email: 'manager@example.com', password: PASS }); await staff.get('/account/emails');
  }, 60000);
  beforeEach(async () => { sent = []; await db?.('rate_limits').del(); });
  afterAll(async () => { await new Promise((r) => { setTimeout(r, 200); }); await db?.destroy(); });

  it('plans one email a step after a purchase, only with consent', async () => {
    await buy('yes@example.com'); await buy('no@example.com', undefined, { consent: false }); const rows = await planned('yes@example.com'); expect(rows).toHaveLength(5); expect(await planned('no@example.com')).toHaveLength(0);
    const { iso } = await import('../src/db/connection.js'), days = rows.map((r) => (Date.parse(iso(r.send_at)) - Date.now()) / 86400_000); expect(days[0]).toBeGreaterThan(1); expect(days[0]).toBeLessThan(3); expect(days[4]).toBeGreaterThan(29); expect(new Date(iso(rows[0].send_at)).getUTCHours()).toBe(8); // nine in Lagos
    await drain(); expect(sent.filter((m) => m.to.address === 'no@example.com')).toHaveLength(1); // the confirmation always goes
  });
  it('sends to the right books, with one-click unsubscribe, and never what they own', async () => {
    await buy('books@example.com', [[1, 'ebook']]); await drain(); sent = []; await due('books@example.com'); await drain(); const list = marketing('books@example.com'); expect(list.length).toBeGreaterThanOrEqual(4);
    for (const m of list) { expect(m.headers['List-Unsubscribe']).toMatch(/^<https:\/\/shop\.example\/u\/[\w-]{43}>$/); expect(m.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click'); expect(m.html).not.toMatch(/\{\{|undefined/); expect(m.html).toContain('Stop them here'); }
    const books = await db('books').where({ id: 1 }).first('title', 'slug'), rec = list.find((m) => m.subject.startsWith('Next to')); expect(rec.subject).toContain(books.title); const html = rec.html.replaceAll('%2F', '/'); expect(html).toMatch(/\/books\//); expect(html).not.toContain(`/books/${books.slug}`); expect(rec.html).not.toMatch(/href="https:\/\/shop\.example\/books/); // every link can be counted
  });
  it('a second purchase replaces what was planned', async () => {
    const a = await buy('again@example.com'), b = await buy('again@example.com', [[2, 'ebook']], { consent: false }); const rows = await planned('again@example.com'); expect(rows.filter((r) => r.order_id === a.id).every((r) => r.status === 'skipped')).toBe(true); expect(rows.filter((r) => r.order_id === b.id && r.status === 'waiting')).toHaveLength(5);
  });
  it('stops at once: unsubscribed, refunded, or paused', async () => {
    const o = await buy('stop@example.com'); await db('email_queue').where({ to_address: 'stop@example.com', kind: 'step' }).orderBy('id').limit(1).update({ send_at: '2026-01-01 00:00:00' }); await drain(); const [m] = marketing('stop@example.com'), path = m.headers['List-Unsubscribe'].slice(1, -1).replace(URL, '');
    expect((await request(app).get(path)).text).toContain('Stop these emails'); expect((await seq.composeStep((await planned('stop@example.com'))[1], URL))).not.toBeNull(); // looking does not unsubscribe
    expect((await request(app).post(path).type('form').send('List-Unsubscribe=One-Click')).text).toContain('You are off the list'); expect((await planned('stop@example.com')).filter((r) => r.status === 'waiting')).toHaveLength(0); expect(await db('consents').where({ email: 'stop@example.com', is_granted: false, source: 'Unsubscribe link' })).toHaveLength(1); expect((await request(app).get('/u/' + 'x'.repeat(43))).status).toBe(410); void o;
    const r = await buy('refund@example.com'); await db('orders').where({ id: r.id }).update({ status: 'cancelled' }); await due('refund@example.com'); sent = []; await drain(); expect(marketing('refund@example.com')).toHaveLength(0);
    await buy('pause@example.com'); await db('email_sequences').update({ is_active: false }); await due('pause@example.com'); await drain(); expect(marketing('pause@example.com')).toHaveLength(0); await db('email_sequences').update({ is_active: true });
  });
  it('counts a click once, leads only to this shop, and credits the sale', async () => {
    await buy('click@example.com', [[3, 'ebook']]); const [row] = await planned('click@example.com'); await due('click@example.com'); sent = []; await drain(); const m = marketing('click@example.com').find((x) => x.html.includes('/c/')), link = /https:\/\/shop\.example(\/c\/[\w-]{43})\?to=([^"\s]+)/.exec(m.text); expect(row).toBeTruthy();
    const r = await request(app).get(`${link[1]}?to=${link[2]}`); expect(r.status).toBe(302); expect(r.headers.location).toMatch(/^\/[^/]/); await request(app).get(`${link[1]}?to=${link[2]}`);
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) expect((await request(app).get(`${link[1]}?to=${encodeURIComponent(bad)}`)).headers.location).toBe('/');
    const o = await buy('click@example.com', [[4, 'ebook']]); await db('orders').where({ id: o.id }).update({ total_kobo: 500000 }); const steps = (await seq.listSequences()).sequences.flatMap((s) => s.steps); expect(steps.reduce((n, s) => n + s.clicked, 0)).toBe(1); expect(steps.reduce((n, s) => n + s.revenue_kobo, 0)).toBe(500000);
  });
  it('two cron runs at once send each email once, and only with the secret', async () => {
    for (let i = 0; i < 12; i += 1) await out.queueEmail('subscribe', { key: `bulk:${i}`, to: `bulk${i}@example.com`, data: { origin: URL } }); const run = (s) => request(app).post('/cron/run').set('x-cron-secret', s), bulk = () => sent.map((m) => m.to.address).filter((x) => x.startsWith('bulk'));
    expect((await run('wrong')).status).toBe(403); expect((await request(app).get('/cron/run')).status).toBe(403); expect(bulk()).toHaveLength(0); const [a, b] = await Promise.all([run(CRON), run(CRON)]); expect([a.status, b.status]).toEqual([200, 200]); const to = bulk(); expect(to).toHaveLength(12); expect(new Set(to).size).toBe(12); expect((await staff.get('/admin/emails')).text).not.toContain('has not run yet');
  });
  it('keeps to the hourly limit, with order emails first', async () => {
    await db('email_queue').where({ status: 'waiting' }).update({ status: 'skipped' }); await buy('limit@example.com'); await drain(); await due('limit@example.com'); const n = Number((await db('email_queue').where({ status: 'sent' }).count('* as n').first()).n); await db('settings').where({ name: 'email' }).update({ value: JSON.stringify({ hourly_limit: n + 2 }) }); await refresh();
    for (let i = 0; i < 2; i += 1) await out.queueEmail('subscribe', { key: `lim:${i}`, to: `lim${i}@example.com`, data: { origin: URL } }); sent = []; await out.sendDue(50); await out.sendDue(50); expect(sent.map((m) => m.to.address).sort()).toEqual(['lim0@example.com', 'lim1@example.com']); await db('settings').where({ name: 'email' }).update({ value: JSON.stringify({ hourly_limit: 5000 }) }); await refresh();
  });
  it('the newsletter needs a yes from the address itself, then gets the letter once', async () => {
    const b = browserFor(app); await b.get('/'); const r = await b.agent.post('/newsletter').type('form').send({ email: 'Join@example.com', name: 'Jo', agree: '1' }); expect(r.status).toBe(200); await drain(); const m = sent.find((x) => x.to.address === 'join@example.com'); expect(await db('consents').where({ email: 'join@example.com' })).toHaveLength(0);
    const path = /\/join\/[\w-]{43}/.exec(m.text)?.[0]; expect(path).toBeTruthy(); expect((await request(app).get(path)).text).toContain('Yes, send me the letter'); expect(await db('consents').where({ email: 'join@example.com' })).toHaveLength(0); expect((await request(app).post(path)).text).toContain('You are on the list'); expect(await db('consents').where({ email: 'join@example.com', is_granted: true })).toHaveLength(2);
    const made = await staff.post('/admin/emails', { action: 'letter' }), url = made.headers.location; expect(url).toMatch(/^\/admin\/emails\/\d+$/); const letter = { name: 'October', subject: 'What is new', preview: '', body: '# Hello\n\n{{new_books}}', topic: 'new_books' }; expect((await staff.post(url, { ...letter, action: 'send', body: '{{nope}}' })).status).toBe(422); expect((await staff.post(url, { ...letter, action: 'send' })).status).toBe(303); expect((await staff.post(url, { ...letter, action: 'send' })).status).toBe(422); await drain();
    expect(marketing('join@example.com').filter((x) => x.subject === 'What is new')).toHaveLength(1); expect(sent.filter((x) => x.subject === 'What is new')).toHaveLength(1);
  });
  it('staff edit, test, copy, pause and delete; a broken email cannot be saved', async () => {
    const [step] = await db('email_steps').whereNotNull('sequence_id').orderBy('id'), url = `/admin/emails/${step.id}`, v = { name: step.name, subject: 'New words', preview: '', body: 'Hello {{first_name|there}}', day: '3', hour: '10:30', is_active: '1' }; expect((await staff.get(url)).text).toContain('data-kind=""');
    expect((await staff.post(url, { ...v, body: 'Hi {{first_name' })).text).toContain('missing its opening or closing'); expect((await staff.post(url, { ...v, coupon_code: 'NOPE' })).status).toBe(422); expect((await staff.post(url, { ...v, action: 'save' })).status).toBe(303); expect(await db('email_steps').where({ id: step.id }).first()).toMatchObject({ subject: 'New words', day: 3, hour: '10:30' });
    sent = []; expect((await staff.post(url, { ...v, action: 'test' })).text).toContain('A test is on its way'); expect(sent[0]).toMatchObject({ subject: 'Test: New words' }); expect(sent[0].to.address).toBe('manager@example.com');
    expect((await staff.post('/admin/emails', { action: 'sequence', name: 'For book one', trigger: 'book:1', is_active: '1' })).status).toBe(303); const s = await db('email_sequences').orderBy('id', 'desc').first(); await staff.post('/admin/emails', { action: 'step', id: String(s.id) }); const own = await db('email_steps').where({ sequence_id: s.id }).first(); await staff.post(`/admin/emails/${own.id}`, { ...v, name: 'Only one' });
    await buy('narrow@example.com', [[1, 'ebook']]); expect((await planned('narrow@example.com')).map((r) => r.step_id)).toEqual([own.id]); await staff.post('/admin/emails', { action: 'copy', id: String(s.id) }); expect(await db('email_sequences').where({ name: 'For book one, copy', is_active: false })).toHaveLength(1); await staff.post('/admin/emails', { action: 'remove', id: String(s.id) }); expect((await planned('narrow@example.com'))[0].status).toBe('skipped');
  });
  it('rewrites an order email, guards its link, and falls back when it breaks', async () => {
    const url = '/admin/emails/texts/order', words = { subject: 'Got it: {{order_number}}', preview: '', body: 'Thanks {{first_name|you}}\n\n{{download_link}}' }; expect((await staff.get(url)).status).toBe(200); expect((await staff.post(url, { ...words, body: 'No link' })).text).toContain('must contain {{download_link}}'); expect((await staff.post(url, words)).status).toBe(303);
    await buy('words@example.com', undefined, { consent: false }); await drain(); expect(sent.find((m) => m.to.address === 'words@example.com').subject).toMatch(/^Got it: AW-/); await db('email_texts').where({ kind: 'order' }).update({ body: '{{broken' }); await buy('safe@example.com', undefined, { consent: false }); await drain(); expect(sent.find((m) => m.to.address === 'safe@example.com').subject).toContain('is confirmed'); expect((await staff.post(url, { ...words, action: 'reset' })).status).toBe(303); expect(await db('email_texts')).toHaveLength(0);
  });
  it('sends the contact form to the shop, with replies to the writer', async () => {
    await db.raw("UPDATE settings SET value = JSON_SET(value, '$.support_email', 'help@example.com') WHERE name = 'store'"); await refresh();
    const b = browserFor(app); await b.get('/contact'); sent = []; const r = await b.post('/contact', { name: 'Bola {{x}}', email: 'bola@example.com', order: 'AW-1', message: 'Line one\n\n[Click](https://evil.example)\nLine two' }); expect(r.text).toContain('We have your message'); await drain(); const m = sent.find((x) => x.to.address === 'help@example.com'); expect(m.replyTo).toBe('bola@example.com'); expect(m.text).toContain('Line two'); expect(m.html).not.toContain('href="https://evil');
  });
  it('takes a review from a reader of the book, for staff to read first', async () => {
    const { hashPassword } = await import('../src/lib/secrets.js'); await db('users').insert({ email: 'rev@example.com', name: 'Rev Reader', role: 'customer', password_hash: await hashPassword(PASS), verified_at: '2026-01-01 00:00:00' }); const b = browserFor(app); await b.post('/sign-in', { email: 'rev@example.com', password: PASS }); const url = '/books/no-excuses-no-miracles/review';
    expect((await b.get(url)).status).toBe(403); expect((await request(app).get(url)).headers.location).toContain('/sign-in'); await buy('rev@example.com'); expect((await b.get(url)).text).toContain('Your rating'); expect((await b.post(url, { rating: '9', body: 'x', reviewer: '' })).status).toBe(422); for (const rating of ['5', '4']) expect((await b.post(url, { rating, body: 'It kept me going for a week.', reviewer: 'Rev' })).text).toContain('Thank you');
    const rows = await db('reviews').where({ book_id: 13 }); expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ rating: 4, status: 'pending' }); expect((await request(app).get('/books/no-excuses-no-miracles')).text).not.toContain('It kept me going'); expect((await staff.get('/admin/reviews')).text).toContain('It kept me going');
  });
});
