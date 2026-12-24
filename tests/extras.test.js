// Reader, saved places, names on PDFs, reader prices, signatures and scripts.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DOMAIN, inlineScripts, scriptsFor, widen } from '../src/lib/embeds.js';
import { letters, markPdf } from '../src/lib/pdf-mark.js';
import { browserFor, emptyDatabase, TEST_DB_NAME } from './database.js';
import { makeEpub, makePdf } from './fixtures.js';

describe('rules for outside scripts', () => {
  const s = (o) => ({ is_active: true, is_test: false, include: '*', exclude: '/checkout*', domains: '', code: '', ...o }), on = (rule, address, staff = false) => scriptsFor([s(rule)], address, staff).length === 1;
  it('shows a script only where it belongs', () => {
    expect(on({}, '/')).toBe(true); expect(on({}, '/checkout')).toBe(false); expect(on({ include: '/, /shop*' }, '/shop/x')).toBe(true); expect(on({ include: '/, /shop*' }, '/books/x')).toBe(false); expect(on({ include: '/about' }, '/About/')).toBe(true); expect(on({ is_active: false }, '/')).toBe(false); expect(on({ is_test: true }, '/')).toBe(false); expect(on({ is_test: true }, '/', true)).toBe(true);
    for (const p of ['/admin', '/Admin/books', '//admin', '/%61dmin', '/sign-in', '/SIGN-IN/', '/forgot-password', '/reset-password/x', '/account/security', '/pay/token', '/d/token', '/u/token', '/join/x', '/order/complete', '/read/1', '/setup', '/%E0%A4%A']) expect(on({ exclude: '' }, p), p).toBe(false);
  });
  it('opens the policy for named domains and exact inline code, and nothing more', () => {
    const code = '<!-- x --><script src="https://a.example.com/x.js"></script>\n<script type="text/javascript">var a = 1;</script>', policy = widen("default-src 'self';script-src 'self' 'sha256-abc';style-src 'self';connect-src 'self'", [s({ code, domains: "chat.example.com, *.cdn.example.com, *, https://x, 'unsafe-eval', a.b;script-src *" })]);
    expect(inlineScripts(code)).toEqual(['var a = 1;']); const script = /script-src ([^;]*)/.exec(policy)[1]; expect(script).toBe(`'self' 'sha256-abc' https://chat.example.com https://*.cdn.example.com 'sha256-${crypto.createHash('sha256').update('var a = 1;').digest('base64')}'`); expect(policy).toContain('wss://chat.example.com'); expect(policy).not.toContain('unsafe-eval'); expect(policy.match(/script-src/g)).toHaveLength(1);
    for (const bad of ['*', '*.com', 'localhost', 'a b.com', "'self'", 'data:', 'x.com;y']) expect(DOMAIN.test(bad), bad).toBe(false);
  });
});
describe('a name on a PDF', () => {
  it('marks every page, whichever way it is turned', async () => {
    const src = await PDFDocument.load(await makePdf(4)); src.getPages().forEach((p, i) => p.setRotation({ type: 'degrees', angle: i * 90 })); const before = Buffer.from(await src.save()), out = await PDFDocument.load(await markPdf(before, { name: 'Adébáyọ̀ Ọlá', number: 'AW-1' })); expect(out.getPageCount()).toBe(4); expect((await out.save()).length).toBeGreaterThan(before.length);
  });
  it('keeps the dots and accents of a name, and copes with letters it cannot draw', async () => {
    const f = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica), set = new Set(f.getCharacterSet()), known = (c) => set.has(c.codePointAt(0)), say = (t) => letters(t, known).map((l) => `${l.char}${l.above}${l.below ? '.' : ''}`).join('');
    expect(say('Adébáyọ̀')).toBe('Adébáyò.'); expect(say('Ṣadé Ńnamdi')).toBe('S.adé N´namdi'); expect(say('Ɗanladi')).toBe('Danladi'); expect(say('山田')).toBe(''); await expect(markPdf(await makePdf(1), { name: '山田', number: 'AW-2' })).resolves.toBeTruthy();
  });
});

