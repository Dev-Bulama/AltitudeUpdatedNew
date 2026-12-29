import express, { Router } from 'express';
import { z } from 'zod';
import { getPage } from '../services/content.js';
import { getBooksByIds, searchBooks } from '../services/catalogue.js';
import { shop } from './shop.js';
import { journal } from './journal.js';
import { sameOrigin } from '../lib/forms.js';
import { digest } from '../lib/secrets.js';
import { db } from '../db/connection.js';
import { allow } from '../services/limits.js';
import { canSend } from '../services/mail.js';
import { queueEmail, sendSoon } from '../services/outbox.js';
import { cart } from './cart.js';
import { checkout } from './checkout.js';
import { orders } from './orders.js';
import { filesRouter } from './files.js';
import { emailRouter } from './email.js';
import { accountRouter } from './account.js';
import { pagesRouter } from './pages.js';
import { saveLead } from '../services/growth.js';
import { growthRouter } from './growth.js';
import { adminRouter } from './admin.js';
import { sitemap } from './sitemap.js';

export const site = Router();

site.get('/', async (req, res) => {
  const page = await getPage('home');
  await res.page('pages/home', {
    page, title: page.seo.title, description: page.seo.description, fullTitle: true,
    jsonLd: { '@context': 'https://schema.org', '@type': 'BookStore', name: res.locals.settings.store_name, url: `${res.locals.origin}/`, logo: `${res.locals.origin}/img/brand/logo-stacked.webp` },
  });
});

site.get('/search/suggest', async (req, res) => {
  const { q } = z.object({ q: z.string().trim().max(80).catch('') }).parse(req.query);
  await res.fragment('partials/search-results', { q, books: await searchBooks(q) });
});

site.post('/newsletter', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
  const wantsJson = req.accepts(['html', 'json']) === 'json';
  const parsed = z.object({ email: z.string().trim().max(254).pipe(z.email()), name: z.string().trim().max(80).catch('') }).safeParse(req.body ?? {}), agreed = req.body?.agree === '1';
  const email = parsed.data?.email.toLowerCase(), live = db && sameOrigin(req) && parsed.success && agreed;
  // The address joins the list only when its owner follows the link we send.
  if (live && await allow(`join:${req.ip}`, 10, 60) && await allow(`join:${email}`, 3, 1440)) { await saveLead({ source: 'newsletter', email, name: parsed.data.name, item: 'Email list', wants_letters: true }); await queueEmail('subscribe', { key: `join:${digest(email).slice(0, 40)}:${Math.floor(Date.now() / 600_000)}`, to: email, data: { origin: res.locals.origin } }); sendSoon(); }
  const [status, message] = !sameOrigin(req) ? [403, 'Please sign up from our own page.']
    : !parsed.success ? [422, 'That email address looks incomplete. Check it and try again.']
      : !agreed ? [422, 'Tick the box to say you want our emails.']
      : live ? [200, canSend() ? 'Thank you. Check your inbox and tap the link to confirm.' : 'Thank you. We will email you a link to confirm as soon as we can.']
      : [200, 'Thank you. This is a preview, so your address was not saved.'];
  if (wantsJson) return res.status(status).json({ ok: status === 200, message, field: parsed.success ? 'agree' : 'email' });
  return res.status(status).page('pages/message', { title: status === 200 ? 'Thank you' : 'Please try again', message, noindex: true });
});

// Component sheet for reviewing the design system.
site.get('/styleguide', async (req, res) => res.page('pages/styleguide', { title: 'Component sheet', noindex: true, books: await getBooksByIds([1, 5, 9]) }));

site.use(sitemap);
site.use(growthRouter);
site.use(shop);
site.use(journal);
site.use(cart);
site.use(checkout);
site.use(orders);
site.use(filesRouter);
site.use(emailRouter);
site.use(adminRouter);
site.use(accountRouter);
site.use(pagesRouter); // last: answers any address made in the page builder
