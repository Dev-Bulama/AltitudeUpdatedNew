// Staff changing what the site shows, against a real database and disk.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browserFor, emptyDatabase, TEST_DB_NAME } from './database.js';
import { examplePrices } from './fixtures.js';

const PASS = 'a quiet climb upward';
let app, db, store, staff, support, folder, refresh;
const site = (u) => request(app).get(u);
const last = async (action) => db('audit_logs').where({ action }).orderBy('id', 'desc').first();
const signIn = async (email, role) => { const { hashPassword } = await import('../src/lib/secrets.js'); await db('users').insert({ email, name: 'Staff', role, password_hash: await hashPassword(PASS), verified_at: '2026-01-01 00:00:00' }); const b = browserFor(app); await b.post('/sign-in', { email, password: PASS }); await b.get('/account/emails'); return b; };
const book = (more = {}) => ({ title: 'A Test Title', hook: 'One line.', language: 'English', status: 'draft', author: 5, category: 5, cover_color: '#334455', ebook_active: '1', ebook_price: '6,500', ...more });
const real = (more = {}) => ({ title: 'No Excuses. No Miracles.', slug: 'no-excuses-no-miracles', hook: 'Hook.', language: 'English', status: 'published', author: 5, category: 5, cover_color: '#33291f', physical_active: '1', physical_price: '15000', stock: '50', stock_was: '50', ebook_active: '1', ebook_price: '6500', audiobook_active: '1', audiobook_price: '9500', complete_active: '1', complete_price: '25000', details_pending: '1', ...more });
const webp = Buffer.concat([Buffer.from('RIFF\x10\0\0\0WEBP', 'latin1'), Buffer.alloc(40)]);
const sizes = (n) => [200, 400, 480, 640, 800, 1200].map((w) => `${w}:${n}`).join();
const sendPicture = (b, body, q = {}) => b.agent.post('/admin/media/images').query({ name: 'cover.png', w: 1600, h: 2400, sizes: sizes(webp.length), ...q }).set('X-CSRF-Token', b.token()).type('application/octet-stream').send(body);
const call = (b, method, url, body) => b.agent[method](url).set('X-CSRF-Token', b.token()).send(body);

