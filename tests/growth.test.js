// The Altitude Audit, free downloads, partnership requests, old addresses, and
// bringing the owner's content into a shop that is already running.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as site from '../src/data/site-content.js';
import { oldLink } from '../src/lib/old-links.js';
import { readAnswers, scoreAnswers, typeSlug } from '../src/services/growth.js';
import { browserFor, emptyDatabase, TEST_DB_NAME } from './database.js';
import { makePdf } from './fixtures.js';

const test = site.auditTest, PASS = 'a quiet climb upward';
/** Answers for every question: `strong` parts get the top answer. */
const answers = (...strong) => Object.fromEntries(test.types.flatMap((t) => t.questions.map((_, i) => [`a-${t.key}-${i}`, strong.includes(t.key) ? '3' : '1'])));

describe('scoring', () => {
  it('gives each part its own result, and the earlier part wins a tie', () => {
    for (const t of test.types) expect(scoreAnswers(readAnswers(answers(t.key)).answers).type.title).toBe(t.title);
    expect(scoreAnswers(readAnswers(answers('spiritual', 'ego')).answers).type.title).toBe('The Performer'); expect(scoreAnswers(readAnswers(answers()).answers).type.title).toBe('The Drifter');
  });
  it('stays fair when parts have different numbers of questions', () => {
    const uneven = structuredClone(test); uneven.types[0].questions.push('One more', 'And another'); const body = { ...answers('ego'), 'a-distraction-3': '1', 'a-distraction-4': '1' };
    expect(scoreAnswers(readAnswers(body, uneven).answers, uneven).type.key).toBe('ego');
  });
  it('names the first gap and refuses made-up answers', () => { const b = answers(); b['a-comfort-1'] = '9'; expect(readAnswers(b).missing).toBe('a-comfort-1'); });
  it('has complete results that point at real books and downloads', () => {
    for (const t of test.types) { expect(t.days, t.title).toHaveLength(7); expect(t.questions).toHaveLength(3); for (const k of ['enemy', 'plan', 'mission', 'rule', 'proof']) expect(t[k], `${t.title} ${k}`).toBeTruthy(); for (const id of t.book_ids) expect(site.books.some((b) => b.id === id)).toBe(true); for (const s of t.resources) expect(site.resources.some((r) => r.slug === s)).toBe(true); }
  });
  it('has pages the page builder accepts exactly as they are', async () => { const { Sections } = await import('../src/lib/sections.js'); for (const p of site.pages) { const r = Sections.safeParse(p.sections); expect(r.error?.issues, p.slug).toBeUndefined(); expect(r.data, p.slug).toEqual(p.sections); } });
  it('keeps the owner’s text clean', () => { expect(JSON.stringify(site)).not.toMatch(/imunify|wp-content|undefined|&amp;amp;|[▸✔↓✅]/); });
});

it('sends old WordPress addresses to the right page', () => {
  for (const [from, to] of [['/ebook/90-day-no-excuses-journal/', '/books/90-day-journal'], ['/en/audittest/', '/audit/test'], ['/privacy-policy', '/policies/privacy'], ['/audit-results-open-door/', '/audit/results/the-open-door'], ['/en/audit', '/audit'], ['/nothing', null], ['/en', '/'], ['/constructor', null]]) expect(oldLink(from), from).toBe(to);
  for (const t of test.types) expect(site.auditTest.types.map(typeSlug)).toContain(typeSlug(t));
});

