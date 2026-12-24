import { Router } from 'express';
import QRCode from 'qrcode-generator';
import { z } from 'zod';
import { clearCookie, readCookie, readSessionToken, writeCookie, writeSessionToken } from '../lib/cookies.js';
import { config } from '../lib/config.js';
import { fieldErrors, form } from '../lib/forms.js';
import { decrypt, encrypt, newTotpSecret, same } from '../lib/secrets.js';
import { db } from '../db/connection.js';
import { spotOf } from '../services/progress.js';
import * as account from '../services/account.js';
import { audit } from '../services/audit.js';
import * as auth from '../services/auth.js';
import { getBook, getBooksByIds } from '../services/catalogue.js';
import { COUNTRIES } from '../services/delivery.js';
import { allow } from '../services/limits.js';
import { listCodes } from '../services/orders.js';
import { canSend } from '../services/mail.js';

export const accountRouter = Router();
/** Only paths on this site. "//evil.example" and "/\evil" are not. */
export const safeNext = (v) => (typeof v === 'string' && /^\/(?![/\\])[\w\-/?=&%.]*$/.test(v) ? v : '/account');
const email = z.string().trim().max(254).pipe(z.email('Enter an email address like name@example.com.'));
const password = z.string().min(10, 'Use at least 10 characters. A short sentence works well.').max(200);
const text = (max, message) => z.string().trim().min(1, message).max(max);
const TOO_MANY = 'Too many tries. Wait a while and try again.';

// Where someone lands: staff in admin, readers in their account.
const home = (user, next) => (next === '/account' && auth.isStaff(user) ? '/admin' : next);
async function enter(req, res, user, next) {
  await auth.dropSession(readSessionToken(req));
  writeSessionToken(res, await auth.startSession(req, user)); res.redirect(303, home(user, next));
}
// What each form does once accounts are real. Each answers the request, or
// returns what to show. With no database the page explains itself instead.
const FORMS = {
  '/sign-in': { view: 'sign-in', title: 'Sign in', schema: z.object({ email, password: z.string().min(1, 'Enter your password.').max(200) }), run: async (req, res, v, next) => {
    const r = await auth.signIn(req, v.email, v.password);
    if (r.user) return enter(req, res, r.user, next);
    if (r.pending) { writeCookie(res, 'sign_in', { t: r.pending, next }, 600); return res.redirect(303, '/sign-in/code'); }
    return { status: 422, message: r.message };
  } },
  '/register': { view: 'register', title: 'Create an account', schema: z.object({ name: text(80, 'Enter your name.'), email, password, offers: z.string().optional() }), run: async (req, res, v) => {
    if (!(await allow(`register:${req.ip}`, 10, 60))) return { status: 429, message: TOO_MANY };
    await auth.register(req, v, res.locals.origin); return res.redirect(303, '/verify-email');
  } },
  '/forgot-password': { view: 'forgot', title: 'Reset your password', schema: z.object({ email }), run: async (req, res, v) => {
    if (!(await allow(`forgot:${req.ip}`, 10, 60))) return { status: 429, message: TOO_MANY };
    const user = await auth.findUser({ email: auth.cleanEmail(v.email) });
    // The same answer, just as quickly, whether or not the account exists.
    if (user?.status === 'active' && await allow(`forgot:${user.email}`, 3, 60)) auth.sendLink('reset', user, res.locals.origin).then(() => audit(req, 'Asked for a password link', 'Account', { who: user })).catch((e) => console.error('Password link:', e.code || e.message));
    return { done: true };
  } },
  '/reset-password': { view: 'reset', title: 'Choose a new password', schema: z.object({ password, again: z.string(), token: z.string().max(100).default('') }).refine((v) => v.password === v.again, { path: ['again'], message: 'The two passwords do not match.' }), run: async (req, res, v) => {
    const user = await auth.useToken(v.token, ['reset', 'invite']);
    if (!user) return { status: 410, expired: true };
    await auth.setPassword(req, user, v.password, { action: 'Reset password', verified: true }); return { done: true };
  } },
};
for (const [url, f] of Object.entries(FORMS)) {
  const show = (req, res, data = {}) => res.page(`pages/auth/${f.view}`, { title: f.title, noindex: true, values: {}, errors: {}, done: false, expired: false, message: '', token: String(req.query.token || req.body?.token || '').slice(0, 100), canSend: canSend(), next: safeNext(req.query.next || req.body?.next), ...data });
  accountRouter.get(url, async (req, res) => {
    if (res.locals.viewer && url !== '/reset-password') return res.redirect(303, safeNext(req.query.next));
    return show(req, res, db && url === '/reset-password' ? { expired: !(await auth.peekToken(String(req.query.token || ''), ['reset', 'invite'])) } : {});
  });
  accountRouter.post(url, form, async (req, res) => {
    const parsed = f.schema.safeParse(req.body), { password: _p, again: _a, ...values } = req.body; // a password is never sent back
    if (!parsed.success) { res.status(422); return show(req, res, { values, errors: fieldErrors(parsed.error) }); }
    if (!db) return show(req, res, { values, done: true });
    const r = await f.run(req, res, parsed.data, safeNext(req.body.next));
    return res.headersSent ? undefined : show(req, res.status(r.status || 200), { values, ...r });
  });
}
const codePage = (req, res, data = {}) => res.page('pages/auth/code', { title: 'Enter your code', noindex: true, message: '', ...data });
accountRouter.get('/sign-in/code', (req, res) => (readCookie(req, 'sign_in') ? codePage(req, res) : res.redirect(303, '/sign-in')));
accountRouter.post('/sign-in/code', form, async (req, res) => {
  const waiting = readCookie(req, 'sign_in'); if (!db || typeof waiting?.t !== 'string') return res.redirect(303, '/sign-in');
  const r = await auth.finishTwoFactor(req, waiting.t, String(req.body.code || '').slice(0, 20));
  if (r.message) return codePage(req, res.status(422), { message: r.message });
  clearCookie(res, 'sign_in');
  return r.expired ? res.redirect(303, '/sign-in') : enter(req, res, r.user, safeNext(waiting.next));
});

