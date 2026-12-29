// What search engines read first: every page worth finding, and the ones to
// leave alone. Built from what is published now, so nothing needs updating.
import { Router } from 'express';
import { listAuthors, listCategories, listCollections, listTitles } from '../services/catalogue.js';
import { listEntries, listPages } from '../services/content.js';
import { listResources } from '../services/growth.js';

export const sitemap = Router();
const xml = (s) => String(s).replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10); };

export async function listAddresses() {
  const [books, authors, categories, collections, entries, pages] = await Promise.all([listTitles(), listAuthors(), listCategories(), listCollections(), listEntries(), listPages()]);
  const writers = authors.filter((a) => books.some((b) => b.authors.some((x) => x.id === a.id))), shelves = collections.filter((c) => c.books?.length);
  const all = [
    ['/'], ['/shop'], ['/audit/test'], ['/bulk-orders'],
    ...pages.map((p) => [p.slug === 'home' ? '/' : `/${p.slug}`, p.updated_at]),
    ...books.map((b) => [b.url, b.updated_at || b.published_at]),
    ...categories.filter((c) => c.book_count).map((c) => [c.url]),
    ...(writers.length ? [['/authors']] : []), ...writers.map((a) => [`/authors/${a.slug}`]),
    ...(shelves.length ? [['/collections']] : []), ...shelves.map((c) => [`/collections/${c.slug}`]),
    ...listResources().map((r) => [r.url]),
    ...(entries.length ? [['/blog', entries[0].published_at]] : []), ...entries.map((e) => [e.url, e.published_at]),
  ];
  return [...new Map(all.map(([path, changed]) => [path, day(changed)]))].map(([path, changed]) => ({ path, changed }));
}
sitemap.get('/sitemap.xml', async (req, res) => {
  const rows = (await listAddresses()).map(({ path, changed }) => `<url><loc>${xml(encodeURI(res.locals.origin + path))}</loc>${changed ? `<lastmod>${changed}</lastmod>` : ''}</url>`);
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`);
});
sitemap.get('/robots.txt', (req, res) => res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(`User-agent: *
Disallow: /admin
Disallow: /account
Disallow: /cart
Disallow: /checkout
Disallow: /order/
Disallow: /search/

Sitemap: ${res.locals.origin}/sitemap.xml
`));
