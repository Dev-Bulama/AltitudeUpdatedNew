import crypto from 'node:crypto';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { config } from './lib/config.js';
import { asset } from './lib/assets.js';
import * as format from './lib/format.js';
import { renderer } from './lib/render.js';
import { getMenus, getSettings } from './services/content.js';
import { readCookie, readSessionToken } from './lib/cookies.js';
import { digest } from './lib/secrets.js';
import { crop, face, pic } from './services/media.js';
import { oldLink } from './lib/old-links.js';
import { settingOf } from './lib/settings.js';
import { foreignPrice } from './services/payments.js';
import { ready, store } from './lib/store.js';
import { db } from './db/connection.js';
import { readSession } from './services/auth.js';
import { getViewer } from './services/account.js';
import { countItems, parseCart } from './services/cart.js';
import { mediaRouter } from './routes/media.js';
import { site } from './routes/site.js';

const root = path.resolve(import.meta.dirname, '..');
export const app = express();

// Sets the theme before first paint. Allowed in the CSP by hash, not 'unsafe-inline'.
const themeScript = "(function(d){d.classList.add('js');if(!d.dataset.theme)d.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'})(document.documentElement)";
const themeHash = `'sha256-${crypto.createHash('sha256').update(themeScript).digest('base64')}'`;
const https = config.appUrl.startsWith('https://');

app.set('trust proxy', config.proxies);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'", themeHash], styleSrc: ["'self'"], styleSrcAttr: ["'unsafe-inline'"],
      mediaSrc: ["'self'", 'blob:'], imgSrc: ["'self'", 'data:', 'blob:'], fontSrc: ["'self'"], connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"],
      formAction: ["'self'", 'https://checkout.paystack.com', 'https://www.paypal.com', 'https://www.sandbox.paypal.com'], frameAncestors: ["'self'"], ...(https ? { upgradeInsecureRequests: [] } : {}),
    },
  },
  strictTransportSecurity: https ? { maxAge: 15552000 } : false,
}));
app.use(compression());

// Always 200 while the process answers: the database has its own line, so a
// monitor can tell the two apart.
app.get('/health', async (req, res) => {
  let database = 'not set up';
  if (db) database = await Promise.race([db.raw('SELECT 1').then(() => 'ok', () => 'down'), new Promise((r) => { setTimeout(r, 4000, 'down').unref(); })]);
  res.set('Cache-Control', 'no-store').json({ status: database === 'down' ? 'degraded' : 'ok', database });
});

const statics = (dir, maxAge, immutable = false) => express.static(path.join(root, 'public', dir), { maxAge, immutable, index: false, fallthrough: false });
app.use('/build', statics('build', '1y', true));
app.use('/fonts', statics('fonts', '1y', true));
// Mail apps on the web load these pictures from their own address.
app.use('/img', (_req, res, next) => { res.set('Cross-Origin-Resource-Policy', 'cross-origin'); next(); }, statics('img', '7d'));
app.use('/audio', statics('audio', '7d')); // express.static answers Range requests

app.use(renderer(path.join(root, 'views')));
const closed = (res) => res.status(503).set('Retry-After', '1800').fragment('pages/maintenance', { asset });
if (config.maintenance) app.use((req, res) => closed(res));
app.use(async (req, res, next) => {
  try { await ready(); } catch (err) { console.error('The database is not answering:', err.code || err.message); return closed(res); }
  return next();
});
app.use(mediaRouter); // before anyone is looked up: pictures need no session
// If the database blinks, the shop stays open and people are simply signed out for a moment.
const COMPANY = ['legal_name', 'about', 'consent_text', 'location', 'hours', 'facebook', 'instagram', 'youtube', 'tiktok'];
const viewerFor = (req) => readSession(readSessionToken(req)).catch((err) => { console.error('Could not read a session:', err.code || err.message); return null; });
app.use(async (req, res, next) => {
  const cookie = /(?:^|;\s*)theme=(light|dark)\b/.exec(req.headers.cookie || '');
  const [settings, menus, viewer] = await Promise.all([getSettings(), getMenus(), db ? viewerFor(req) : getViewer(readCookie(req, 'viewer'))]);
  const origin = config.appUrl || (db && store.groups?.address?.origin) || `${req.protocol}://${req.get('host')}`;
  Object.assign(res.locals, { ...format, pic, face, crop, asset, settings, menus, foreignPrice, viewer, company: Object.fromEntries(COMPANY.map((k) => [k, settingOf(store.groups, k)])), live: Boolean(db), hasDemo: store.books.some((b) => b.is_demo), hasFinder: store.books.some((b) => b.status === 'published' && b.moods?.length), csrf: viewer?.session ? digest(`csrf:${readSessionToken(req)}`) : '', cartCount: countItems(parseCart(readCookie(req, 'cart'))), themeScript, theme: cookie?.[1] || '', path: req.path, origin, canonical: origin + (req.path === '/' ? '/' : req.path.replace(/\/$/, '')) });
  // Pages with someone's cart in them must not be stored by shared caches.
  res.set('Cache-Control', 'private, no-cache');
  next();
});
app.use(site);

// An address that changed still works: old links and search results follow it.
app.use((req, res, next) => { const moved = req.method === 'GET' && store.redirects?.find((r) => r.from_path === req.path.toLowerCase().replace(/(.)\/$/, '$1')); const to = moved?.to_path || (req.method === 'GET' && oldLink(req.path)); return to ? res.redirect(301, to) : next(); });
app.use((req, res) => res.status(404).page('pages/404', { title: 'Page not found', noindex: true }));
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  if (res.headersSent) return next(err);
  // Never let a broken template turn an error page into a crash.
  if (status === 404 || !res.page) return res.status(status).type('text').send(status === 404 ? 'Not found' : 'Something went wrong.');
  return res.status(status).page('pages/500', { title: 'Something went wrong', noindex: true })
    .catch(() => res.type('text').send('Something went wrong. Please try again.'));
});
