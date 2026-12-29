import { Router } from 'express';
import { z } from 'zod';
import * as catalogue from '../services/catalogue.js';
import { listEntries } from '../services/content.js';
import { inline } from '../lib/format.js';
import { breadcrumbLd } from '../lib/breadcrumbs.js';
import { fieldErrors, form } from '../lib/forms.js';
import { hoursFor, MOODS, TIMES, WAYS } from '../data/moods.js';
import { db } from '../db/connection.js';
import { readerPrice } from '../services/cart.js';
import { getLibrary, myReview, printOwner, saveReview } from '../services/account.js';

export const shop = Router();

// A bad filter value is ignored rather than refused: shared links must open.
const many = z.preprocess((v) => (v === undefined ? [] : [v].flat()), z.array(z.string().max(80)).max(20)).catch([]);
const nairaToKobo = z.preprocess((v) => (v === '' || v === undefined ? null : Number(v)), z.number().min(0).max(10_000_000).transform((n) => Math.round(n * 100)).nullable()).catch(null);
const Query = z.object({
  q: z.string().trim().max(80).catch(''),
  format: many.transform((v) => v.filter((x) => x in catalogue.FORMAT_LABELS)),
  category: many, author: many, language: many,
  min: nairaToKobo, max: nairaToKobo,
  rating: z.coerce.number().int().min(1).max(5).nullable().catch(null),
  available: z.literal('1').transform(() => true).catch(false),
  sort: z.enum(Object.keys(catalogue.SORTS)).catch('featured'),
  view: z.enum(['grid', 'list']).catch('grid'),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});

/** Query string for the current filters with some changed. Defaults are left out. */
function linker(path, f) {
  return (change = {}) => {
    const next = { ...f, page: 1, ...change }, qs = new URLSearchParams();
    if (next.q) qs.set('q', next.q);
    for (const key of ['format', 'category', 'author', 'language']) next[key].forEach((v) => qs.append(key, v));
    for (const key of ['min', 'max']) if (next[key] !== null) qs.set(key, next[key] / 100);
    if (next.rating) qs.set('rating', next.rating);
    if (next.available) qs.set('available', '1');
    if (next.sort !== 'featured') qs.set('sort', next.sort);
    if (next.view !== 'grid') qs.set('view', next.view);
    if (next.page > 1) qs.set('page', next.page);
    return qs.size ? `${path}?${qs}` : path;
  };
}

/** Removable labels for whatever is switched on. */
function activeFilters(f, options, link, naira) {
  const chips = [];
  if (f.q) chips.push({ label: `“${f.q}”`, url: link({ q: '' }) });
  for (const [key, group] of [['format', 'formats'], ['category', 'categories'], ['author', 'authors'], ['language', 'languages']]) {
    for (const v of f[key]) { const o = options[group].find((x) => x.value === v); if (o) chips.push({ label: o.label, url: link({ [key]: f[key].filter((x) => x !== v) }) }); }
  }
  if (f.min !== null) chips.push({ label: `From ${naira(f.min)}`, url: link({ min: null }) });
  if (f.max !== null) chips.push({ label: `Up to ${naira(f.max)}`, url: link({ max: null }) });
  if (f.rating) chips.push({ label: `Rated ${f.rating} or more`, url: link({ rating: null }) });
  if (f.available) chips.push({ label: 'In stock', url: link({ available: false }) });
  return chips;
}

async function shopPage(req, res, category = null) {
  const f = Query.parse(req.query), path = category ? category.url : '/shop';
  if (category) f.category = [];
  const [result, options, categories] = await Promise.all([
    catalogue.listBooks(category ? { ...f, category: [category.slug] } : f), catalogue.getFilterOptions(), catalogue.listCategories(),
  ]);
  const link = linker(path, f), chips = activeFilters(f, options, link, res.locals.money);
  const title = f.q ? `Results for “${f.q}”` : category?.name || (f.format.length === 1 ? { physical: 'Books in print', ebook: 'eBooks', audiobook: 'Audiobooks', complete: 'Complete Editions' }[f.format[0]] : 'All books');
  await res.page('pages/shop', {
    title, category, categories, filters: f, options, result, link, chips, sorts: catalogue.SORTS, formPath: path,
    description: category?.description || 'Browse every title in print, as an eBook or as an audiobook. Filter by subject, author, price and format.',
    noindex: Boolean(f.q) || chips.length > 1,
    jsonLd: { '@context': 'https://schema.org', ...breadcrumbLd(res.locals.origin, [['Shop', '/shop'], ...(category ? [[category.name, category.url]] : [])]) },
  });
}