// Opening the link only shows a button: mail scanners open links too.
accountRouter.get('/verify-email', (req, res) => res.page('pages/auth/verify', { title: 'Check your email', noindex: true, token: String(req.query.token || '').slice(0, 100), canSend: canSend(), result: '' }));
accountRouter.post('/verify-email', form, async (req, res) => {
  const user = db && await auth.useToken(String(req.body.token || ''), ['verify']); if (user) await auth.markVerified(req, user);
  return res.status(user ? 200 : 410).page('pages/auth/verify', { title: 'Confirm your email', noindex: true, token: '', canSend: canSend(), result: user ? 'ok' : 'expired' });
});
accountRouter.post('/demo-account', form, (req, res) => { if (!db) writeCookie(res, 'viewer', { demo: 1 }, 86400); res.redirect(303, safeNext(req.body.next)); });
accountRouter.post('/sign-out', form, async (req, res) => { const v = res.locals.viewer; if (db && v) { await auth.endSession(v.id, v.session); await audit(req, 'Signed out', 'Account'); } clearCookie(res, 'viewer'); clearCookie(res, 'sid'); res.redirect(303, '/'); });
accountRouter.get('/unsubscribe', (req, res) => (db && !res.locals.viewer ? res.redirect(303, '/sign-in?next=/account/emails') : res.page('pages/unsubscribe', { title: 'Email preferences', noindex: true, done: false })));
accountRouter.post('/unsubscribe', form, async (req, res) => { if (db && !res.locals.viewer) return res.redirect(303, '/sign-in?next=/account/emails'); if (db) await account.setPreferences(req, res.locals.viewer, {}, 'Unsubscribe page'); return res.page('pages/unsubscribe', { title: 'Email preferences', noindex: true, done: true }); });

// The first Super Admin, for hosts with no command line: works only while
// SETUP_TOKEN is set and no Super Admin exists.
const setupOpen = async (req, res, next) => (db && config.setupToken && !(await auth.superAdminExists()) ? next() : next('router'));
const Setup = z.object({ setup: z.string().max(300), name: text(80, 'Enter your name.'), email, password });
const setupPage = (res, data = {}) => res.page('pages/auth/setup', { title: 'Set up the shop', noindex: true, values: {}, errors: {}, ...data });
accountRouter.get('/setup', setupOpen, (req, res) => setupPage(res));
accountRouter.post('/setup', form, setupOpen, async (req, res) => {
  const parsed = Setup.safeParse(req.body), values = { name: req.body.name, email: req.body.email };
  const errors = !(await allow(`setup:${req.ip}`, 10, 60)) ? { setup: TOO_MANY } : !parsed.success ? fieldErrors(parsed.error) : !same(parsed.data.setup, config.setupToken) ? { setup: 'That is not the SETUP_TOKEN from your hosting settings.' } : null;
  if (errors) return setupPage(res.status(422), { values, errors });
  const { user } = await auth.grantRole(req, { ...parsed.data, role: 'super_admin' }, res.locals.origin);
  await auth.setPassword(req, user, parsed.data.password, { action: 'Set first password', verified: true }); return enter(req, res, user, '/admin');
});

