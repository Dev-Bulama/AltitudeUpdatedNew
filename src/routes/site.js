import express, { Router } from 'express';
import { z } from 'zod';
import { getPage } from '../services/content.js';
import { getBooksByIds, searchBooks } from '../services/catalogue.js';
import { shop } from './shop.js';
import { journal } from './journal.js';
import { sameOrigin } from '../lib/forms.js';
import { cart } from './cart.js';
import { checkout } from './checkout.js';
import { orders } from './orders.js';
import { adminPayments } from './admin-payments.js';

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
  const parsed = z.object({ email: z.email().max(254) }).safeParse(req.body ?? {});
  const [status, message] = !sameOrigin(req) ? [403, 'Please sign up from our own page.']
    : !parsed.success ? [422, 'That email address looks incomplete. Check it and try again.']
      // Phase 5 records consent and sends a confirmation email here.
      : [200, 'Thank you. This is a preview, so your address was not saved.'];
  if (wantsJson) return res.status(status).json({ ok: status === 200, message });
  return res.status(status).page('pages/message', { title: status === 200 ? 'Thank you' : 'Please try again', message, noindex: true });
});

// Component sheet for reviewing the design system.
site.get('/styleguide', async (req, res) => res.page('pages/styleguide', { title: 'Component sheet', noindex: true, books: await getBooksByIds([1, 5, 9]) }));

site.use(shop);
site.use(journal);
site.use(cart);
site.use(checkout);
site.use(orders);
site.use(adminPayments);

// Links that already exist in menus but belong to later Phase 1 batches.
// Each batch removes its own prefixes; the list is empty when Phase 1 ends.
const UPCOMING = ['/authors', '/about', '/contact', '/policies', '/sign-in', '/account'];
site.get(UPCOMING.flatMap((p) => [p, `${p}/*rest`]), (req, res) => res.page('pages/upcoming', { title: 'Still being shelved', noindex: true }));