shop.get('/shop', (req, res) => shopPage(req, res));
shop.get('/categories', (req, res) => res.redirect(301, '/shop'));
shop.get('/categories/:slug', async (req, res, next) => {
  const category = await catalogue.getCategory(req.params.slug);
  return category ? shopPage(req, res, category) : next();
});

// A review comes from someone who has the book, and waits for staff to read it.
const Review = z.object({ rating: z.coerce.number('Choose a rating.').int().min(1, 'Choose a rating.').max(5), body: z.string().trim().min(20, 'Write a sentence or two.').max(2000), reviewer: z.string().trim().min(1, 'Enter a name to show.').max(60) });
const reviewPage = async (req, res, next, data) => {
  const book = db && await catalogue.getBook(req.params.slug), viewer = res.locals.viewer; if (!book) return next();
  if (!viewer) return res.redirect(303, `/sign-in?next=${encodeURIComponent(req.path)}`);
  if (!(await getLibrary(viewer)).some((r) => r.book.id === book.id)) return res.status(403).page('pages/message', { title: 'Reviews come from readers', message: 'We could not find this book in your orders. If you bought it as a guest, confirm the same email address on your account.', action: ['Back to the book', book.url], noindex: true });
  const r = await data(book, viewer); return res.status(Object.keys(r.errors || {}).length ? 422 : 200).page('pages/review', { title: `Review ${book.title}`, noindex: true, book, errors: {}, sent: false, ...r });
};
shop.get('/books/:slug/review', (req, res, next) => reviewPage(req, res, next, async (book, viewer) => ({ values: await myReview(viewer, book.id) || { reviewer: viewer.name.split(' ')[0] } })));
shop.post('/books/:slug/review', form, (req, res, next) => reviewPage(req, res, next, async (book, viewer) => {
  const p = Review.safeParse(req.body); if (!p.success) return { values: req.body, errors: fieldErrors(p.error) };
  await saveReview(req, viewer, book, p.data); return { values: {}, sent: true };
}));

// The book finder. Staff choose the moods, so an empty shop has no finder yet.
shop.get('/find', async (req, res) => {
  const pick = (name, options) => (Object.hasOwn(options, String(req.query[name])) ? req.query[name] : ''), answers = { feel: pick('feel', MOODS), time: pick('time', TIMES), how: pick('how', WAYS) }, asked = Boolean(answers.feel || answers.time || answers.how);
  const score = (b) => { const hours = hoursFor(b, answers.how), can = b.formats.filter((f) => f.is_available && (answers.how === 'listen' ? ['audiobook', 'complete'] : ['physical', 'ebook', 'complete']).includes(f.type)).length > 0, [, , from, to] = TIMES[answers.time] || [];
    return [answers.feel ? b.moods?.includes(answers.feel) : true, answers.time ? hours !== null && hours >= from && hours < to : true, answers.how ? can : true]; };
  const rated = asked ? (await catalogue.getBestsellers(500)).map((b) => ({ b, s: score(b) })).filter(({ s }) => s[2] && (s[0] || !answers.feel)) : [], full = rated.filter(({ s }) => s.every(Boolean));
  return res.page('pages/find', { title: 'Find a book', description: 'Three short questions that lead to a book worth your time.', noindex: asked, MOODS, TIMES, WAYS, answers, asked, exact: full.length > 0, books: (full.length ? full : rated).slice(0, 8).map(({ b }) => b) });
});
shop.get('/collections', async (req, res) => res.page('pages/collections', {
  title: 'Collections', description: 'Short shelves put together by hand, each for a particular mood.',
  collections: await catalogue.listCollections(), categories: await catalogue.listCategories(),
}));
shop.get('/collections/:slug', async (req, res, next) => {
  const collection = await catalogue.getCollection(req.params.slug);
  if (!collection) return next();
  return res.page('pages/collection', {
    title: collection.name, description: collection.description, collection, others: (await catalogue.listCollections()).filter((c) => c.id !== collection.id),
    jsonLd: { '@context': 'https://schema.org', ...breadcrumbLd(res.locals.origin, [['Collections', '/collections'], [collection.name, collection.url]]) },
  });
});