accountRouter.use('/account', (req, res, next) => (res.locals.viewer ? next() : res.redirect(303, `/sign-in?next=${encodeURIComponent(req.method === 'GET' ? req.originalUrl.split('?')[0] : '/account')}`)));
const TABS = {
  '': ['overview', 'Your account', async (u) => ({ library: await account.getLibrary(u), orders: await account.listOrders(u) })],
  '/library': ['library', 'My Library', async (u) => ({ library: await account.getLibrary(u) })],
  '/orders': ['orders', 'Your orders', async (u) => ({ orders: await account.listOrders(u) })],
  '/wishlist': ['wishlist', 'Wishlist', async (u) => ({ items: await account.getWishlist(u) })],
  '/addresses': ['addresses', 'Addresses', async (u) => ({ addresses: await account.getAddresses(u) })],
  '/journal': ['journal', 'Reading journal', async (u) => ({ notes: await account.getNotes(u), library: await account.getLibrary(u) })],
  '/emails': ['emails', 'Email preferences', async (u) => ({ preferences: await account.getPreferences(u) })],
  '/security': ['security', 'Security', async (u) => ({ sessions: await account.getSessions(u), isStaff: auth.isStaff(u), twoFactorAvailable: auth.twoFactorAvailable })],
};
const showTab = async (req, res, path, data = {}) => { const [view, title, load] = TABS[path]; return res.page(`pages/account/${view}`, { title, noindex: true, saved: req.query.saved === '1', values: {}, errors: {}, ...(await load(res.locals.viewer)), ...data }); };
for (const path of Object.keys(TABS)) accountRouter.get(`/account${path}`, (req, res) => showTab(req, res, path));
accountRouter.get('/account/library/:id', async (req, res, next) => { const row = db && (await account.getLibrary(res.locals.viewer)).find((r) => String(r.book.id) === req.params.id && (r.has_audio || r.has_ebook)); return row ? res.page('pages/account/listen', { title: row.book.title, noindex: true, row, spot: await spotOf(res.locals.viewer, row.book.id, 'audiobook') }) : next(); });
accountRouter.get('/account/orders/:number', async (req, res, next) => {
  const order = await account.getOrder(res.locals.viewer, req.params.number);
  return order ? res.page('pages/account/order', { title: `Order ${order.number}`, noindex: true, order, hasCodes: Boolean(db && !order.is_redeemed && (await listCodes(order)).length), countries: COUNTRIES }) : next();
});