const PASS = 'a quiet climb upward', URL = 'https://shop.example';
let app, db, dir, reader, owner, copies, refresh, files = {};
const buy = async (email, items, { user = null, owned = null, d = undefined, name = 'Ada Reader', g = null } = {}) => {
  const { createOrder, settleFree } = await import('../src/services/commerce.js'), { priceCart } = await import('../src/services/cart.js'), totals = await priceCart({ i: items.map(([id, type]) => [id, type, 1]), c: '', g, d }, { owned, country: 'NG', state: 'Lagos' });
  const o = await createOrder({ totals: { ...totals, total_kobo: 0 }, details: { address: 'x', state: 'Lagos' }, email, name, user }); await settleFree(o.id, URL); return { order: await db('orders').where({ id: o.id }).first(), totals };
};
const person = async (email, role = 'customer') => { const { hashPassword } = await import('../src/lib/secrets.js'), [id] = await db('users').insert({ email, name: 'Test Person', role, password_hash: await hashPassword(PASS), verified_at: '2026-01-01 00:00:00' }), b = browserFor(app); await b.post('/sign-in', { email, password: PASS }); await b.get('/account/emails'); return Object.assign(b, { id }); };
const guest = async (order_id) => { const { newLink } = await import('../src/services/outbox.js'), b = browserFor(app); await b.get(`/d/${await newLink(order_id, 'browser')}`); return b; };
const setting = async (group, value) => { await db('settings').insert({ name: group, value: JSON.stringify(value) }).onConflict('name').merge(); await refresh(); };