describe.skipIf(!TEST_DB_NAME)('with a database', () => {
  let app, db, folder, store, staff, support, sent = [], sendDue;
  const signIn = async (email, role) => { const { hashPassword } = await import('../src/lib/secrets.js'); await db('users').insert({ email, name: 'Staff', role, password_hash: await hashPassword(PASS), verified_at: '2026-01-01 00:00:00' }); const b = browserFor(app); await b.post('/sign-in', { email, password: PASS }); await b.get('/account/emails'); return b; };
  beforeAll(async () => {
    vi.resetModules(); folder = await fs.mkdtemp(path.join(os.tmpdir(), 'aw-growth-')); ({ db } = await emptyDatabase('_growth', { STORAGE_PATH: folder, ENCRYPTION_KEY: 'k'.repeat(40), APP_URL: '' }));
    ({ app } = await import('../src/app.js')); store = await import('../src/lib/store.js'); ({ sendDue } = await import('../src/services/outbox.js')); const { mailer } = await import('../src/services/mail.js'); mailer.transport = { sendMail: async (m) => { sent.push(m); } };
    await request(app).get('/'); staff = await signIn('manager@example.com', 'manager'); support = await signIn('support@example.com', 'support');
  }, 60000);
  afterAll(async () => { await new Promise((r) => { setTimeout(r, 200); }); await db?.destroy(); if (folder) await fs.rm(folder, { recursive: true }); });
  const mail = async (to) => { for (let i = 0; i < 40; i += 1) { await sendDue(50); if (!(await db('email_queue').where({ status: 'sending' }).first())) break; await new Promise((r) => { setTimeout(r, 25); }); } return sent.filter((m) => JSON.stringify(m.to).includes(to)); };

  it('takes the audit: result, email, record, and letters only after a second yes', async () => {
    const b = browserFor(app); await b.get('/audit/test'); const half = await b.post('/audit/test', { ...answers('emotion'), name: 'Ada', email: 'nope' }); expect(half.status).toBe(422); expect(half.text).toContain('Enter an email address'); expect(half.text).toMatch(/name="a-emotion-0" value="3" checked/);
    const r = await b.post('/audit/test', { ...answers('emotion'), name: 'Ada', email: 'Ada@Example.com', join: '1' }); expect(r.headers.location).toBe('/audit/results/the-reactor');
    const page = (await b.get('/audit/results/the-reactor')).text; for (const t of ['Ada, your Altitude Type is', 'emotional hijack', 'Day 7', 'The Nightly Reset Ritual', '30-Day War Plan', '100%', 'noindex']) expect(page).toContain(t);
    expect((await request(app).get('/audit/results/the-reactor')).text).not.toContain('Ada'); expect((await request(app).get('/audit/results/nobody')).status).toBe(404);
    expect(await db('leads').where({ email: 'ada@example.com' }).first()).toMatchObject({ source: 'audit', item: 'The Reactor', wants_letters: true });
    const [m] = await mail('ada@example.com'); expect(m.subject).toContain('The Reactor'); for (const t of ['Day 1:', '/audit/results/the-reactor', 'Yes, add me']) expect(m.text).toContain(t); expect(await db('consents').where({ email: 'ada@example.com' })).toHaveLength(0);
    const link = /\/join\/[\w-]+/.exec(m.text)[0]; await b.get(link); await b.post(link); expect((await db('consents').where({ email: 'ada@example.com' })).every((c) => c.source === 'Altitude Audit')).toBe(true); expect(await db('consents').where({ email: 'ada@example.com' })).not.toHaveLength(0);
  });
  it('leaves letters out of the email when nobody asked for them', async () => {
    const b = browserFor(app); await b.get('/audit/test'); await b.post('/audit/test', { ...answers('ego'), name: 'Quiet', email: 'quiet@example.com' }); const [m] = await mail('quiet@example.com'); expect(m.text).not.toMatch(/\/join\/|add me/); expect(m.html).not.toMatch(/\/join\/|add me|\{\{/);
  });
  it('gives a free download for an email address, here and from the email', async () => {
    const b = browserFor(app); expect((await b.get('/free-resources/boundary-arsenal/file')).headers.location).toBe('/free-resources/boundary-arsenal'); await b.get('/free-resources/boundary-arsenal');
    expect((await b.post('/free-resources/boundary-arsenal', { email: 'x' })).status).toBe(422); expect((await b.post('/free-resources/boundary-arsenal', { email: 'free@example.com' })).headers.location).toBe('/free-resources/boundary-arsenal?ready=1');
    expect((await b.get('/free-resources/boundary-arsenal?ready=1')).text).toContain('data-autostart'); const f = await b.get('/free-resources/boundary-arsenal/file'); expect(f.status).toBe(200); expect(f.body.subarray(0, 4).toString()).toBe('%PDF'); expect(f.headers['content-disposition']).toContain('Boundary Arsenal.pdf');
    expect((await db('resources').where({ slug: 'boundary-arsenal' }).first()).downloads).toBe(1); const [m] = await mail('free@example.com'), k = /\?k=([\w-]{43})/.exec(m.text)[1]; expect(JSON.stringify(await db('leads'))).not.toContain(k);
    const other = browserFor(app); expect((await other.get(`/free-resources/focus-environment?k=${'x'.repeat(43)}`)).headers.location).toBe('/free-resources/focus-environment?ready=1'); expect((await other.get('/free-resources/focus-environment/file')).status).toBe(303); await other.get(`/free-resources/focus-environment?k=${k}`); expect((await other.get('/free-resources/focus-environment/file')).status).toBe(200);
  });
  it('lets staff replace the file, hide it, and change its address', async () => {
    const pdf = Buffer.from(await makePdf(2)), row = await db('resources').where({ slug: 'focus-environment' }).first(), t = () => ({ 'X-CSRF-Token': staff.token() }), up = async (name, body) => { const s = (await staff.agent.post('/admin/media/uploads').set(t()).send({ name, size: body.length, purpose: 'resource' })).body; await staff.agent.put(`/admin/media/uploads/${s.id}?offset=0`).set(t()).type('application/octet-stream').send(body); return staff.agent.post(`/admin/media/uploads/${s.id}`).set(t()).send({ item: row.id }); };
    expect((await up('a.pdf', Buffer.from('not a pdf at all, only words'))).body.problem).toBeTruthy(); expect((await up('b.pdf', pdf)).status).toBe(200); const now = await db('resources').where({ id: row.id }).first(); expect(now.file_key).not.toContain('bundled/'); expect(Number(now.size_bytes)).toBe(pdf.length);
    const save = (more) => staff.post(`/admin/free-resources/${row.id}`, { title: 'Focus Environment', slug: 'focus-room', body: 'Text.', image: row.image, position: '5', ...more }); expect((await save({ is_active: '1' })).status).toBe(303); expect((await request(app).get('/free-resources/focus-environment')).headers.location).toBe('/free-resources/focus-room');
    await save({}); expect((await request(app).get('/free-resources/focus-room')).status).toBe(404); expect((await support.get('/admin/free-resources')).status).toBe(403); expect((await staff.post('/admin/free-resources/new', { title: 'New one', body: 'Text.', is_active: '1' })).status).toBe(422);
  });
  it('lets staff rewrite the audit, and explains mistakes', async () => {
    const form = { ...Object.fromEntries(test.options.map((o, i) => [`option-${i}`, o])) }; for (const t of test.types) for (const k of ['name', 'blurb', 'questions', 'title', 'enemy', 'intro', 'happening', 'plan', 'mission', 'rule', 'days', 'proof', 'next_step', 'resources', 'book_ids']) form[`${k}-${t.key}`] = Array.isArray(t[k]) && !['resources', 'book_ids'].includes(k) ? t[k].join('\n') : t[k];
    expect((await support.post('/admin/altitude-audit', form)).status).toBe(403); expect((await staff.post('/admin/altitude-audit', { ...form, 'questions-ego': '' })).text).toContain('Ego: Add at least one question.');
    expect((await staff.post('/admin/altitude-audit', { ...form, 'title-ego': 'The Actor', 'questions-ego': `${test.types[2].questions.join('\n')}\nA fourth question?` })).status).toBe(303); const page = (await request(app).get('/audit/test')).text; expect(page).toContain('A fourth question?'); expect((await request(app).get('/audit/results/the-actor')).status).toBe(200);
    expect(store.store.groups.audit_test.types.map((t) => t.book_ids)).toEqual(test.types.map((t) => t.book_ids)); await staff.post('/admin/altitude-audit', form);
  });
  it('lists sign-ups, exports them safely, and deletes one person completely', async () => {
    await db('leads').insert({ source: 'audit', email: 'evil@example.com', name: '=SUM(A1)', item: 'The Drifter', created_at: '2026-01-01 00:00:00' }); expect((await staff.get('/admin/signups?q=ada')).text).toContain('ada@example.com'); const csv = (await staff.get('/admin/signups/export.csv?source=audit')).text; expect(csv).toContain('ada@example.com'); expect(csv).not.toMatch(/(^|,)"?=SUM/m); expect(csv).not.toContain('free@example.com');
    expect((await support.get('/admin/signups/export.csv')).status).toBe(403); const { id } = await db('leads').where({ email: 'ada@example.com' }).first(); await staff.post('/admin/signups', { id }); expect(await db('leads').where({ email: 'ada@example.com' })).toHaveLength(0);
  });
  it('asks for the email in a pop-up, then gives the file in the same place', async () => {
    const b = browserFor(app), at = '/free-resources/boundary-arsenal', pop = { 'X-Fragment': '1' }; const list = (await b.get('/free-resources')).text; expect(list).toContain('data-free'); expect(list).toContain('id="free-popup"');
    const ask = await b.agent.get(at).set(pop); expect(ask.text).not.toContain('<html'); expect(ask.text).toContain('name="email"'); expect(ask.text).toContain('operated by Altitude Formation Inc., including updates'); expect(ask.text).toContain('href="/policies/privacy"');
    const bad = await b.agent.post(at).set(pop).type('form').send({ email: 'x' }); expect(bad.status).toBe(422); expect(bad.text).toContain('data-errors'); expect(bad.text).not.toContain('<html');
    const good = await b.agent.post(at).set(pop).type('form').send({ email: 'popup@example.com', join: '1' }); expect(good.status).toBe(200); expect(good.text).toContain('data-autostart'); expect(await db('leads').where({ email: 'popup@example.com' }).first()).toMatchObject({ source: 'resource' });
    expect((await b.agent.get(at).set(pop)).text).toContain('already have your email');
  });
  it('joins the email list only with the box ticked, from every page', async () => {
    const b = browserFor(app); for (const u of ['/shop', '/about', '/']) expect((await b.get(u)).text.match(/data-newsletter/g), u).toHaveLength(1); expect((await b.get('/cart')).text).not.toContain('data-newsletter');
    const send = (body) => b.agent.post('/newsletter').set('Accept', 'application/json').type('form').send(body); const no = await send({ email: 'list@example.com' }); expect([no.status, no.body.field]).toEqual([422, 'agree']); expect(await db('leads').where({ email: 'list@example.com' })).toHaveLength(0);
    expect((await send({ email: 'list@example.com', name: 'Lil', agree: '1' })).status).toBe(200); expect(await db('leads').where({ email: 'list@example.com' }).first()).toMatchObject({ source: 'newsletter', name: 'Lil' }); expect((await staff.get('/admin/signups?source=newsletter')).text).toContain('list@example.com');
  });
  it('puts the full partnerships part on a home page that still has the short one', async () => {
    const { importPartners } = await import('../src/db/site-import.js'), get = async () => { const v = (await db('pages').where({ slug: 'home' }).first()).sections; return typeof v === 'string' ? JSON.parse(v) : v; }, now = await get(), full = now.find((s) => s.id === 'partners');
    expect(await importPartners(db)).toBe(false); const again = () => db('settings').where({ name: 'site_import_partners' }).del(), put = (s) => db('pages').where({ slug: 'home' }).update({ sections: JSON.stringify(s) });
    const { tone, ...props } = full.props, old = now.filter((s) => s.id !== 'partners'); old.splice(old.findIndex((s) => s.id === 'free') + 1, 0, { ...full, props: { ...props, heading: 'Their heading', body: props.body.split('\n\n')[0] } });
    await put(old); await again(); expect((await Promise.all([importPartners(db), importPartners(db)])).sort()).toEqual([false, true]); const next = await get(); expect(next.map((s) => s.id)).toEqual(now.map((s) => s.id)); expect(next.find((s) => s.id === 'partners').props).toEqual({ ...full.props, heading: 'Their heading' });
    const theirs = old.map((s) => (s.id === 'partners' ? { ...s, props: { ...s.props, body: 'Their words' } } : s)); await put(theirs); await again(); await importPartners(db); expect(await get()).toEqual(theirs);
    await put(now); await store.refresh(); const html = (await request(app).get('/')).text; expect(html).toContain('Bring this work to your program, team, or community'); expect(html).toContain('It is especially relevant to youth empowerment');
  });
  it('sends the home page button to the channel, and draws the social icons', async () => {
    const { importChannel } = await import('../src/db/site-import.js'), row = () => db('pages').where({ slug: 'home' }), get = async () => { const v = (await row().first()).sections; return typeof v === 'string' ? JSON.parse(v) : v; }, now = await get(); expect(await importChannel(db)).toBe(false);
    const was = now.map((s) => (s.id === 'truth' ? { ...s, props: { ...s.props, heading: 'Theirs', cta2: { label: 'Play our reels', url: 'https://www.youtube.com/watch?v=MLpWrANjFbI' } } } : s)); await row().update({ sections: JSON.stringify(was) }); await db('settings').where({ name: 'site_import_channel' }).del(); await importChannel(db);
    expect((await get()).find((s) => s.id === 'truth').props).toMatchObject({ heading: 'Theirs', cta2: { label: 'Watch on YouTube', url: 'https://www.youtube.com/@AltitudeWithin' } }); await row().update({ sections: JSON.stringify(now) }); await store.refresh();
    const html = (await request(app).get('/')).text; expect(html).not.toContain('watch?v='); expect(Number(/© (\d{4}) /.exec(html)[1])).toBeGreaterThanOrEqual(2027); for (const n of ['Instagram', 'YouTube', 'Facebook', 'TikTok']) expect(html).toMatch(new RegExp(`aria-label="[^"]+ on ${n} \\(opens in a new tab\\)"><svg`));
  });
  it('says why organizations use the book just before how, once', async () => {
    const { importWhy } = await import('../src/db/site-import.js'), row = () => db('pages').where({ slug: 'partnership' }), get = async () => { const v = (await row().first()).sections; return typeof v === 'string' ? JSON.parse(v) : v; }, now = await get(), again = async () => { await db('settings').where({ name: 'site_import_why' }).del(); await importWhy(db); };
    expect(await importWhy(db)).toBe(false); await row().update({ sections: JSON.stringify(now.filter((s) => s.id !== 'why')) }); await again(); expect(await get()).toEqual(now); await again(); expect(await get()).toEqual(now); await store.refresh();
    const html = (await request(app).get('/partnership')).text, a = html.indexOf('Why organizations use this book'), b = html.indexOf('How organizations use this work'); expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a); expect(html.slice(a, b).match(/<h2/g)).toHaveLength(1); expect(html).toContain('deeper reflection, sharper thinking');
  });
  it('takes the closing words off the home page and the book page, and leaves the partnership page', async () => {
    const { removeClosing } = await import('../src/db/site-import.js'), words = 'No miracle has come to build the life you keep postponing.', text = (v) => (typeof v === 'string' ? v : JSON.stringify(v)), row = () => db('pages').where({ slug: 'home' }), book = () => db('books').where({ slug: 'no-excuses-no-miracles' });
    expect(await removeClosing(db)).toBe(false); const now = JSON.parse(text((await row().first()).sections)), kept = JSON.parse(text((await book().first()).details));
    await row().update({ sections: JSON.stringify([...now.slice(0, 3), { id: 'closing', type: 'statement', is_hidden: false, props: { heading: words, body: 'x' } }, ...now.slice(3)]) }); await book().update({ details: JSON.stringify({ ...kept, closing: { heading: words, body: 'x' } }) }); await db('settings').where({ name: 'site_remove_closing' }).del(); await removeClosing(db); await store.refresh();
    expect(JSON.parse(text((await row().first()).sections))).toEqual(now); expect(JSON.parse(text((await book().first()).details))).toEqual(kept); for (const [u, n] of [['/', 1], ['/books/no-excuses-no-miracles', 1], ['/partnership', 2]]) expect((await request(app).get(u)).text.split(words), u).toHaveLength(n);
  });
  it('tells readers everywhere about delivery, over our first draft only', async () => {
    const { importDelivery } = await import('../src/db/site-import.js'), row = () => db('pages').where({ slug: 'policies/delivery' }), get = async () => { const v = (await row().first()).sections; return typeof v === 'string' ? JSON.parse(v) : v; }, now = await get(), again = async () => { await db('settings').where({ name: 'site_import_delivery' }).del(); await importDelivery(db); }, put = (html) => row().update({ sections: JSON.stringify(now.map((s) => (s.type === 'rich_text' ? { ...s, props: { html } } : s))) });
    await put('<h2>Where we deliver</h2><p>Every state in Nigeria and the Federal Capital Territory, and a list of countries abroad.</p><h2>What it costs</h2><p>The price depends on where you are, how heavy the parcel is and how fast you want it. Checkout shows each choice with its price and expected dates before you pay.</p><h2>Free delivery</h2><p>Standard delivery in Nigeria is free on larger orders. Your cart tells you how close you are.</p><h2>Following your parcel</h2><p>Use your order number and email on the <a href="/track">tracking page</a>.</p><h2>Outside Nigeria</h2><p>Your country may charge import tax. That is paid by the person receiving the parcel.</p>'); await again(); expect(await get()).toEqual(now);
    { const { importShipping } = await import('../src/db/site-import.js'); await put('<p>Where we deliver We post printed books across Africa and to many countries beyond it. Every country we deliver to is listed at the end of this page. If yours is not there, write to us before you order. Ebooks need no delivery. They are ready as soon as you pay, wherever you are. What it costs The price depends on where you are, how heavy the parcel is and how fast you want it. For international orders you can choose tracked airmail or a faster international courier. Checkout shows each choice with its price and expected dates before you pay. Import tax and customs When a parcel crosses a border, the country it arrives in may charge import tax or customs fees. These are not part of our price. They are paid by the person receiving the parcel. Customs checks can also add to the delivery time. Free delivery Larger orders sent within Nigeria get free standard delivery. Your cart tells you how close you are. For every other country, the price is the one shown at checkout. Following your parcel Use your order number and email on the tracking page . Many copies at once For a school, team, program or event in any country, tell us what you need and we will send you a price.</p>'); await db('settings').where({ name: 'site_import_shipping' }).del(); await importShipping(db); expect(await get()).toEqual(now); }
    { const { importOwnDelivery } = await import('../src/db/site-import.js'), flag = async () => { const v = (await row().first()).details; return (typeof v === 'string' ? JSON.parse(v) : v)?.is_draft_policy; }; await put('<p>Where we ship We ship printed books across the world. Every country we ship to is listed at the end of this page. If yours is not there, write to us before you order. Ebooks need no shipping. They are ready as soon as you pay, wherever you are. What it costs The price depends on where you are, how heavy the parcel is and how fast you want it. Checkout shows each choice with its price and expected dates before you pay. Shipping charges Shipping is charged on every order of printed books, whatever its size and wherever it is going. It is added to the price of the books at checkout, so you see the full amount before you pay. Import tax and customs When a parcel crosses a border, the country it arrives in may charge import tax or customs fees. These are not part of our price. They are paid by the person receiving the parcel. Customs checks can also add to the delivery time. Following your parcel Use your order number and email on the tracking page . Many copies at once For a school, team, program or event in any country, tell us what you need and we will send you a price.</p>'); await row().update({ details: JSON.stringify({ is_draft_policy: true }) }); await db('settings').where({ name: 'site_import_own_delivery' }).del(); await importOwnDelivery(db); expect(await get()).toEqual(now); expect(await flag()).toBeFalsy(); }
    await put('<p>Ours</p>'); await again(); expect((await get()).find((s) => s.type === 'rich_text').props.html).toBe('<p>Ours</p>'); await row().update({ sections: JSON.stringify(now) }); await store.refresh();
    const t = (await request(app).get('/policies/delivery')).text; expect(t.replace(/<[^>]+>/g, ' ')).not.toMatch(/\bpost\b|free delivery|[Ff]ree standard/); expect(t).not.toContain('must check this page'); expect(t.indexOf('Countries we ship to')).toBeGreaterThan(t.indexOf('tailored quotation')); for (const x of ['destinations worldwide', 'href="/partnership#write"', 'Ghana', 'Rwanda', 'Jamaica', 'Japan', 'New Zealand']) expect(t).toContain(x);
  });
  it('puts the closing words before the partnership form, once', async () => {
    const { importClosingPartners } = await import('../src/db/site-import.js'), row = () => db('pages').where({ slug: 'partnership' }), get = async () => { const v = (await row().first()).sections; return typeof v === 'string' ? JSON.parse(v) : v; }, now = await get(), again = async () => { await db('settings').where({ name: 'site_import_closing_partners' }).del(); await importClosingPartners(db); };
    expect(await importClosingPartners(db)).toBe(false); await row().update({ sections: JSON.stringify(now.filter((s) => s.id !== 'closing')) }); await again(); await again(); expect(await get()).toEqual(now); await store.refresh();
    const t = (await request(app).get('/partnership')).text, a = t.indexOf('No miracle has come to build the life you keep postponing.'); expect(a).toBeGreaterThan(t.indexOf('How organizations use this work')); expect(t.indexOf('id="write"')).toBeGreaterThan(a); expect(t).toContain('href="#write"');
  });
  it('renames the cheaper way to ship abroad, once', async () => {
    const { renameAirmail } = await import('../src/db/site-import.js'), rate = () => db('delivery_rates').where({ id: 'world-tracked' }), name = async () => (await rate().first()).name;
    expect(await name()).toBe('Standard international shipping'); await rate().update({ name: 'Tracked airmail' }); expect(await renameAirmail(db)).toBe(false); await db('settings').where({ name: 'site_rename_airmail' }).del(); await renameAirmail(db); expect(await name()).toBe('Standard international shipping'); await store.refresh();
  });
  it('says doesn’t in the hero, once', async () => {
    const { shortenHook } = await import('../src/db/site-import.js'), row = () => db('books').where({ slug: 'no-excuses-no-miracles' }), text = (v) => (typeof v === 'string' ? v : JSON.stringify(v)), was = await row().first(), key = 'hook' in was ? 'hook' : 'details', old = text(was[key]).replace('that doesn’t comfort', 'that does not comfort'); expect(old).not.toBe(text(was[key]));
    await row().update({ [key]: old }); expect(await shortenHook(db)).toBe(false); await db('settings').where({ name: 'site_shorten_hook' }).del(); await shortenHook(db); await store.refresh();
    const t = (await request(app).get('/')).text; expect(t).toContain('Work that doesn’t comfort illusion, but confronts it.'); expect(t).not.toContain('Work that does not comfort');
  });
  it('says on the book page where the delivery cost and date appear', async () => { expect((await request(app).get('/books/no-excuses-no-miracles')).text).toContain('Delivery cost and estimated shipping date appear at checkout.'); });
  it('opens social links and the author\'s site in a new tab, and no link of our own', async () => {
    let seen = 0; for (const p of ['/', '/authors/duke-ofotare', '/books/no-excuses-no-miracles', ...(await db('pages').where({ status: 'published' }).whereNot({ slug: 'home' }).pluck('slug')).map((x) => `/${x}`)]) for (const [a] of (await request(app).get(p)).text.matchAll(/<a [^>]*>/g)) { const social = /href="https:\/\/(www\.(instagram|youtube|facebook|tiktok)|dukeofotare)\.com/.test(a); seen += social; expect(a.includes('target="_blank"'), `${p} ${a}`).toBe(social); if (social) expect(a).toContain('rel="noopener"'); }
    expect(seen).toBeGreaterThan(4);
  });
  it('writes the home page the owner\'s way, once', async () => {
    const imports = await import('../src/db/site-import.js'), row = () => db('pages').where({ slug: 'home' }), get = async () => { const v = (await row().first()).sections; return typeof v === 'string' ? JSON.parse(v) : v; }, now = await get();
    for (const [run, name, old, better] of [['importKicker', 'site_import_kicker', 'Pain, purpose, passport', 'PAIN | PURPOSE | PASSPORT'], ['importHeadings', 'site_import_headings', 'Books, journals, and field guides', 'Books, journals, and more'], ['importHeadings', 'site_import_headings', 'Books, journals and field guides', 'Books, journals, and more'], ['importHeadings', 'site_import_headings', 'You do not need another', 'You don’t need another'], ['importResistant', 'site_import_resistant', 'more dangerous to', 'more resistant to']]) {
      await row().update({ sections: JSON.stringify(now).replace(better, old) }); expect(await imports[run](db)).toBe(false); await db('settings').where({ name }).del(); await imports[run](db); expect(await get()).toEqual(now); await store.refresh(); expect((await request(app).get('/')).text).toContain(better);
    }
  });
  it('says ineffective in About the book, once', async () => {
    const { importIneffective } = await import('../src/db/site-import.js'), row = () => db('books').where({ slug: 'no-excuses-no-miracles' }), was = await row().first(), key = 'description' in was ? 'description' : 'details', text = typeof was[key] === 'string' ? was[key] : JSON.stringify(was[key]), old = text.replace('keep leaders ineffective', 'keep leaders unserious'); expect(old).not.toBe(text);
    await row().update({ [key]: old }); expect(await importIneffective(db)).toBe(false); await db('settings').where({ name: 'site_import_ineffective' }).del(); await importIneffective(db); await store.refresh(); const t = (await request(app).get('/books/no-excuses-no-miracles')).text; expect(t).toContain('keep leaders ineffective'); expect(t).not.toContain('leaders unserious');
  });
  it('spells eBook one way in the pages staff can edit', async () => {
    const { importEbookSpelling } = await import('../src/db/site-import.js');
    for (const slug of ['contact', 'policies/refunds']) { const row = () => db('pages').where({ slug }), get = async () => { const v = (await row().first()).sections; return typeof v === 'string' ? JSON.parse(v) : v; }, now = await get(), old = JSON.stringify(now).replaceAll('eBook', 'ebook'); expect(old).not.toBe(JSON.stringify(now)); await row().update({ sections: old }); await db('settings').where({ name: `site_import_ebook_${slug}` }).del(); await importEbookSpelling(db); expect(await get()).toEqual(now); }
    await store.refresh(); expect((await request(app).get('/contact')).text).toContain('I ordered the eBook but did not get it');
  });
  it('always ends the title in a full stop', async () => {
    const { importFullStop } = await import('../src/db/site-import.js'), row = () => db('books').where({ slug: 'no-excuses-no-miracles' }), was = await row().first(), key = 'description' in was ? 'description' : 'details', text = typeof was[key] === 'string' ? was[key] : JSON.stringify(was[key]), old = text.replace('No Miracles. is a brutal', 'No Miracles is a brutal'); expect(old).not.toBe(text);
    await row().update({ [key]: old }); expect(await importFullStop(db)).toBe(false); await db('settings').where({ name: 'site_import_full_stop' }).del(); await importFullStop(db); await store.refresh();
    for (const u of ['/', '/books/no-excuses-no-miracles', '/authors/duke-ofotare', '/partnership', '/about']) expect((await request(app).get(u)).text, u).not.toMatch(/No Excuses\.? No Miracles(?!\.)/);
  });
  it('changes phrases of About the book, in order and once', async () => {
    const { BOOK_WORDS, NATIONS, importBookWords, importExploit, importNations } = await import('../src/db/site-import.js'), row = () => db('books').where({ slug: 'no-excuses-no-miracles' }), was = await row().first(), key = 'description' in was ? 'description' : 'details', text = (v) => (typeof v === 'string' ? v : JSON.stringify(v)), now = text(was[key]);
    const steps = [[importExploit, 'site_import_exploit', [['easier to control.', 'easier to exploit.']]], [importBookWords, 'site_import_book_words', BOOK_WORDS], [importNations, 'site_import_nations', NATIONS]];
    let old = now; for (const [, , pairs] of steps.toReversed()) for (const [from, to] of pairs) { expect(old).toContain(to); old = old.replace(to, from); } await row().update({ [key]: old });
    for (const [run, name] of steps) { expect(await run(db)).toBe(false); await db('settings').where({ name }).del(); await run(db); } expect(text((await row().first())[key])).toBe(now); await store.refresh();
    expect((await request(app).get('/books/no-excuses-no-miracles')).text).toContain('leads to weak institutions, broken communities, and vulnerable nations.');
  });
  it('names what is in the bundle, once', async () => {
    const { importBundleLine } = await import('../src/db/site-import.js'), row = () => db('books').where({ slug: 'no-excuses-no-miracles-bundle' }), line = async () => (await row().first()).subtitle, now = 'The book, journal, guide and answer key', again = async () => { await db('settings').where({ name: 'site_import_bundle_line' }).del(); await importBundleLine(db); };
    expect(await line()).toBe(now); await row().update({ subtitle: 'The book, the journal and both guides' }); expect(await importBundleLine(db)).toBe(false); await again(); expect(await line()).toBe(now); await row().update({ subtitle: 'Theirs' }); await again(); expect(await line()).toBe('Theirs'); await row().update({ subtitle: now }); await store.refresh(); expect((await request(app).get('/books/no-excuses-no-miracles-bundle')).text).toContain(now);
  });
  it('changes two sentences on the bundle page, once', async () => {
    const { importBundleWords } = await import('../src/db/site-import.js'), row = () => db('books').where({ slug: 'no-excuses-no-miracles-bundle' }), was = await row().first(), hook = 'This bundle consists of the book, the 90-Day Journal, the Discussion Guide and the Facilitator Answer Key.'; expect(was.hook).toBe(hook); expect(was.description).toContain('needed to take charge of your mind and achieve lasting success through');
    await row().update({ hook: 'The book, the 90-Day Journal, the Discussion Guide and the Facilitator Answer Key, together.', description: was.description.replace('needed to take charge of your mind and achieve lasting success through', 'needed to achieve lasting success through') }); expect(await importBundleWords(db)).toBe(false); await db('settings').where({ name: 'site_import_bundle_words' }).del(); await importBundleWords(db); const now = await row().first(); expect([now.hook, now.description]).toEqual([was.hook, was.description]);
    await store.refresh(); const t = (await request(app).get('/books/no-excuses-no-miracles-bundle')).text; expect(t).toContain(hook); expect(t).toContain('needed to take charge of your mind and achieve lasting success through');
  });
  it('changes the end of the bundle description, in order and once', async () => {
    const { BUNDLE_END, BUNDLE_LAST, BUNDLE_SYSTEM, BUNDLE_WHO, importBundleEnd, importBundleLast, importBundleSystem, importBundleWho } = await import('../src/db/site-import.js'), row = () => db('books').where({ slug: 'no-excuses-no-miracles-bundle' }), now = (await row().first()).description, steps = [[importBundleEnd, 'site_import_bundle_end', BUNDLE_END], [importBundleSystem, 'site_import_bundle_system', BUNDLE_SYSTEM], [importBundleWho, 'site_import_bundle_who', BUNDLE_WHO], [importBundleLast, 'site_import_bundle_last', BUNDLE_LAST]];
    let old = now; for (const [, , pairs] of steps.toReversed()) for (const [from, to] of pairs) { expect(old).toContain(to); old = old.replace(to, from); } await row().update({ description: old });
    for (const [run, name] of steps) { expect(await run(db)).toBe(false); await db('settings').where({ name }).del(); await run(db); } expect((await row().first()).description).toBe(now); await store.refresh();
    const t = (await request(app).get('/books/no-excuses-no-miracles-bundle')).text; for (const x of ['<strong>Across every resource</strong>', 'a complete mind ownership and growth system for lasting transformation.', 'refusing to surrender to inherited beliefs,', 'Become the architect of your own mind.']) expect(t).toContain(x);
  });
  it('makes the owner’s list of corrections, once, and leaves other words alone', async () => {
    const { FIXES, importFixes } = await import('../src/db/site-import.js'), names = ['contact', 'free-resources', 'audit', 'home', 'war'].map((n) => `site_import_fixes_${n}`).concat('site_import_fixes'), see = async (u) => (await request(app).get(u)).text;
    const CHECK = [['/contact', 'section below.', 'Write to us about speaking'], ['/contact', 'Frequently Asked Questions', 'Common questions'], ['/about', 'intellectual clarity that transforms', 'kind of seriousness that can actually alter'], ['/free-resources', 'Submit your email once', 'Give your email once'], ['/categories/mind-and-society', 'Confronting beliefs,', 'Arguments about belief'], ['/categories/guides-and-journals', 'Journals and tools that turn', 'playbooks and workbooks'], ['/', 'We publish ideas and develop practical tools', 'To empower individuals globally'], ['/audit', '7-day action plan', '7-day prescription'], ['/', 'href="/blog"', 'href="/journal"'], ['/books/no-excuses-no-miracles', 'institutions, and cohorts that', 'serious cohorts'], ['/books/30-day-war-plan', 'This is the drill that trains you.', 'the fire that wakes you up']];
    const good = async () => { for (const [u, now, old] of CHECK) { const t = await see(u); expect(t, u).toContain(now); expect(t, u).not.toContain(old); } expect(await see('/contact')).toMatch(/href="#(s\d+)">FAQ<\/a>[\s\S]*id="\1"/); };
    await good();
    const put = async (table, column, from, to) => db(table).update({ [column]: db.raw('REPLACE(??, ?, ?)', [column, from, to]) });
    for (const [from, to] of FIXES.pages) await put('pages', 'sections', to.replace(/^"heading":/, '"heading": '), from.replace(/^"heading":/, '"heading": ')); for (const [from, to] of FIXES.pages) await put('pages', 'sections', to, from);
    for (const [from, to] of FIXES.categories) await db('categories').where({ description: to }).update({ description: from });
    const m = JSON.parse(JSON.stringify(store.store.menus).replaceAll('"/blog"', '"/journal"')), had = await db('settings').where({ name: 'company' }).first(); await db('settings').insert({ name: 'company', value: JSON.stringify({ about: FIXES.about[0] }) }).onConflict('name').merge(); await db('settings').where({ name: 'menus' }).update({ value: JSON.stringify(m) });
    const war = await db('books').where({ slug: '30-day-war-plan' }).first(); await db('books').where({ id: war.id }).update({ description: war.description.replace('<p>This is the drill', `${FIXES.war[0][0]}<p>This is the drill`) });
    await store.refresh(); expect(await see('/contact')).toContain('Common questions'); expect(await see('/')).toContain('To empower individuals'); expect(await see('/books/30-day-war-plan')).toContain('fire that wakes you up');
    expect(await importFixes(db)).toBe(false); await db('settings').whereIn('name', names).del(); await importFixes(db); await store.refresh(); await good();
    await db('categories').where({ slug: 'mind-and-society' }).update({ description: 'Theirs' }); await db('settings').whereIn('name', names).del(); await importFixes(db); expect((await db('categories').where({ slug: 'mind-and-society' }).first()).description).toBe('Theirs'); await db('categories').where({ slug: 'mind-and-society' }).update({ description: FIXES.categories[0][1] });
    await db('settings').where({ name: 'company' }).del(); if (had) await db('settings').insert(had); await store.refresh();
  });
  it('keeps drafts out of the sitemap, and says when a page changed', async () => {
    const map = async () => (await request(app).get('/sitemap.xml')).text, book = '/books/90-day-journal<'; expect(await map()).toContain(book); expect(await map()).toMatch(/90-day-journal<\/loc><lastmod>\d{4}-\d\d-\d\d</); expect(await map()).not.toContain('/blog<');
    await db('books').where({ slug: '90-day-journal' }).update({ status: 'draft' }); await db('pages').where({ slug: 'my-story' }).update({ status: 'draft' }); await store.refresh(); expect(await map()).not.toContain(book); expect(await map()).not.toContain('/my-story<');
    await db('books').where({ slug: '90-day-journal' }).update({ status: 'published' }); await db('pages').where({ slug: 'my-story' }).update({ status: 'published' }); await store.refresh(); expect(await map()).toContain('/my-story<');
  });
  it('brings back the old link-in-bio page, once', async () => {
    const { importBio } = await import('../src/db/site-import.js'), row = () => db('pages').where({ slug: 'link-in-bio' }), now = JSON.parse(JSON.stringify((await row().first()).sections)), see = async (q = '') => (await request(app).get(`/link-in-bio${q}`)).text;
    const old = [{ id: 's1', type: 'page_header', is_hidden: false, props: { heading: 'Duke Ofotare', body: 'x', tone: 'night' } }, { id: 's2', type: 'link_list', is_hidden: false, props: { heading: '', items: [] } }];
    await row().update({ sections: JSON.stringify(old) }); expect(await importBio(db)).toBe(false); await db('settings').where({ name: 'site_import_bio' }).del(); await importBio(db); await store.refresh(); const back = (await row().first()).sections; expect(typeof back === 'string' ? JSON.parse(back) : back).toEqual(typeof now === 'string' ? JSON.parse(now) : now);
    const home = await see(); for (const x of ['New release', 'no-excuses-no-miracles-400.webp', 'Buy the book', 'For serious readers', 'data-theme="dark"']) expect(home).toContain(x); expect(home).not.toMatch(/<header|<footer|LinkedIn/);
    expect(await see('?tab=about')).toContain('What you will find inside'); expect(await see('?tab=bulk')).toContain('Request bulk pricing'); expect(await see('?tab=social')).toMatch(/@altitudewithin[\s\S]*dukeofotare\.com/); expect(await see('?tab=<x>&tab=y')).toContain('Buy the book'); expect(await see('?tab=about')).toMatch(/rel="canonical" href="[^"?]+link-in-bio"/);
  });
  it('takes a partnership request into quotes, by email too', async () => {
    const b = browserFor(app); await b.get('/partnership'); expect((await b.post('/partnership', { contact: 'Ada' })).status).toBe(422);
    const r = await b.post('/partnership', { contact: 'Ada', organisation: 'River School', email: 'school@example.com', phone: '+234 803 000 0000', kind: 'University or school', amount: '100 to 249', uses: ['Youth program', '<script>'], message: 'For our final year.' }); expect(r.text).toContain('We have your request');
    const q = await db('quotes').where({ organisation: 'River School' }).first(); expect(q).toMatchObject({ copies: 100, status: 'new' }); expect(q.notes).toContain('For: Youth program'); expect(q.notes).not.toContain('script'); const page = (await staff.get(`/admin/quotes/${q.id}`)).text; expect(page).toContain('Reply by email'); expect((await staff.post(`/admin/quotes/${q.id}`, { action: 'send', total: '1' })).status).toBe(422); expect((await mail('info@altitudewithin.com')).some((m) => m.text.includes('River School'))).toBe(true);
  });
  it('edits questions on a book, the menu button and the company line', async () => {
    const { questions } = await import('../src/services/editor.js'); expect(questions.parse('Is it long?\nNo.\nNot at all.\n\n\nIs it hard?\nYes.')).toEqual([{ q: 'Is it long?', a: 'No. Not at all.' }, { q: 'Is it hard?', a: 'Yes.' }]); expect(questions.safeParse('Only a question?').success).toBe(false);
    await staff.post('/admin/pages/menus', { where: 'header', column: '', label: ['Books'], url: ['/shop'], button_label: 'Write to us', button_url: '/contact' }); expect((await request(app).get('/')).text).toContain('Write to us');
  });

  describe('a shop that was already running', () => {
    const old = { title: 'About', seo: { title: 'About', description: 'Old' }, sections: [{ id: 's1', type: 'page_header', is_hidden: false, props: { heading: 'Old words', body: '', tone: 'gold' } }] };
    it('gains the books, pages and menus, and keeps what staff changed', async () => {
      const { importSite } = await import('../src/db/site-import.js'), { JACKET } = await import('../src/data/no-excuses.js'), json = JSON.stringify; expect(await importSite(db)).toBe(false);
      // Back to how such a shop looked: no new books, old prices, one page edited.
      await db('related_books').del(); await db('book_authors').whereNot({ book_id: 13 }).del(); await db('book_formats').whereNot({ book_id: 13 }).del(); await db('books').whereNot({ id: 13 }).del(); await db('settings').whereIn('name', ['site_import', 'audit_test']).del(); await db('resources').del(); await db('pages').whereIn('slug', ['audit', 'partnership', 'my-story']).del();
      await db('books').insert({ id: 101, slug: 'their-own-book', title: 'Their own book', category_id: 5, status: 'draft', cover_color: '#333333' }); for (const [type, p] of [['physical', 1500000], ['ebook', 725000], ['audiobook', 950000], ['complete', 2500000]]) await db('book_formats').where({ book_id: 13, type }).update({ price_kobo: p, is_active: true }); await db('books').where({ id: 13 }).update({ description: JACKET });
      const about = await db('pages').where({ slug: 'about' }).first(), contact = await db('pages').where({ slug: 'contact' }).first(), cols = { title: old.title, seo: json(old.seo), sections: json(old.sections) }; await db('pages').whereIn('id', [about.id, contact.id]).update(cols); await db('page_versions').del(); await db('page_versions').insert({ page_id: contact.id, kind: 'published', content: json(old), created_at: '2026-01-01 00:00:00' });
      await db('settings').where({ name: 'menus' }).update({ value: json({ header: [{ label: 'Ours', url: '/shop' }], footer: [] }) }); await db('settings').where({ name: 'store' }).update({ value: json({ ...store.store.groups.store, tagline: 'Their line', support_email: '' }) });
      expect((await Promise.all([importSite(db), importSite(db)])).sort()).toEqual([false, true]); await store.refresh();
      const bundle = store.store.books.find((b) => b.slug === 'no-excuses-no-miracles-bundle'); expect(bundle.id).not.toBe(101); expect(store.store.books.find((b) => b.id === 101).title).toBe('Their own book'); expect(store.store.books.find((b) => b.slug === 'no-excuses-field-workbook').status).toBe('draft');
      const formats = Object.fromEntries((await db('book_formats').where({ book_id: 13 })).map((f) => [f.type, [Number(f.price_kobo), f.is_active]])); expect(formats).toEqual({ physical: [150000, true], ebook: [725000, true], audiobook: [950000, false], complete: [2500000, false] });
      const pages = Object.fromEntries(store.store.pages.map((p) => [p.slug, p])); expect(json(pages.about.sections)).toContain('truth, discipline'.slice(0, 5)); expect(json(pages.about.sections)).not.toContain('Old words'); expect(json(pages.contact.sections)).toContain('Old words'); expect(await db('page_versions').where({ page_id: contact.id, kind: 'draft' })).toHaveLength(1); expect(await db('page_versions').where({ page_id: about.id })).toHaveLength(2);
      const hero = pages.home.sections.find((s) => s.type === 'book_grid'); if (hero) expect(hero.props.book_ids.every((id) => store.store.books.some((b) => b.id === id && b.title !== 'Their own book'))).toBe(true);
      expect(store.store.menus.header.map((l) => l.url)).toEqual(['/shop', '/audit', '/free-resources']); expect(store.store.groups.store).toMatchObject({ tagline: 'Their line', support_email: 'info@altitudewithin.com' }); expect(store.store.books.find((b) => b.id === 13).description).toContain('confrontation');
      for (const u of ['/', '/shop', '/about', '/audit', '/audit/test', '/partnership', '/free-resources', '/books/no-excuses-no-miracles-bundle', '/books/no-excuses-no-miracles']) expect((await request(app).get(u)).status, u).toBe(200); expect(await importSite(db)).toBe(false);
    });
  });
});