accountRouter.get('/account/confirm-email', async (req, res) => {
  const u = res.locals.viewer; if (!db || u.is_verified) return res.redirect(303, '/account');
  if (await allow(`verify:${u.id}`, 3, 60)) await auth.sendLink('verify', u, res.locals.origin);
  return res.redirect(303, '/verify-email');
});
const Address = z.object({ label: text(60, 'Name this address, for example Home.'), recipient: text(120, 'Enter who receives it.'), phone: text(40, 'Enter a phone number for the courier.'), address: text(300, 'Enter the street address.'), landmark: z.string().trim().max(200).default(''), city: text(100, 'Enter the city or town.'), lga: z.string().trim().max(100).default(''), state: text(100, 'Enter the state.'), country: z.enum(Object.keys(COUNTRIES)).default('NG') });
const Note = z.object({ book: z.coerce.number().int(), kind: z.enum(['Note', 'Passage']), body: text(4000, 'Write something first.') });
const rowId = (v) => Math.max(0, Number.parseInt(v, 10) || 0);
// Each returns errors to show, or nothing when saved.
const ACTIONS = {
  '/wishlist': async (req, u) => {
    if (req.body.remove) { await account.removeFromWishlist(u, rowId(req.body.remove)); return null; }
    const book = await getBook(String(req.body.book || '')), format = book?.formats.find((f) => f.type === req.body.format) || book?.formats[0];
    if (format) await account.saveToWishlist(u, book.id, format.type); return null;
  },
  '/addresses': async (req, u) => {
    if (req.body.action === 'default') { await account.useAddressFirst(u, rowId(req.body.id)); return null; }
    if (req.body.action === 'remove') { await account.removeAddress(u, rowId(req.body.id)); return null; }
    const parsed = Address.safeParse(req.body); if (!parsed.success) return fieldErrors(parsed.error);
    return (await account.addAddress(u, parsed.data)) ? null : { label: `You can keep up to ${account.MAX_ADDRESSES} addresses. Remove one first.` };
  },
  '/journal': async (req, u) => {
    if (req.body.remove) { await account.removeNote(u, rowId(req.body.remove)); return null; }
    const parsed = Note.safeParse(req.body); if (!parsed.success) return fieldErrors(parsed.error);
    if (!(await getBooksByIds([parsed.data.book])).length) return { book: 'Choose a book.' };
    await account.addNote(u, { book_id: parsed.data.book, kind: parsed.data.kind, body: parsed.data.body }); return null;
  },
  '/emails': async (req, u) => { await account.setPreferences(req, u, req.body, 'Account page'); return null; },
  '/security': async (req, u) => {
    if (req.body.session) { await auth.endSession(u.id, String(req.body.session)); await audit(req, 'Signed out a device', 'Account'); return null; }
    const next = password.safeParse(req.body.password); if (!next.success) return { password: next.error.issues[0].message };
    if (!(await auth.confirmPassword(req, u, req.body.current))) return { current: 'That is not your current password.' };
    await auth.setPassword(req, u, next.data, { keep: u.session }); return null;
  },
};
for (const [path, run] of Object.entries(ACTIONS)) accountRouter.post(`/account${path}`, form, async (req, res) => {
  const errors = db && await run(req, res.locals.viewer);
  if (!errors) return res.redirect(303, `/account${path}?saved=1`);
  const { current: _c, password: _p, ...values } = req.body; return showTab(req, res.status(422), path, { errors, values, saved: false });
});

// Two-step sign-in, for staff. The new secret travels encrypted in the form,
// and is stored only after the app has shown a working code.
const twoStep = (req, res, next) => (db && auth.isStaff(res.locals.viewer) && auth.twoFactorAvailable ? next() : next('router'));
const setUp = (res, secret, data = {}) => {
  const u = res.locals.viewer, name = res.locals.settings.store_name, uri = `otpauth://totp/${encodeURIComponent(`${name}:${u.email}`)}?secret=${secret}&issuer=${encodeURIComponent(name)}`, qr = QRCode(0, 'M'); qr.addData(uri); qr.make();
  return res.page('pages/account/two-step', { title: 'Two-step sign-in', noindex: true, errors: {}, codes: null, uri, qr: qr.createDataURL(5, 16), secret: secret.match(/.{1,4}/g).join(' '), packed: encrypt(`${u.id}:${secret}`), ...data });
};
accountRouter.get('/account/security/two-step', twoStep, (req, res) => (res.locals.viewer.has_two_factor ? res.redirect(303, '/account/security') : setUp(res, newTotpSecret())));
accountRouter.post('/account/security/two-step', form, twoStep, async (req, res) => {
  const u = res.locals.viewer;
  if (req.body.action === 'off') {
    if (!(await auth.confirmPassword(req, u, req.body.current))) return showTab(req, res.status(422), '/security', { errors: { off: 'That is not your current password.' }, saved: false });
    await auth.disableTwoFactor(req, u); return res.redirect(303, '/account/security?saved=1');
  }
  let secret; try { const [id, s] = decrypt(String(req.body.packed || '')).split(':'); if (Number(id) === u.id) secret = s; } catch { /* changed or too old */ }
  if (!secret) return res.redirect(303, '/account/security/two-step');
  if (!(await auth.confirmPassword(req, u, req.body.current))) return setUp(res.status(422), secret, { errors: { current: 'That is not your current password.' } });
  const codes = await auth.enableTwoFactor(req, u, secret, req.body.code);
  return codes ? setUp(res, secret, { codes }) : setUp(res.status(422), secret, { errors: { code: 'That code did not match. Check the time on your phone, then try the next code.' } });
});