describe.skipIf(!TEST_DB_NAME)('extras', () => {
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aw-extras-')); await fs.mkdir(path.join(dir, 'private'), { recursive: true });
    ({ db } = await emptyDatabase('_more', { ENCRYPTION_KEY: 'k'.repeat(40), STORAGE_PATH: dir })); ({ app } = await import('../src/app.js')); ({ refresh } = await import('../src/lib/store.js')); copies = await import('../src/services/copies.js'); await request(app).get('/'); await (await import('../src/db/seed.js')).seedDemo(db);
    const add = async (book_id, kind, name, mime, data) => { await (await import('../src/services/storage.js')).save('private', name, data); const [id] = await db('book_files').insert({ book_id, kind, title: name, file_key: name, mime, size_bytes: data.length, crc32: 1 }); return id; };
    files = { epub: await add(1, 'epub', 'one.epub', 'application/epub+zip', makeEpub()), pdf: await add(1, 'pdf', 'one.pdf', 'application/pdf', await makePdf()), audio: await add(1, 'audio', 'one.mp3', 'audio/mpeg', Buffer.from('ID3 sound')), pdf2: await add(2, 'pdf', 'two.pdf', 'application/pdf', await makePdf(1)), broken: await add(3, 'pdf', 'three.pdf', 'application/pdf', Buffer.from('%PDF-1.4 nonsense')) };
    await refresh(); reader = await person('reader@example.com'); owner = await person('owner@example.com', 'super_admin');
  }, 60000);
  beforeEach(async () => { await db?.('rate_limits').del(); });
  afterAll(async () => { await new Promise((r) => { setTimeout(r, 200); }); await db?.destroy(); if (dir) await fs.rm(dir, { recursive: true, force: true }); });

  it('opens the reader for the owner and a private link, and for nobody else', async () => {
    expect((await reader.get('/read/1')).status).toBe(403); expect((await request(app).get(`/files/${files.epub}/read`)).status).toBe(403); const { order } = await buy('reader@example.com', [[1, 'ebook'], [1, 'audiobook'], [2, 'ebook']], { user: { id: reader.id } });
    const page = await reader.get('/read/1'); expect(page.status).toBe(200); expect(page.text).toContain(`data-src="/files/${files.epub}/read"`); expect(page.text).toContain('data-token="'); const got = await reader.agent.get(`/files/${files.epub}/read`).buffer(true).parse((r, cb) => { const c = []; r.on('data', (x) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); }); expect(got.headers['content-disposition']).toBe('inline'); expect(got.body.equals(makeEpub())).toBe(true); expect(got.headers['cache-control']).toContain('no-store');
    const g = await guest(order.id), p = await g.get('/read/1'); expect(p.status).toBe(200); expect(p.text).not.toContain('data-token'); expect((await reader.get('/read/2')).headers.location).toBe(`/files/${files.pdf2}/read`); expect((await reader.get('/read/99')).status).toBe(404); expect((await reader.get(`/files/${files.audio}/read`)).status).toBe(404);
  });
  it('remembers the place, only for owners, and shows it in the library', async () => {
    const at = (b, id, v) => b.agent.post(`/progress/${id}`).type('form').send({ _csrf: b.token(), kind: 'ebook', spot: '1:0.5', percent: '62.7', label: 'Second wind', ...v }); expect((await at(reader, 1)).status).toBe(204); expect((await at(reader, 5)).status).toBe(403); expect((await at(reader, 1, { spot: '<b>' })).status).toBe(422); expect((await at(reader, 1, { _csrf: 'x' })).status).toBe(403); expect((await request(app).post('/progress/1').type('form').send({ kind: 'ebook', spot: '1', percent: 1 })).status).toBe(401);
    expect((await reader.get('/read/1')).text).toContain('data-spot="1:0.5"'); let lib = (await reader.get('/account/library')).text; expect(lib).toContain('62% finished'); expect(lib).toContain('Second wind'); expect(lib).toContain('Carry on reading');
    expect((await at(reader, 1, { kind: 'audiobook', spot: `${files.audio}:40`, percent: 12, label: 'One, 0:40 in' })).status).toBe(204); expect((await reader.get('/account/library/1')).text).toContain(`data-spot="${files.audio}:40"`); expect(await db('reading_progress').where({ user_id: reader.id })).toHaveLength(2); lib = await reader.get('/account/journal'); expect((await reader.post('/account/journal', { book: 1, kind: 'Passage', body: 'Keep this.' })).status).toBe(303);
  });
  it('sends a PDF with the name on it, made once, and the plain one if it cannot be marked', async () => {
    const { order } = await buy('pdf@example.com', [[1, 'ebook'], [3, 'ebook']]), g = await guest(order.id), bin = (r, cb) => { const c = []; r.on('data', (x) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); }, get = (id) => g.agent.get(`/files/${id}`).buffer(true).parse(bin);
    const [a, b] = await Promise.all([get(files.pdf), get(files.pdf)]); expect([a.status, b.status]).toEqual([200, 200]); expect(a.body.equals(b.body)).toBe(true); expect(a.body.equals(await (await import('../src/services/storage.js')).readAll('private', 'one.pdf'))).toBe(false); expect(a.headers['content-type']).toBe('application/pdf'); expect((await PDFDocument.load(a.body)).getPageCount()).toBe(3);
    const row = await db('pdf_copies').where({ order_id: order.id, file_id: files.pdf }).first(); expect(row).toMatchObject({ status: 'ready', attempts: 1 }); const bad = await get(files.broken); expect(bad.status).toBe(200); expect(bad.body.toString()).toBe('%PDF-1.4 nonsense'); expect((await db('pdf_copies').where({ order_id: order.id, file_id: files.broken }).first()).status).toBe('plain');
    // A copy whose file has gone is made again, and an old one makes room.
    await (await import('../src/services/storage.js')).remove('private', row.file_key); expect((await get(files.pdf)).status).toBe(200); await db('pdf_copies').where({ id: row.id }).update({ used_at: '2026-01-01 00:00:00' }); const { file_key } = await db('pdf_copies').where({ id: row.id }).first(); await copies.tidyCopies(); expect(await db('pdf_copies').where({ id: row.id }).first()).toBeUndefined(); expect(await (await import('../src/services/storage.js')).sizeOf('private', file_key)).toBe(0);
    await setting('downloads', { mark_pdfs: 'no' }); expect((await g.agent.get(`/files/${files.pdf}/read`).buffer(true).parse(bin)).body.equals(await (await import('../src/services/storage.js')).readAll('private', 'one.pdf'))).toBe(true); await setting('downloads', {});
  });
  it('gives people with the printed book a lower price, once', async () => {
    const { printOwner } = await import('../src/services/account.js'), { priceCart } = await import('../src/services/cart.js'), b = await person('print@example.com'), viewer = { id: b.id, email: 'print@example.com', is_verified: true }, cart = (qty, g = null) => ({ i: [[2, 'ebook', qty]], c: '', g }); await buy('print@example.com', [[2, 'physical']], { user: viewer });
    const full = (await priceCart(cart(1))).total_kobo, price = async (c, who = viewer) => (await priceCart(c, { owned: await printOwner(who) })).total_kobo; expect(await price(cart(1))).toBe(full); await setting('upgrades', { upgrade_percent: 30 }); expect(await price(cart(1))).toBe(Math.floor((full * 0.7) / 100) * 100); expect(await price(cart(2))).toBe(full * 2); expect(await price(cart(1, { to: '', msg: '', email: 'x@example.com', on: '' }))).toBe(full); expect(await price(cart(1), null)).toBe(full);
    expect((await b.get('/books/salt-roads-north')).text).toContain('You have the printed book, so the ebook costs you'); expect((await b.get('/account/library')).text).toContain('Add the ebook for'); await b.post('/cart/add', { book: 'salt-roads-north', format: 'ebook' }); expect((await b.get('/cart')).text).toContain('You have the printed book, so this costs'); const { order } = await buy('print@example.com', [[2, 'ebook']], { user: viewer, owned: await printOwner(viewer) }); expect(Number((await db('order_items').where({ order_id: order.id }).first()).unit_kobo)).toBe(Math.floor((full * 0.7) / 100) * 100); expect(await price(cart(1))).toBe(full); await setting('upgrades', {});
  });
  it('sells a signature on printed copies only, at the price staff set', async () => {
    const { toRow } = await import('../src/db/rows.js'), { store } = await import('../src/lib/store.js'), book = store.books.find((x) => x.id === 2); await db('books').where({ id: 2 }).update({ details: toRow('books', { ...book, dedication_kobo: 200000 }, ['authors', 'related', 'updated_at']).details }); await refresh();
    const b = browserFor(app); await b.post('/cart/add', { book: 'salt-roads-north', format: 'physical' }); const before = (await b.get('/cart')).text; expect(before).toContain('Have it signed, ₦2,000 a copy'); await b.post('/cart/dedication', { key: '2-physical', words: 'To Ada <b>, keep climbing' }); const after = (await b.get('/cart')).text; expect(after).toContain('Signed by the author'); expect(after).toContain('To Ada &lt;b&gt;, keep climbing'); await b.post('/cart/dedication', { key: '9-physical', words: 'x' }); await b.post('/cart/dedication', { key: '2-ebook', words: 'x' });
    const { order, totals } = await buy('sign@example.com', [[2, 'physical'], [1, 'physical']], { d: { '2-physical': 'To Ada', '1-physical': 'No offer' } }); expect(totals.lines.map((l) => l.dedication)).toEqual(['To Ada', '']); const rows = await db('order_items').where({ order_id: order.id }).orderBy('id'); expect(rows.map((r) => r.dedication)).toEqual(['To Ada', null]); expect(Number(rows[0].unit_kobo) - totals.lines[0].format.current_price_kobo).toBe(200000);
    expect((await owner.get(`/admin/orders/${order.number}`)).text).toContain('Signed: “To Ada”'); expect((await owner.get(`/admin/orders/${order.number}/packing-slip`)).text).toContain('Signed: “To Ada”'); await b.post('/cart/update', { key: '2-physical', set: '0' }); await b.post('/cart/add', { book: 'salt-roads-north', format: 'physical' });
  });
  it('adds a script with the password, keeps versions, and never runs it on private pages', async () => {
    await owner.get('/admin/scripts'); const v = { id: '0', name: 'Chat', code: '<script>window.chat=1</script>\r\n<script src="https://chat.example.com/w.js" async></script>', domains: 'https://chat.example.com/', include: '*', exclude: '/checkout*', position: 'body', device: 'all', delay_seconds: '2', is_active: '1', is_test: '1', current: PASS };
    let r = await owner.post('/admin/scripts', { ...v, current: 'wrong' }); expect(r.status).toBe(422); expect(r.text).toContain('not your current password'); expect(r.text).not.toContain('value="wrong"'); expect((await owner.post('/admin/scripts', { ...v, domains: 'nonsense' })).text).toContain('Enter addresses such as'); expect((await owner.post('/admin/scripts', { ...v, code: 'alert(1)' })).status).toBe(422); expect((await owner.post('/admin/scripts', v)).status).toBe(303); const s = await db('scripts').first(); expect(s).toMatchObject({ domains: 'chat.example.com', is_test: true });
    expect((await request(app).get('/')).text).not.toContain('id="embeds"'); expect((await owner.get('/')).text).toContain('id="embeds"'); await owner.post('/admin/scripts', { ...v, id: s.id, is_test: '0', code: `${v.code}<!-- 2 -->` }); r = await request(app).get('/'); expect(r.text).toContain('id="embeds"'); expect(r.text).not.toMatch(/<script>window\.chat/); expect(r.headers['content-security-policy']).toMatch(/script-src [^;]*https:\/\/chat\.example\.com/); expect(r.headers['content-security-policy']).not.toMatch(/script-src [^;]*unsafe/);
    for (const p of ['/sign-in', '/register', '/forgot-password', '/checkout', '/track', '/u/x']) { const x = await request(app).get(p); expect(x.text || '', p).not.toContain('id="embeds"'); expect(x.headers['content-security-policy'], p).not.toContain('chat.example.com'); } for (const p of ['/admin', '/admin/scripts', '/account', '/account/security']) expect((await owner.get(p)).headers['content-security-policy'], p).not.toContain('chat.example.com');
    const [old] = await db('script_versions'); expect((await owner.post('/admin/scripts', { id: s.id, action: 'restore', version: old.id, current: PASS })).status).toBe(303); expect((await db('scripts').first()).code).not.toContain('<!-- 2 -->'); expect(await db('script_versions')).toHaveLength(2); expect(await db('audit_logs').whereIn('action', ['Added a script', 'Changed a script', 'Restored a script'])).toHaveLength(3); expect(JSON.stringify(await db('audit_logs').where({ action: 'Added a script' }))).not.toContain('window.chat');
    const manager = await person('manager2@example.com', 'manager'); expect((await manager.get('/admin/scripts')).status).toBe(403); expect((await manager.post('/admin/scripts', { ...v, name: 'Sneaky' })).status).toBe(403); expect(await db('scripts')).toHaveLength(1); expect((await owner.post('/admin/scripts', { id: s.id, action: 'remove', current: PASS })).status).toBe(303); expect((await request(app).get('/')).text).not.toContain('id="embeds"');
  });
  it('finds books by mood, and staff choose the moods', async () => {
    const r = await request(app).get('/find?feel=calm&time=week&how=read'); expect(r.status).toBe(200); expect(r.text).toContain('id="found"'); expect((await request(app).get('/find?feel=__proto__&time=x&how=constructor')).text).not.toContain('id="found"'); expect((await request(app).get('/shop')).text).toContain('Answer three questions'); expect((await owner.get('/admin/books/1')).text).toMatch(/name="moods" value="calm" checked/);
  });
});