describe.skipIf(!TEST_DB_NAME)('saving content', () => {
  beforeAll(async () => {
    folder = await fs.mkdtemp(path.join(os.tmpdir(), 'aw-files-')); ({ db } = await emptyDatabase('_content', { STORAGE_PATH: folder, ENCRYPTION_KEY: 'k'.repeat(40) }));
    ({ app } = await import('../src/app.js')); ({ store, refresh } = await import('../src/lib/store.js')); await site('/'); await examplePrices(db); staff = await signIn('manager@example.com', 'manager'); support = await signIn('support@example.com', 'support');
  }, 60000);
  afterAll(async () => { await db?.destroy(); if (folder) await fs.rm(folder, { recursive: true }); });

  it('changes a price: shown on the site, recorded, refused for support', async () => {
    expect((await support.post('/admin/books/13', real({ ebook_price: '1' }))).status).toBe(403);
    expect((await staff.post('/admin/books/13', real({ ebook_price: '7,250.50', ebook_sale: '5000' }))).headers.location).toBe('/admin/books/13?did=saved');
    expect((await site('/books/no-excuses-no-miracles?format=ebook')).text).toContain('₦5,000'); const l = await last('Changed ebook price or details'); expect(JSON.stringify([l.before_values, l.after_values])).toMatch(/650000.*725050/);
    await staff.post('/admin/books/13', real());
  });
  it('keeps typed text and explains mistakes', async () => {
    const r = await staff.post('/admin/books/13', real({ title: '', ebook_price: 'abc', audiobook_sale: '9999999', subtitle: 'Typed <b>words' })); expect(r.status).toBe(422); for (const t of ['Enter the title.', 'Enter an amount in naira', 'must be lower than the price', 'Typed &lt;b&gt;words']) expect(r.text).toContain(t);
    expect((await staff.post('/admin/books/13', real({ audiobook_active: '', physical_active: '' }))).text).toContain('at least two other formats');
  });
  it('never writes over copies sold while the form was open', async () => {
    const f = { book_id: 13, type: 'physical' }; await db('book_formats').where(f).update({ stock: 47 });
    await staff.post('/admin/books/13', real({ stock: '60', stock_was: '50' })); expect((await db('book_formats').where(f).first()).stock).toBe(57); await staff.post('/admin/books/13', real({ stock: '50', stock_was: '50' })); expect((await db('book_formats').where(f).first()).stock).toBe(57);
    expect((await staff.post('/admin/books/13', real({ stock: '0', stock_was: '90' }))).status).toBe(422); expect(await db('stock_movements').orderBy('id').first()).toMatchObject({ change_by: 10, stock_after: 57 });
  });
  it('makes a barcode from an ISBN, refuses wrong and repeated ones, and keeps support out', async () => {
    const url = '/admin/books/13/barcode', svg = () => staff.agent.get(`${url}.svg`).buffer().parse((r, cb) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => cb(null, t)); });
    expect((await staff.get('/admin/books')).text).toContain('Generate barcode'); expect((await staff.get(url)).text).toContain('barcode-isbn'); await db('book_formats').where({ book_id: 13 }).update({ isbn: null }); await refresh(); expect((await svg()).status).toBe(404); expect((await support.post(url, { isbn: '9780306406157' })).status).toBe(403);
    const no = await staff.post(url, { isbn: '978-0-306-40615-8' }); expect(no.status).toBe(422); expect(no.text).toContain('One digit of that ISBN is wrong'); expect(no.text).toContain('978-0-306-40615-8');
    const yes = await staff.agent.post(url).set('X-Fragment', '1').type('form').send({ _csrf: staff.token(), isbn: 'ISBN 0-306-40615-2' }); expect(yes.status).toBe(200); expect(yes.text).toContain('data-isbn="978-0-306-40615-7"'); expect(yes.text).not.toContain('<html');
    const file = await svg(); expect(file.headers['content-type']).toContain('image/svg+xml'); expect(file.body).toContain('ISBN 978-0-306-40615-7'); expect(await last('Changed an ISBN')).toBeTruthy(); expect((await site('/books/no-excuses-no-miracles')).text).toContain('978-0-306-40615-7'); expect((await site(`${url}.svg`)).status).toBe(303);
    expect((await staff.post('/admin/books/101/barcode', { isbn: '9780306406157' })).text).toContain('That ISBN belongs to No Excuses. No Miracles.'); expect((await staff.post('/admin/books/13', real({ isbn: '123' }))).text).toContain('An ISBN has 13 digits'); await staff.post('/admin/books/13', real());
  });
  it('links to the author\'s own site, once, and staff can change it', async () => {
    const { importWebsite } = await import('../src/db/site-import.js'), link = 'href="https://dukeofotare.com/"', own = () => db('authors').where({ id: 5 }).first(); for (const u of ['/about', '/authors/duke-ofotare', '/books/no-excuses-no-miracles', '/']) expect((await site(u)).text, u).toContain(link);
    const kept = (await own()).details, d = JSON.parse(typeof kept === 'string' ? kept : JSON.stringify(kept)); delete d.website; await db('authors').where({ id: 5 }).update({ details: JSON.stringify(d) }); await db('settings').where({ name: 'site_import_website' }).del(); await importWebsite(db); expect(JSON.stringify((await own()).details)).toContain('dukeofotare.com'); expect(await importWebsite(db)).toBe(false);
    expect((await staff.post('/admin/books/authors/5', { name: 'Duke Ofotare', slug: 'duke-ofotare', website: 'javascript:alert(1)' })).status).toBe(422); await refresh();
  });
  it('gives the ebook an ISBN of its own, beside the paperback\'s', async () => {
    const { importEbookIsbn } = await import('../src/db/site-import.js'), ebook = () => db('book_formats').where({ book_id: 13, type: 'ebook' }), its = async () => (await ebook().first()).isbn, paper = '978-1-0698138-0-0', own = '978-1-0698138-1-7';
    await ebook().update({ isbn: null }); expect(await importEbookIsbn(db)).toBe(false); await db('settings').where({ name: 'site_import_ebook_isbn' }).del(); await importEbookIsbn(db); expect(await its()).toBe(own);
    await staff.post('/admin/books/13', real({ isbn: paper })); expect(await its()).toBe(own); const t = (await site('/books/no-excuses-no-miracles')).text; for (const x of [`ISBN, paperback</dt><dd>${paper}`, `ISBN, eBook</dt><dd>${own}`]) expect(t).toContain(x);
    const same = await staff.post('/admin/books/13', real({ isbn: paper, ebook_isbn: paper })); expect(same.status).toBe(422); expect(same.text).toContain('The eBook needs its own'); expect((await staff.post('/admin/books/13', real({ isbn: paper, ebook_isbn: '9781069813818' }))).status).toBe(422);
    await staff.post('/admin/books/13', real({ isbn: paper, ebook_isbn: '' })); expect(await its()).toBeNull(); await staff.post('/admin/books/13', real({ isbn: paper, ebook_isbn: own })); expect(await its()).toBe(own);
  });
  it('brings in the owner\'s Facebook page, first page and ISBN once, over our words only', async () => {
    const { importOpening } = await import('../src/db/site-import.js'), old = 'https://www.facebook.com/thealtitudecode', now = 'https://www.facebook.com/altitudewithin/', words = 'the goal is to rebuild the machinery by which your mind changes.”', book = () => db('books').where({ id: 13 }).first(), text = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
    expect(await importOpening(db)).toBe(false); for (const u of ['/', '/books/no-excuses-no-miracles', '/link-in-bio']) { const t = (await site(u)).text; expect(t).toContain(now); expect(t).not.toContain('thealtitudecode'); if (u !== '/link-in-bio') { expect(t).toContain(words); expect(t).toContain('Turn the page!'); } }
    const again = async () => { await db('settings').where({ name: 'site_import_opening' }).del(); await importOpening(db); }, inside = async (v) => db('books').where({ id: 13 }).update({ details: JSON.stringify({ ...JSON.parse(text((await book()).details)), inside: v }) });
    const kept = await db('settings').where({ name: 'company' }).first(); await db('settings').where({ name: 'company' }).del(); await db('settings').insert({ name: 'company', value: JSON.stringify({ facebook: old, about: 'Ours' }) }); await db('book_formats').where({ book_id: 13, type: 'physical' }).update({ isbn: null }); await inside({ heading: 'About the author', paragraphs: ['x'] }); await again();
    expect(JSON.parse(text((await db('settings').where({ name: 'company' }).first()).value))).toEqual({ facebook: now, about: 'Ours' }); expect(text((await book()).details)).toContain(words); expect((await db('book_formats').where({ book_id: 13, type: 'physical' }).first()).isbn).toBe('978-1-0698138-0-0');
    await inside({ text: 'Staff wrote this' }); await again(); expect(text((await book()).details)).toContain('Staff wrote this'); await db('settings').where({ name: 'company' }).del(); if (kept) await db('settings').insert({ name: 'company', value: text(kept.value) }); await refresh();
    await staff.post('/admin/books/13', real({ opening: 'One line\r\n— Someone' })); expect((await site('/books/no-excuses-no-miracles')).text).toContain('One line\\n— Someone'); await staff.post('/admin/books/13', real()); expect(text((await book()).details)).toContain('Someone');
  });
  it('makes a book, asks for a cover before publishing, then plans it for later', async () => {
    const r = await staff.post('/admin/books/new', book({ description: '<p>Hi<script>alert(1)</script></p>' })); const id = Number(/books\/(\d+)/.exec(r.headers.location)[1]); expect((await site('/books/a-test-title')).status).toBe(404); expect((await staff.get(`/admin/books/${id}`)).text).toContain('A Test Title');
    expect((await db('books').where({ id }).first()).description).toBe('<p>Hi</p>'); expect((await staff.post(`/admin/books/${id}`, book({ slug: 'a-test-title', status: 'published' }))).text).toContain('Choose a front cover');
    const pic = await sendPicture(staff, Buffer.concat(Array(6).fill(webp))); expect(pic.status).toBe(200); const { base } = pic.body, up = book({ slug: 'a-test-title', status: 'published', cover: base });
    expect((await staff.post(`/admin/books/${id}`, up)).status).toBe(303); const page = await site('/books/a-test-title'); expect(page.status).toBe(200); expect(page.text).toContain(`${base}-800.webp`); expect(page.text).not.toMatch(/undefined|NaN|null\./); expect((await site('/shop')).text).toContain('A Test Title');
    const img = await site(`${base}-400.webp`); expect([img.status, img.headers['content-type'], img.headers['cache-control']]).toEqual([200, 'image/webp', 'public, max-age=31536000, immutable']);
    await staff.post(`/admin/books/${id}`, { ...up, slug: 'a-better-title', status: 'scheduled', publish_at: '2099-01-01T09:00' }); expect((await site('/books/a-better-title')).status).toBe(404); expect((await staff.get('/admin/books')).text).toContain('Scheduled');
    await staff.post(`/admin/books/${id}`, { ...up, slug: 'a-better-title' }); const old = await site('/books/a-test-title'); expect([old.status, old.headers.location]).toEqual([301, '/books/a-better-title']);
    expect((await staff.post('/admin/books/new', book({ slug: 'a-better-title' }))).text).toContain('already uses that address');
    const del = await staff.post('/admin/media', { id: store.media[0].id, action: 'delete' }); expect(del.status).toBe(422); expect(del.text).toContain('still used in A Test Title');
  });
  it('the real book keeps its drawn cover when its address changes', async () => {
    await staff.post('/admin/books/13', real({ slug: 'no-excuses' })); expect((await site('/books/no-excuses')).text).toContain('/img/covers/no-excuses-no-miracles-800.webp'); await staff.post('/admin/books/13', real()); expect((await site('/books/no-excuses-no-miracles')).status).toBe(200); expect((await site('/books/no-excuses')).status).toBe(301);
  });

  it('refuses pictures that are not pictures', async () => {
    const bad = Buffer.concat(Array(6).fill(Buffer.from(`<svg onload="alert(1)">${' '.repeat(33)}`).subarray(0, webp.length))); expect((await sendPicture(staff, bad)).status).toBe(422); expect((await sendPicture(staff, webp)).status).toBe(422); expect((await sendPicture(support, Buffer.concat(Array(6).fill(webp)))).status).toBe(403);
    expect((await staff.agent.post('/admin/media/images').query({ name: 'x', w: 1, h: 1, sizes: sizes(52) }).type('application/octet-stream').send(webp)).status).toBe(403);
    for (const u of ['/media/../package.json', '/media/%2e%2e%2fpackage.json', `/media/${'a'.repeat(32)}-400.webp`, '/media/x']) expect((await site(u)).status, u).toBe(404);
  });
  it('takes a large file in pieces, resumes, checks it, and keeps it private', async () => {
    const data = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(9000, 7)]), begin = { name: 'book.pdf', size: data.length, purpose: 'ebook', book_id: 13 };
    const a = (await call(staff, 'post', '/admin/media/uploads', begin)).body; expect(a.received).toBe(0); const put = (id, at, part) => staff.agent.put(`/admin/media/uploads/${id}?offset=${at}`).set('X-CSRF-Token', staff.token()).type('application/octet-stream').send(part);
    expect((await put(a.id, 0, data.subarray(0, 4000))).body.received).toBe(4000); expect((await put(a.id, 0, data.subarray(0, 4000))).body).toEqual({ received: 4000, again: true }); // the same piece twice adds nothing
    expect((await call(staff, 'post', '/admin/media/uploads', begin)).body).toEqual({ id: a.id, received: 4000 }); expect((await call(staff, 'post', `/admin/media/uploads/${a.id}`, {})).status).toBe(422);
    expect((await put(a.id, 4000, data.subarray(4000))).body.received).toBe(data.length); const done = await call(staff, 'post', `/admin/media/uploads/${a.id}`, {}); expect(done.body).toEqual({ ok: true, url: null });
    const [file] = await db('book_files').where({ book_id: 13 }); expect(file).toMatchObject({ kind: 'pdf', title: 'book' }); expect(await (await import('../src/services/storage.js')).readAll('private', file.file_key)).toEqual(data); expect((await site(`/media/${file.file_key}`)).status).toBe(404); expect((await staff.get('/admin/books/13/files')).text).toContain('book, 9 KB');
    const fake = (await call(staff, 'post', '/admin/media/uploads', { ...begin, name: 'fake.pdf', size: 4 })).body; await put(fake.id, 0, Buffer.from('MZ\0\0')); expect((await call(staff, 'post', `/admin/media/uploads/${fake.id}`, {})).body.problem).toBe('Choose a PDF or an EPUB.'); expect(await fs.readdir(path.join(folder, 'parts'))).toEqual([]);
    const admin = await signIn('other@example.com', 'manager'), b = (await call(staff, 'post', '/admin/media/uploads', { ...begin, name: 'mine.pdf' })).body; expect((await call(admin, 'post', `/admin/media/uploads/${b.id}`, {})).status).toBe(422); // someone else's upload
    await staff.post('/admin/books/13/files', { remove: String(file.id) }); expect(await (await import('../src/services/storage.js')).sizeOf('private', file.file_key)).toBe(0);
  });
  it('a sample plays on the book page and can be seeked', async () => {
    const data = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(500, 1)]), a = (await call(staff, 'post', '/admin/media/uploads', { name: 's.mp3', size: data.length, purpose: 'sample', book_id: 13 })).body; await staff.agent.put(`/admin/media/uploads/${a.id}?offset=0`).set('X-CSRF-Token', staff.token()).type('application/octet-stream').send(data); const { url } = (await call(staff, 'post', `/admin/media/uploads/${a.id}`, {})).body;
    expect((await site('/books/no-excuses-no-miracles')).text).toContain(url); const r = await site(url).set('Range', 'bytes=0-9'); expect([r.status, r.headers['content-range']]).toEqual([206, 'bytes 0-9/503']);
  });

  it('adds authors, subjects and shelves, and refuses to delete one in use', async () => {
    const id = async (kind, name) => Number(/\/(\d+)\?/.exec((await staff.post('/admin/books/taxonomy', { kind, name })).headers.location)[1]); const shelf = await id('collections', 'Start here'), person = await id('authors', 'New Writer');
    await staff.post(`/admin/books/collections/${shelf}`, { name: 'Start here', slug: 'start-here', description: 'Good first books.', books: ['13'] }); expect((await site('/collections/start-here')).text).toContain('No Excuses. No Miracles.'); const p = await site('/authors/new-writer'); expect(p.status).toBe(200); expect(p.text).not.toContain('undefined'); expect((await site('/authors')).status).toBe(200);
    expect((await staff.get(`/admin/books/authors/${person}`)).status).toBe(200); expect((await staff.post('/admin/books/authors/5', { action: 'delete' })).status).toBe(422); expect((await staff.post(`/admin/books/authors/${person}`, { action: 'delete' })).status).toBe(303);
    await staff.post('/admin/books/authors/5', { name: 'Duke Ofotare', slug: 'duke-ofotare', short_bio: 'Short.', is_photo: '1' }); expect((await site('/authors/duke-ofotare')).text).toContain('/img/authors/duke-ofotare-400.webp');
  });
  it('writes, plans and deletes a journal entry', async () => {
    const entry = { title: 'Why we print', kind: 'Author note', excerpt: 'Short.', body: `<p onclick="x()">${'word '.repeat(500)}</p>`, status: 'published', access: 'buyers', book: 13, author: 5, tags: 'Craft, craft, Print' }; const r = await staff.post('/admin/journal/new', entry), id = Number(/journal\/(\d+)/.exec(r.headers.location)[1]);
    const row = await db('journal_entries').where({ id }).first(); expect(row.body).not.toContain('onclick'); expect((await site('/journal')).text).toContain('Why we print'); const page = await site('/journal/why-we-print'); expect(page.status).toBe(200); expect(page.text).not.toContain('word word');
    await staff.post(`/admin/journal/${id}`, { ...entry, slug: 'why-we-print', status: 'scheduled', publish_at: '2099-01-01T09:00' }); expect((await site('/journal/why-we-print')).status).toBe(404); await staff.post(`/admin/journal/${id}`, { action: 'delete' }); expect((await staff.get(`/admin/journal/${id}`)).status).toBe(404);
  });

  it('drafts stay private, publishing keeps versions, restoring goes through a draft', async () => {
    const text = (html) => JSON.stringify([{ id: 's1', type: 'rich_text', is_hidden: false, props: { html } }]), send = (id, html, action, more = {}) => staff.post(`/admin/pages/${id}`, { title: 'Our story', slug: 'our-story', sections: text(html), action, ...more });
    const r = await send('new', '<p>One</p>', 'draft'), id = Number(/pages\/(\d+)/.exec(r.headers.location)[1]); expect((await site('/our-story')).status).toBe(404); await send(id, '<p>One</p><script>x</script>', 'publish', { menu: 'header' }); const one = await site('/our-story'); expect(one.text).toContain('<p>One</p>'); expect(one.text).not.toContain('<script>x'); expect(one.text).toContain('href="/our-story"');
    await send(id, '<p>Two</p>', 'draft'); expect((await site('/our-story')).text).toContain('<p>One</p>'); expect((await staff.get(`/admin/pages/${id}`)).text).toContain('Two'); await send(id, '<p>Two</p>', 'publish'); expect((await site('/our-story')).text).toContain('<p>Two</p>');
    const [, first] = await db('page_versions').where({ page_id: id, kind: 'published' }).orderBy('id', 'desc'); await staff.post(`/admin/pages/${id}`, { restore: String(first.id), sections: '[]' }); expect((await site('/our-story')).text).toContain('<p>Two</p>'); expect((await staff.get(`/admin/pages/${id}`)).text).toContain('One');
    await send(id, '<p>Three</p>', 'publish', { publish_at: '2099-01-01T09:00' }); expect((await site('/our-story')).text).toContain('<p>Two</p>');
    const plan = await db('page_versions').where({ page_id: id, kind: 'scheduled' }).first(), content = typeof plan.content === 'string' ? JSON.parse(plan.content) : plan.content; await db('page_versions').where({ id: plan.id }).update({ content: JSON.stringify({ ...content, publish_at: '2026-01-01T00:00:00.000Z' }) }); await refresh(); expect((await site('/our-story')).text).toContain('<p>Three</p>');
    expect((await send(id, '<p>x</p>', 'publish', { slug: 'admin/x' })).text).toContain('already uses that address'); expect((await staff.post(`/admin/pages/${id}`, { title: 'x', sections: '{"bad":1}', action: 'publish' })).status).toBe(422); await send(id, '<p>x</p>', 'hide'); expect((await site('/our-story')).status).toBe(404);
  });
  it('the home page can be edited and published as it is', async () => {
    const home = store.pages.find((p) => p.slug === 'home'); const r = await staff.post(`/admin/pages/${home.id}`, { title: home.title, slug: 'home', seo_title: 'New home title', sections: JSON.stringify(home.sections), action: 'publish' }); expect(r.headers.location).toContain('did=published'); const h = await site('/'); expect(h.status).toBe(200); expect(h.text).toContain('<title>New home title</title>');
  });
  it('edits menus, coupons, discounts and the announcement', async () => {
    await staff.post('/admin/pages/menus', { where: 'header', label: ['Shop', 'Journal', ''], url: ['/shop', '/journal', ''], up: '1' }); expect(store.menus.header.map((l) => l.label)).toEqual(['Journal', 'Shop']); expect((await staff.post('/admin/pages/menus', { where: 'header', label: ['Bad', 'x'], url: ['javascript:alert(1)', '/x'] })).status).toBe(422);
    await staff.post('/admin/marketing', { action: 'coupon', code: 'launch5', kind: 'fixed', value: '500', min: '2000' }); expect(store.coupons.find((c) => c.code === 'LAUNCH5')).toMatchObject({ value: 50000, min_kobo: 200000 }); expect((await staff.post('/admin/marketing', { action: 'coupon', code: 'LAUNCH5', kind: 'percent', value: '5' })).text).toContain('already have a coupon'); expect((await staff.post('/admin/marketing', { action: 'coupon', code: 'BIG', kind: 'percent', value: '500' })).status).toBe(422);
    await staff.post('/admin/marketing', { action: 'announcement', active: '1', text: 'Open <now>' }); expect((await site('/')).text).toContain('Open &lt;now&gt;'); expect((await staff.post('/admin/marketing', { action: 'tiers', from: ['10', '20'], percent: ['10', '5'] })).status).toBe(422); await staff.post('/admin/marketing', { action: 'tiers', from: ['5', ''], percent: ['7', ''] }); expect(store.bulkTiers).toEqual([{ from: 5, percent: 7 }]);
  });
  it('previews a spreadsheet without saving, then saves it once confirmed', async () => {
    const csv = 'title,author,subject,hook,format,price,sale_price,stock\r\n"No Excuses. No Miracles.",,,,ebook,"7,000",,\r\n"A ""Quoted"", Title",Ada Writer,Mind and society,Hook,print,12000,,25\r\n';
    const look = await staff.post('/admin/books/import', { csv }); expect(look.text).toContain('A &#34;Quoted&#34;, Title'); expect(look.text).toContain('₦6,500 to ₦7,000'); expect(await db('books').where({ slug: 'a-quoted-title' }).first()).toBeUndefined(); expect((await db('book_formats').where({ book_id: 13, type: 'ebook' }).first()).price_kobo).toBe(650000);
    await staff.post('/admin/books/import', { csv, action: 'confirm' }); const b = await db('books').where({ slug: 'a-quoted-title' }).first(); expect(b.status).toBe('draft'); expect((await db('book_formats').where({ book_id: b.id }).first()).stock).toBe(25); expect((await staff.post('/admin/books/import', { csv })).text).toContain('already matches'); expect((await staff.post('/admin/books/import', { csv: 'title,format,price\nX,scroll,5' })).text).toContain('Row 2');
  });

  it('saves settings and delivery prices for an admin only', async () => {
    expect((await staff.post('/admin/settings', { group: 'brand' })).status).toBe(403); const a = await signIn('admin2@example.com', 'admin'); await a.get('/admin/settings');
    expect((await a.post('/admin/settings', { group: 'brand', store_name: 'Altitude Within', support_email: 'help@example.com' })).status).toBe(303); expect((await site('/contact')).text).toContain('help@example.com'); expect(store.settings.announcement).toBeTruthy(); expect((await a.post('/admin/settings', { group: 'brand', store_name: '' })).text).toContain('Enter the shop name.');
    const d = { group: 'delivery' }; for (const r of store.deliveryRates) Object.assign(d, { [`${r.id}-base`]: '4000', [`${r.id}-kg`]: '500', [`${r.id}-min`]: '1', [`${r.id}-max`]: '4' }); expect((await a.post('/admin/settings', d)).status).toBe(303); expect(store.deliverySettings).toEqual({ default_weight_g: 500 }); expect(new Set(store.deliveryRates.map((r) => r.base_kobo))).toEqual(new Set([400000])); expect((await a.post('/admin/settings', { ...d, 'lagos-standard-base': '-1' })).status).toBe(422);
    expect((await a.post('/admin/settings', { ...d, countries_shown: '1', countries: ['GH', 'KE', 'XX'] })).status).toBe(303); expect(store.deliverySettings.countries).toEqual(['GH', 'KE', 'NG']); { const t = (await site('/policies/delivery')).text; expect(t).toContain('Ghana'); expect(t).not.toContain('>Japan<'); const { getDeliveryOptions } = await import('../src/services/delivery.js'), ask = (country) => getDeliveryOptions({ country, state: '', weight_g: 500, goods_kobo: 1 }); expect(await ask('JP')).toEqual([]); expect((await ask('GH')).length).toBeGreaterThan(0); }
  });
  it('locks payment keys away: password, encryption, never shown, and test keys marked', async () => {
    const s = await signIn('owner2@example.com', 'super_admin'), secret = `sk_test_${'a1'.repeat(20)}`, form = { method: 'paystack', public_key: `pk_test_${'b2'.repeat(20)}`, secret_key: secret }; await s.get('/admin/settings/payments');
    expect((await s.post('/admin/settings/payments/keys', { ...form, current: 'wrong' })).status).toBe(422); expect((await s.post('/admin/settings/payments/keys', { ...form, public_key: form.public_key.replace('test', 'live'), current: PASS })).text).toContain('not one of each');
    expect((await s.post('/admin/settings/payments/keys', { ...form, current: PASS })).status).toBe(303); expect(JSON.stringify(await db('settings'))).not.toContain(secret); expect(JSON.stringify(await db('audit_logs'))).not.toContain(secret.slice(8)); const page = await s.get('/admin/settings/payments'); expect(page.text).not.toContain(secret); expect(page.text).toContain(`ends in ${secret.slice(-4)}`); expect(page.text).toContain('Test mode');
    const { paymentKeys } = await import('../src/services/payments.js'); expect(paymentKeys('paystack').secret_key).toBe(secret); expect((await staff.post('/admin/settings/payments/keys', { ...form, current: PASS })).status).toBe(403);
    await s.post('/admin/settings/payments', { paystack: '1', currency: 'USD', rate: '1600' }); expect(store.paymentMethods.map((m) => m.is_enabled)).toEqual([true, false]);
  });
  it('every admin screen still opens', async () => { for (const u of ['/admin/books/new', '/admin/books/13', '/admin/journal/new', '/admin/pages/new', '/admin/pages', '/admin/media', '/admin/marketing', '/admin/reviews']) { const r = await staff.get(u); expect(r.status, u).toBe(200); expect(r.text, u).not.toMatch(/>undefined|NaN|\[object/); } });
});
