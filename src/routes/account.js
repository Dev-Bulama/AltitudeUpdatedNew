import { Router } from 'express';
import { z } from 'zod';
import { clearCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import * as account from '../services/account.js';
import { COUNTRIES } from '../services/delivery.js';

export const accountRouter = Router();
/** Only paths on this site. "//evil.example" and "/\evil" are not. */
export const safeNext = (v) => (typeof v === 'string' && /^\/(?![/\\])[\w\-/?=&%.]*$/.test(v) ? v : '/account');
const email = z.string().trim().max(254).pipe(z.email('Enter an email address like name@example.com.'));
const password = z.string().min(10, 'Use at least 10 characters. A short sentence works well.').max(200);
const FORMS = {
  '/sign-in': { view: 'sign-in', title: 'Sign in', schema: z.object({ email, password: z.string().min(1, 'Enter your password.') }) },
  '/register': { view: 'register', title: 'Create an account', schema: z.object({ name: z.string().trim().min(1, 'Enter your name.').max(80), email, password }) },
  '/forgot-password': { view: 'forgot', title: 'Reset your password', schema: z.object({ email }) },
  '/reset-password': { view: 'reset', title: 'Choose a new password', schema: z.object({ password, again: z.string() }).refine((v) => v.password === v.again, { path: ['again'], message: 'The two passwords do not match.' }) },
};
for (const [url, f] of Object.entries(FORMS)) {
  const show = (req, res, data) => res.page(`pages/auth/${f.view}`, { title: f.title, noindex: true, values: {}, errors: {}, done: false, next: safeNext(req.query.next || req.body?.next), ...data });
  accountRouter.get(url, (req, res) => (res.locals.viewer && url !== '/reset-password' ? res.redirect(303, safeNext(req.query.next)) : show(req, res, {})));
  accountRouter.post(url, form, (req, res) => {
    const parsed = f.schema.safeParse(req.body), { password: _p, again: _a, ...values } = req.body; // a password is never sent back
    if (!parsed.success) { res.status(422); return show(req, res, { values, errors: fieldErrors(parsed.error) }); }
    return show(req, res, { values, done: true });
  });
}
accountRouter.get('/verify-email', (req, res) => res.page('pages/auth/verify', { title: 'Check your email', noindex: true }));
accountRouter.post('/demo-account', form, (req, res) => { writeCookie(res, 'viewer', { demo: 1 }, 86400); res.redirect(303, safeNext(req.body.next)); });
accountRouter.post('/sign-out', form, (req, res) => { clearCookie(res, 'viewer'); res.redirect(303, '/'); });
accountRouter.get('/unsubscribe', (req, res) => res.page('pages/unsubscribe', { title: 'Email preferences', noindex: true, done: false }));
accountRouter.post('/unsubscribe', form, (req, res) => res.page('pages/unsubscribe', { title: 'Email preferences', noindex: true, done: true }));

accountRouter.use('/account', (req, res, next) => (res.locals.viewer ? next() : res.redirect(303, `/sign-in?next=${encodeURIComponent(req.originalUrl.split('?')[0])}`)));
const tab = (path, view, title, load) => accountRouter.get(`/account${path}`, async (req, res) => res.page(`pages/account/${view}`, { title, noindex: true, saved: req.query.saved === '1', ...(await load(res.locals.viewer)) }));
tab('', 'overview', 'Your account', async (u) => ({ library: await account.getLibrary(u), orders: await account.listOrders(u) }));
tab('/library', 'library', 'My Library', async (u) => ({ library: await account.getLibrary(u) }));
tab('/orders', 'orders', 'Your orders', async (u) => ({ orders: await account.listOrders(u) }));
tab('/wishlist', 'wishlist', 'Wishlist', async (u) => ({ items: await account.getWishlist(u) }));
tab('/addresses', 'addresses', 'Addresses', async (u) => ({ addresses: await account.getAddresses(u) }));
tab('/journal', 'journal', 'Reading journal', async (u) => ({ notes: await account.getNotes(u), library: await account.getLibrary(u) }));
tab('/emails', 'emails', 'Email preferences', async (u) => ({ preferences: await account.getPreferences(u) }));
tab('/security', 'security', 'Security', async (u) => ({ sessions: await account.getSessions(u) }));
accountRouter.get('/account/orders/:number', async (req, res, next) => {
  const order = await account.getOrder(res.locals.viewer, req.params.number);
  return order ? res.page('pages/account/order', { title: `Order ${order.number}`, noindex: true, order, countries: COUNTRIES }) : next();
});
// Phase 2 saves these. For now the page says plainly that nothing was kept.
accountRouter.post(['/account/wishlist', '/account/addresses', '/account/journal', '/account/emails', '/account/security'], form, (req, res) => res.redirect(303, `${req.path}?saved=1`));