const SCHEMA_FORMAT = { physical: { Hardcover: 'Hardcover', Paperback: 'Paperback' }, ebook: 'EBook', audiobook: 'AudiobookFormat' };
function bookLd(book, origin) {
  return {
    '@context': 'https://schema.org',
    '@graph': [breadcrumbLd(origin, [['Shop', '/shop'], [book.category.name, `/categories/${book.category.slug}`], [book.title, book.url]]), {
      '@type': ['Book', 'Product'], name: book.title, ...(book.subtitle ? { alternativeHeadline: book.subtitle } : {}), description: book.hook, url: origin + book.url, image: origin + book.images.large, inLanguage: book.language,
      author: book.authors.map((a) => ({ '@type': 'Person', name: a.name, url: `${origin}/authors/${a.slug}` })),
      // Demo reviews are left out: search engines must only be given real ones.
      ...(book.rating && !book.is_demo ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: book.rating.toFixed(1), reviewCount: book.review_count } } : {}),
      workExample: book.formats.filter((f) => f.type !== 'complete').map((f) => {
        const kind = SCHEMA_FORMAT[f.type];
        return { '@type': 'Book', bookFormat: `https://schema.org/${typeof kind === 'string' ? kind : kind[f.binding] || 'Paperback'}`, ...(f.isbn ? { isbn: f.isbn } : {}), offers: { '@type': 'Offer', price: (f.current_price_kobo / 100).toFixed(2), priceCurrency: 'NGN', availability: `https://schema.org/${f.is_available ? 'InStock' : 'OutOfStock'}`, url: `${origin}${book.url}?format=${f.type}` } };
      }),
    }],
  };
}

shop.get('/books/:slug', async (req, res, next) => {
  const book = await catalogue.getBook(req.params.slug);
  if (!book) return next();
  const asked = book.formats.find((f) => f.type === req.query.format);
  const mine = (await printOwner(res.locals.viewer))?.get(book.id), reader = book.formats.filter((f) => mine?.[f.type] && f.is_available && readerPrice(f.current_price_kobo) < f.current_price_kobo).map((f) => ({ label: inline(f.label), price_kobo: readerPrice(f.current_price_kobo) }));
  return res.page('pages/book', {
    reader,
    title: book.seo_title || `${book.title} by ${book.authors[0].name}`, description: book.seo_description || `${book.hook} In ${book.formats.filter((f) => f.type !== 'complete').map((f) => inline(f.label)).join(', ')}.`,
    ogImage: book.images.large, book, selected: asked || book.formats.find((f) => f.is_available) || book.formats[0],
    entries: await listEntries({ book_id: book.id, limit: 3 }), jsonLd: bookLd(book, res.locals.origin),
  });
});
shop.get('/books/:slug/journal', (req, res) => res.redirect(301, `/books/${encodeURIComponent(req.params.slug)}/blog`));
shop.get('/books/:slug/blog', async (req, res, next) => {
  const book = await catalogue.getBook(req.params.slug);
  if (!book) return next();
  return res.page('pages/book-journal', { title: `From the blog: ${book.title}`, description: `Articles, excerpts and notes about ${book.title} by ${book.authors[0].name}.`, ogImage: book.images.large, book, entries: await listEntries({ book_id: book.id }) });
});
