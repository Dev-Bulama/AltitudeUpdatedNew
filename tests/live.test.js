// Runs against a real MySQL or MariaDB. It wipes that database, so the name
// must end in _test. Skipped when TEST_DB_NAME is not set.
import request from 'supertest';
import { browserFor, emptyDatabase, TEST_DB_NAME } from './database.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PASS = 'a quiet climb upward', SETUP = 'setup-token-for-tests-only';
let json, app, db, auth, secrets, store, mailer, demo, outbox = [];

const linkIn = (mail) => /https?:\/\/[^\s"]+token=[\w-]+/.exec(mail.text)[0].replace(/^https?:\/\/[^/]+/, '');
const browser = () => browserFor(app);
const person = async (email, role = 'customer') => { await db('users').where({ email }).del(); const [id] = await db('users').insert({ email, name: 'Test Person', role, password_hash: await secrets.hashPassword(PASS), verified_at: '2026-01-01 00:00:00' }); return { id, email, role }; };
const signedIn = async (email, role) => { const user = await person(email, role), b = browser(); const r = await b.post('/sign-in', { email, password: PASS }); expect(r.status).toBe(303); await b.get('/account'); return Object.assign(b, { user }); };
const logs = (action) => db('audit_logs').where({ action }).orderBy('id', 'desc');

describe.skipIf(!TEST_DB_NAME)('with a database', () => {
  beforeAll(async () => {
    ({ db, json } = await emptyDatabase('', { ENCRYPTION_KEY: 'k'.repeat(40), SETUP_TOKEN: SETUP }));
    ({ app } = await import('../src/app.js')); auth = await import('../src/services/auth.js'); secrets = await import('../src/lib/secrets.js'); store = await import('../src/lib/store.js'); ({ mailer } = await import('../src/services/mail.js')); demo = await import('../src/data/demo/catalogue.js');
    mailer.transport = { sendMail: async (m) => { outbox.push(m); } };
  }, 60000);
  afterAll(async () => { await db?.destroy(); });

  describe('first start', () => {
    it('builds an empty database by itself and opens with only the real book', async () => {
      const r = await request(app).get('/'); expect(r.status).toBe(200); expect(r.text).toContain('No Excuses. No Miracles.'); expect(r.text).not.toContain('Salt Roads North'); expect(r.text).not.toMatch(/Infinity|NaN|undefined/);
      for (const u of ['/shop', '/books/no-excuses-no-miracles', '/authors', '/journal', '/collections', '/about', '/cart', '/bulk-orders', '/policies/privacy']) { const p = await request(app).get(u); expect(p.status, u).toBe(200); expect(p.text, u).not.toMatch(/Infinity|NaN|>undefined/); }
      expect((await request(app).get('/health')).body).toEqual({ status: 'ok', database: 'ok' });
    });
    it('two copies starting together make one set of tables', async () => { const { migrate } = await import('../src/db/migrations.js'); expect((await Promise.all([migrate(db), migrate(db)])).flat()).toEqual([]); });
    it('makes the first Super Admin once, with the token, and never again', async () => {
      const b = browser(), form = { name: 'Owner', email: 'owner@example.com', password: PASS };
      expect((await b.get('/setup')).status).toBe(200); expect((await b.post('/setup', { ...form, setup: 'wrong' })).status).toBe(422);
      const r = await b.post('/setup', { ...form, setup: SETUP }); expect(r.headers.location).toBe('/admin'); expect((await b.get('/admin')).status).toBe(200); expect((await b.get('/admin/customers?q=own%25er_')).status).toBe(200);
      expect((await request(app).get('/setup')).status).toBe(404); expect((await request(app).post('/setup').type('form').send({ ...form, setup: SETUP })).status).toBe(404);
    });
    it('emailed links never use a host name a stranger sent', async () => {
      const own = (await db('settings').where({ name: 'address' }).first()).value; expect(json(own).origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/); await person('target@example.com'); outbox = [];
      await request(app).post('/forgot-password').set('Host', 'evil.example').type('form').send({ email: 'target@example.com' }); await expect.poll(() => outbox.length).toBe(1); expect(JSON.stringify(outbox)).not.toContain('evil.example'); expect(outbox[0].text).toContain(`${json(own).origin}/`);
      const r = await request(app).get('/').set('X-Forwarded-Proto', 'https').set('Host', 'evil.example'); expect(r.text).not.toContain('evil.example');
    });
    it('launch checks say plainly what is missing', async () => {
      const s = await signedIn('checks@example.com', 'super_admin'), r = await s.get('/admin/checks'); expect(r.status).toBe(200); for (const t of ['Set APP_URL', 'Remove SETUP_TOKEN', 'Published in your own words', 'It has never run|Add CRON_SECRET']) expect(r.text).toMatch(new RegExp(t)); expect(r.text).not.toContain('k'.repeat(40));
      const m = await signedIn('checks-manager@example.com', 'manager'); expect((await m.get('/admin/checks')).status).toBe(403);
    });
    it('marks the session cookie secure whenever the visitor came over https', async () => {
      const u = await person('cookie@example.com'), go = (h) => request(app).post('/sign-in').set(h).type('form').send({ email: u.email, password: PASS }); expect(String((await go({ 'X-Forwarded-Proto': 'https' })).headers['set-cookie'])).toMatch(/sid=.*HttpOnly; Secure/); expect(String((await go({ 'X-Forwarded-Proto': 'http' })).headers['set-cookie'])).not.toContain('Secure');
    });
    it('demo rows come back from the tables exactly as they went in', async () => {
      const { seedDemo } = await import('../src/db/seed.js'); await seedDemo(db); await seedDemo(db); await store.refresh();
      const plain = (v) => JSON.parse(JSON.stringify(v, (k, x) => (x === null || k === 'updated_at' || k === 'sales_rank' ? undefined : k === 'published_at' ? String(x).slice(0, 10) : x)));
      const byId = (l) => [...l].sort((a, b) => a.id - b.id);
      expect(plain(byId(store.store.books))).toEqual(plain(byId(demo.books).map((b) => ({ is_featured: false, ...b, related: b.related || [] }))));
      expect(plain(byId(store.store.bookFormats))).toEqual(plain(byId(demo.bookFormats))); expect(store.store.salesRank).toEqual(demo.salesRank);
      expect(store.store.collections.map((c) => c.book_ids)).toEqual(demo.collections.map((c) => c.book_ids));
    });
  });

  describe('accounts', () => {
    it('registers, confirms by link once, and stores no readable password or token', async () => {
      const b = browser(); outbox = []; const r = await b.post('/register', { name: 'New Reader', email: 'New@Example.com ', password: PASS, offers: '1' }); expect(r.headers.location).toBe('/verify-email');
      const row = await db('users').where({ email: 'new@example.com' }).first(); expect(row.password_hash).toMatch(/^scrypt\$/); expect(row.verified_at).toBe(null);
      const link = linkIn(outbox[0]); expect((await db('auth_tokens').where({ user_id: row.id }).first()).id).not.toContain(link.split('token=')[1]);
      expect((await b.get(link)).text).toContain('Confirm my email'); expect((await db('users').where({ id: row.id }).first()).verified_at).toBe(null);
      const token = link.split('token=')[1]; expect((await b.post('/verify-email', { token })).status).toBe(200); expect((await b.post('/verify-email', { token })).status).toBe(410);
      expect(await auth.latestConsents('new@example.com')).toEqual({ recommendations: true });
    });
    it('answers the same for a known and an unknown address', async () => {
      await person('known@example.com'); outbox = [];
      const a = await browser().post('/register', { name: 'X', email: 'known@example.com', password: PASS }), c = await browser().post('/register', { name: 'X', email: 'fresh@example.com', password: PASS });
      expect([a.status, a.headers.location]).toEqual([c.status, c.headers.location]); expect(outbox[0].subject).toBe('You already have an account');
      const f = await browser().post('/forgot-password', { email: 'known@example.com' }), g = await browser().post('/forgot-password', { email: 'nobody@example.com' }); const flat = (r) => r.text.replaceAll('known@', 'nobody@').replace(/127\.0\.0\.1:\d+/g, ''); expect(flat(f)).toBe(flat(g));
      const s = await browser().post('/sign-in', { email: 'known@example.com', password: 'wrong password' }), t = await browser().post('/sign-in', { email: 'nobody@example.com', password: 'wrong password' }); expect(flat(s)).toBe(flat(t)); expect(s.text).not.toContain('wrong password');
    });
    it('gives a new session at sign-in and ends it on the server at sign-out', async () => {
      const b = browser(); await person('session@example.com'); const planted = secrets.newToken();
      const r = await b.agent.post('/sign-in').set('Cookie', `sid=${planted}`).type('form').send({ email: 'session@example.com', password: PASS }), sid = /sid=([\w-]+)/.exec(r.headers['set-cookie'].join())[1];
      expect(sid).not.toBe(planted); expect(r.headers['set-cookie'].join()).toMatch(/HttpOnly/); expect(await db('sessions').where({ id: sid }).first()).toBeUndefined();
      await b.get('/account'); await b.post('/sign-out'); expect((await request(app).get('/account').set('Cookie', `sid=${sid}`)).status).toBe(303);
    });
    it('slows down guessing, even with the right password afterwards', async () => {
      await person('guess@example.com'); const b = browser(); for (let i = 0; i < 6; i += 1) await b.post('/sign-in', { email: 'guess@example.com', password: 'nope' });
      const r = await b.post('/sign-in', { email: 'guess@example.com', password: PASS }); expect(r.status).toBe(422); expect(r.text).toContain('Too many tries');
      expect((await logs('Sign-in failed')).filter((l) => l.actor === 'guess@example.com')).toHaveLength(6);
    });
    it('resets a password by link: once, and every old session ends', async () => {
      const b = await signedIn('reset@example.com'); outbox = []; await db('rate_limits').del(); await browser().post('/forgot-password', { email: 'reset@example.com' }); for (let i = 0; i < 40 && !outbox.length; i += 1) await new Promise((r) => { setTimeout(r, 50); });
      const token = linkIn(outbox[0]).split('token=')[1], next = { token, password: 'another long sentence', again: 'another long sentence' }, other = browser();
      const both = await Promise.all([other.post('/reset-password', next), browser().post('/reset-password', next)]); expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
      expect((await b.get('/account')).status).toBe(303); expect((await browser().post('/sign-in', { email: 'reset@example.com', password: 'another long sentence' })).status).toBe(303);
    });
    it('changes a password only with the current one, and signs out other devices', async () => {
      const b = await signedIn('change@example.com'), other = browser(); await other.post('/sign-in', { email: 'change@example.com', password: PASS });
      expect((await b.post('/account/security', { current: 'wrong', password: 'brand new sentence' })).status).toBe(422); expect((await other.get('/account')).status).toBe(200);
      expect((await b.post('/account/security', { current: PASS, password: 'brand new sentence' })).status).toBe(303); expect((await other.get('/account')).status).toBe(303); expect((await b.get('/account')).status).toBe(200);
    });
    it('refuses forms without the page’s own token', async () => {
      const b = await signedIn('csrf@example.com'); b.forget(); expect((await b.agent.post('/account/emails').type('form').send({ journal: '1' })).status).toBe(403); expect((await b.agent.post('/account/emails').type('form').send({ journal: '1', _csrf: 'x' })).status).toBe(403);
      expect((await b.agent.post('/cart/add').type('form').send({ book: 'no-excuses-no-miracles', format: 'ebook' })).status).toBe(403); expect(await db('consents').where({ email: 'csrf@example.com' })).toHaveLength(0);
    });
    it('keeps each reader’s things to themselves', async () => {
      const a = await signedIn('a@example.com'), b = await signedIn('b@example.com'); const form = { label: 'Home', recipient: 'A', phone: '0800', address: '1 Street', city: 'Ikeja', state: 'Lagos' };
      await a.post('/account/addresses', form); await a.post('/account/addresses', { ...form, label: 'Office' }); await a.post('/account/wishlist', { book: 'salt-roads-north' });
      const [home, office] = await db('addresses').where({ user_id: a.user.id }).orderBy('id'); expect([home.is_default, office.is_default]).toEqual([true, false]);
      await b.post('/account/addresses', { action: 'remove', id: home.id }); await b.post('/account/addresses', { action: 'default', id: office.id }); expect(await db('addresses').where({ user_id: a.user.id })).toHaveLength(2);
      await a.post('/account/addresses', { action: 'remove', id: home.id }); expect((await db('addresses').where({ user_id: a.user.id }).first()).is_default).toBe(true);
      expect((await a.get('/account/wishlist')).text).toContain('Salt Roads North'); expect((await b.get('/account/wishlist')).text).toContain('Nothing saved yet');
      const s = await db('sessions').where({ user_id: a.user.id }).first(); await b.post('/account/security', { session: s.id }); expect((await a.get('/account')).status).toBe(200);
      for (const t of ['', '/library', '/orders', '/addresses', '/journal', '/emails', '/security']) { const p = await a.get(`/account${t}`); expect(p.status, t).toBe(200); expect(p.text, t).not.toMatch(/AW-10241|Demo Reader/); }
    });
    it('keeps every consent choice, newest counting', async () => {
      const b = await signedIn('consent@example.com'); await b.post('/account/emails', { journal: '1' }); await b.post('/unsubscribe'); expect(await db('consents').where({ email: 'consent@example.com' })).toHaveLength(2); expect((await auth.latestConsents('consent@example.com')).journal).toBe(false);
    });
  });

  describe('staff', () => {
    it('keeps strangers and customers out of every admin address', async () => {
      expect((await request(app).get('/admin/orders')).headers.location).toBe('/sign-in?next=%2Fadmin%2Forders');
      const c = await signedIn('customer@example.com'); for (const u of ['/admin', '/admin/orders', '/admin/audit/export.csv', '/ADMIN/users', '/admin/role']) expect((await c.get(u)).status, u).toBe(404); expect((await c.post('/admin/role', { role: 'super_admin' })).status).toBe(404);
    });
    it('gives a manager books but not roles, payments or scripts, and ignores the preview cookie', async () => {
      const m = await signedIn('manager@example.com', 'manager'); const { pack } = await import('../src/lib/cookies.js'); m.agent.jar.setCookie(`admin_role=${pack({ role: 'super_admin' })}`);
      expect((await m.get('/admin/books')).status).toBe(200); for (const u of ['/admin/users', '/admin/settings/payments', '/admin/scripts', '/admin/audit']) { expect((await m.get(u)).status, u).toBe(403); expect((await m.post(u, { role: 'admin', email: 'x@example.com' })).status, u).toBe(403); }
      expect((await m.post('/admin/customers/1', { action: 'role', role: 'admin' })).status).toBe(403);
    });
    it('opens every screen for a Super Admin with no example people or sales', async () => {
      const s = await signedIn('super@example.com', 'super_admin'); const { ADMIN_MENU } = await import('../src/lib/permissions.js');
      for (const [, u] of ADMIN_MENU) { const r = await s.get(u); expect(r.status, u).toBe(200); expect(r.text, u).not.toMatch(/reader@example|AW-10241|Infinity|NaN/); }
    });
    it('invites staff, and records the change with before and after', async () => {
      const s = await signedIn('super@example.com', 'super_admin'); outbox = []; await s.get('/admin/users');
      expect((await s.post('/admin/users', { email: 'helper@example.com', name: 'Helper', role: 'support' })).headers.location).toBe('/admin/users?did=invited');
      const b = browser(), token = linkIn(outbox[0]).split('token=')[1]; await b.post('/reset-password', { token, password: PASS, again: PASS }); expect((await b.post('/sign-in', { email: 'helper@example.com', password: PASS })).headers.location).toBe('/admin');
      const h = await auth.findUser({ email: 'helper@example.com' }); expect((await s.post(`/admin/customers/${h.id}`, { action: 'role', role: 'manager' })).status).toBe(303); expect((await b.get('/admin')).status).toBe(303);
      const [l] = await logs('Changed role'); expect([l.actor, l.item, json(l.before_values), json(l.after_values)]).toEqual(['super@example.com', 'helper@example.com', { role: 'support' }, { role: 'manager' }]);
    });
    it('stops an Admin touching a Super Admin, and anyone changing themselves', async () => {
      const a = await signedIn('admin@example.com', 'admin'), owner = await auth.findUser({ email: 'owner@example.com' }); await a.get('/admin/users');
      for (const form of [{ action: 'role', role: 'support' }, { action: 'close' }, { action: 'signout' }, { action: 'two-step' }]) expect((await a.post(`/admin/customers/${owner.id}`, form)).status, form.action).toBe(422);
      expect((await a.post(`/admin/customers/${a.user.id}`, { action: 'role', role: 'super_admin' })).status).toBe(422); await a.post('/admin/users', { email: 'owner@example.com', role: 'support' }); expect((await a.post('/admin/users', { email: 'new-super@example.com', role: 'super_admin' })).status).toBe(403);
      expect((await auth.findUser({ email: 'owner@example.com' })).role).toBe('super_admin'); expect(await auth.findUser({ email: 'new-super@example.com' })).toBe(null);
    });
    it('closes an account at once', async () => {
      const s = await signedIn('super@example.com', 'super_admin'), c = await signedIn('bye@example.com'); await s.get(`/admin/customers/${c.user.id}`); await s.post(`/admin/customers/${c.user.id}`, { action: 'close' });
      expect((await c.get('/account')).status).toBe(303); expect((await browser().post('/sign-in', { email: 'bye@example.com', password: PASS })).status).toBe(422);
    });
    it('asks for a code once two-step sign-in is on, and takes each code once', async () => {
      const m = await signedIn('two@example.com', 'manager'), page = await m.get('/account/security/two-step'), packed = /name="packed" value="([^"]+)"/.exec(page.text)[1], secret = /<strong class="break-words">([A-Z2-7 ]+)</.exec(page.text)[1].replace(/ /g, ''), step = secrets.totpStep();
      expect((await m.post('/account/security/two-step', { packed, code: '000000', current: PASS })).status).toBe(422);
      const on = await m.post('/account/security/two-step', { packed, code: secrets.totpAt(secret, step), current: PASS }); const recovery = /<li class="py-2">([\w-]+)</.exec(on.text)[1]; expect((await db('users').where({ id: m.user.id }).first()).totp_secret).not.toContain(secret);
      const enter = async (code) => { const b = browser(); expect((await b.post('/sign-in', { email: 'two@example.com', password: PASS })).headers.location).toBe('/sign-in/code'); expect((await b.get('/admin')).status).toBe(303); return b.post('/sign-in/code', { code }); };
      expect((await enter(secrets.totpAt(secret, step))).status).toBe(422); expect((await enter(secrets.totpAt(secret, step + 1))).headers.location).toBe('/admin'); expect((await enter(recovery)).headers.location).toBe('/admin'); expect((await enter(recovery)).status).toBe(422);
    });
    it('never writes a password, token or code into the audit log, and flags repeated failures', async () => {
      const text = JSON.stringify(await db('audit_logs')); for (const s of [PASS, SETUP, 'wrong password']) expect(text).not.toContain(s);
      const { findFlags } = await import('../src/services/admin.js'), g = await auth.findUser({ email: 'guess@example.com' }), { getCustomer } = await import('../src/services/admin.js'); expect((await getCustomer(g.id)).flags[0]).toContain('6 failed sign-ins'); expect(findFlags([])).toEqual([]);
      const s = await signedIn('super@example.com', 'super_admin'); const r = await s.get('/admin/audit/export.csv?user=guess'); expect(r.text.trim().split('\r\n').length).toBeGreaterThan(6); expect((await logs('Exported audit log'))[0].item).toBe('guess');
    });
  });

  it('keeps the shop open if the database stops after starting', async () => {
    const real = db.client.acquireConnection; db.client.acquireConnection = async () => { throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }); };
    try { const r = await request(app).get('/shop').set('Cookie', `sid=${secrets.newToken()}`); expect(r.status).toBe(200); expect((await request(app).get('/health')).body).toEqual({ status: 'degraded', database: 'down' }); } finally { db.client.acquireConnection = real; }
  });
  it('takes the demo shelf away and leaves the real books', async () => { const { removeDemo } = await import('../src/db/seed.js'); await removeDemo(db); await store.refresh(); expect(store.store.books.map((b) => b.id)).toEqual([13, 101, 102, 103, 104, 105, 106]); expect((await request(app).get('/')).status).toBe(200); });
});

it('makes the codes the standard says it should', async () => {
  const { totpAt } = await import('../src/lib/secrets.js'), secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // RFC 6238, appendix B
  for (const [t, code] of [[59, '287082'], [1111111109, '081804'], [2000000000, '279037']]) expect(totpAt(secret, Math.floor(t / 30))).toBe(code);
});
