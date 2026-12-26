// Data access for books. Rows come from the store: the database, or the demo
// shelf when no database is set up.
import { db } from '../db/connection.js';
import { store } from '../lib/store.js';
import { NO_IMAGE } from './media.js';

export const FORMAT_LABELS = { physical: 'Print', ebook: 'Ebook', audiobook: 'Audiobook', complete: 'Complete Edition' };
const priceOf = (f) => f.sale_price_kobo ?? f.price_kobo;

const lowest = (rows) => (rows.length ? Math.min(...rows.map((f) => f.current_price_kobo)) : null);
/** Facts read from the uploaded files, once there are any. */
function fromFiles(f) {
  const files = store.bookFiles.filter((x) => x.book_id === f.book_id && (f.type === 'ebook' ? x.kind !== 'audio' : x.kind === 'audio')), sum = (k) => files.reduce((n, x) => n + (x[k] || 0), 0);
  if (f.type === 'ebook') return files.length ? { files: files.map((x) => x.kind.toUpperCase()).sort().reverse(), file_size_kb: Math.round(Math.max(...files.map((x) => x.size_bytes)) / 1024) } : { files: f.files || [] };
  return f.type === 'audiobook' && files.length ? { chapter_count: files.length, duration_minutes: files.every((x) => x.seconds) ? Math.max(1, Math.round(sum('seconds') / 60)) : f.duration_minutes || null } : {};
}
/** In print while there is stock. A digital format opens once its files are
 *  uploaded, so nobody can pay for something we cannot send. */
function sellable(f) {
  const ready = f.type === 'physical' ? f.stock > 0 : !db || f.type === 'complete' || store.bookFiles.some((x) => x.book_id === f.book_id && (x.kind === 'audio') === (f.type === 'audiobook'));
  return { is_available: ready, why_not: ready ? '' : f.type === 'physical' ? 'Out of stock' : 'Coming soon' };
}
export function hydrate(book, { hidden = false } = {}) {
  const list = store.bookFormats.filter((f) => f.book_id === book.id && (f.is_active || hidden)).map((f) => ({
    ...f, ...fromFiles(f), label: f.type === 'physical' ? f.binding || 'Print' : FORMAT_LABELS[f.type], current_price_kobo: priceOf(f),
    ...sellable(f),
  }));
  const parts = list.filter((f) => f.type !== 'complete');
  const complete = list.find((f) => f.type === 'complete');
  if (complete) {
    complete.parts_total_kobo = parts.reduce((n, f) => n + f.current_price_kobo, 0);
    complete.saving_kobo = complete.parts_total_kobo - complete.current_price_kobo;
    const missing = parts.find((f) => f.why_not === 'Coming soon') || parts.find((f) => !f.is_available); complete.is_available = !missing; complete.why_not = missing?.why_not || '';
  }
  const bookReviews = store.reviews.filter((r) => r.book_id === book.id && r.status === 'approved');
  // The books we came with have a full set of drawn art. An uploaded cover has
  // three sizes, and the 3D book fills in a plain spine and back.
  const image = book.cover || (book.art === null ? NO_IMAGE : `/img/covers/${book.art || book.slug}`), drawn = !book.cover && book.art !== null;
  return {
    ...book,
    url: `/books/${book.slug}`,
    review_count: bookReviews.length,
    series: store.series.find((s) => s.id === book.series_id) || null,
    authors: book.authors.map((id) => store.authors.find((a) => a.id === id)),
    category: store.categories.find((c) => c.id === book.category_id),
    formats: list,
    from_price_kobo: lowest(parts.filter((f) => f.is_available)) ?? lowest(list),
    rating: bookReviews.length ? bookReviews.reduce((n, r) => n + r.rating, 0) / bookReviews.length : null,
    // Browsers keep pictures for a week: ?v changes when a supplied back cover does.
    images: { small: `${image}-200.webp`, medium: `${image}-400.webp`, large: `${image}-800.webp`, back: book.back_cover ? `${book.back_cover}-800.webp` : drawn ? `${image}-back.webp${book.supplied_cover ? '?v=2' : ''}` : null, spine: drawn ? `${image}-spine.webp` : null, foil: drawn && !book.supplied_cover ? `${image}-foil.webp` : null, poster: drawn ? `/img/scenes/poster-${book.art || book.slug}` : null },
  };
}
const published = () => store.books.filter((b) => b.status === 'published' && b.published_at <= new Date().toISOString() && store.bookFormats.some((f) => f.book_id === b.id && f.is_active));
const inOrder = (ids) => ids.map((id) => published().find((b) => b.id === id)).filter(Boolean).map(hydrate);

export const getBooksByIds = async (ids) => inOrder(ids);
export const listTitles = async () => published().map(hydrate).sort((a, b) => a.title.localeCompare(b.title));
export const getNewArrivals = async (limit) => published().sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, limit).map(hydrate);
export const getBestsellers = async (limit) => inOrder(store.salesRank).slice(0, limit);
export const getAuthor = async (id) => {
  const author = store.authors.find((a) => a.id === id);
  return author && { ...author, url: `/authors/${author.slug}`, books: published().filter((b) => b.authors.includes(id)).map(hydrate) };
};
export const listAuthors = async () => Promise.all([...store.authors].sort((a, b) => Number(a.is_demo) - Number(b.is_demo)).map((a) => getAuthor(a.id)));
export const getAuthorBySlug = async (slug) => { const a = store.authors.find((x) => x.slug === slug); return a ? getAuthor(a.id) : null; };
const withBooks = (c) => ({ ...c, url: `/collections/${c.slug}`, books: inOrder(c.book_ids) });
export const getCollections = async (ids) => ids.map((id) => store.collections.find((c) => c.id === id)).filter(Boolean)
  .map(withBooks);
export const getReviews = async (ids) => ids.map((id) => store.reviews.find((r) => r.id === id)).filter((r) => r?.status === 'approved')
  .map((r) => ({ ...r, book: inOrder([r.book_id])[0] }));
export const getFormatSummary = async () => ['physical', 'ebook', 'audiobook'].map((type) => {
  const rows = store.bookFormats.filter((f) => f.type === type && published().some((b) => b.id === f.book_id) && f.is_active && (type !== 'physical' || f.stock > 0));
  return { type, count: rows.length, from_price_kobo: rows.length ? Math.min(...rows.map(priceOf)) : null };
});

export const listCollections = async () => store.collections.map(withBooks);
export const getCollection = async (slug) => store.collections.filter((c) => c.slug === slug).map(withBooks)[0] || null;
export const listCategories = async () => store.categories.map((c) => ({ ...c, url: `/categories/${c.slug}`, book_count: published().filter((b) => b.category_id === c.id).length }));
export const getCategory = async (slug) => (await listCategories()).find((c) => c.slug === slug) || null;

const words = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function matches(book, query) {
  const hay = ` ${words(`${book.title} ${book.authors.map((a) => a.name).join(' ')} ${book.category.name} ${book.hook}`).join(' ')}`;
  return words(query).every((w) => hay.includes(` ${w}`));
}
/** Title, author and category match for the header search. */
export const searchBooks = async (query, limit = 5) => (words(query).length ? published().map(hydrate).filter((b) => matches(b, query)).slice(0, limit) : []);

export const SORTS = { featured: 'Featured', bestselling: 'Bestselling', newest: 'Newest', 'price-low': 'Price, low to high', 'price-high': 'Price, high to low', rating: 'Highest rated', title: 'Title, A to Z' };
export const PAGE_SIZE = 9;

/** What the filter panel offers. */
export const getFilterOptions = async () => ({
  formats: Object.entries(FORMAT_LABELS).map(([value, label]) => ({ value, label })),
  categories: store.categories.map((c) => ({ value: c.slug, label: c.name })),
  authors: store.authors.map((a) => ({ value: a.slug, label: a.name })),
  languages: [...new Set(published().map((b) => b.language))].map((l) => ({ value: l, label: l })),
});

/**
 * One page of the shop. Prices follow the chosen formats: filtering by ebook
 * and sorting by price compares ebook prices, and that is the price shown.
 */
export async function listBooks({ q = '', format = [], category = [], author = [], language = [], min = null, max = null, rating = null, available = false, sort = 'featured', page = 1 } = {}) {
  const found = published().map(hydrate).map((book) => {
    const offers = book.formats.filter((f) => (format.length ? format.includes(f.type) : f.type !== 'complete'));
    const usable = offers.filter((f) => f.is_available && (min === null || f.current_price_kobo >= min) && (max === null || f.current_price_kobo <= max));
    const priced = usable.length ? usable : offers;
    return { ...book, offers, usable, list_price_kobo: priced.length ? Math.min(...priced.map((f) => f.current_price_kobo)) : null };
  }).filter((b) => b.offers.length
    && (!q || matches(b, q))
    && (!category.length || category.includes(b.category.slug))
    && (!author.length || b.authors.some((a) => author.includes(a.slug)))
    && (!language.length || language.includes(b.language))
    && (rating === null || (b.rating ?? 0) >= rating)
    && (!(available || min !== null || max !== null) || b.usable.length));
  const rank = (b) => store.salesRank.indexOf(b.id);
  const by = {
    featured: (a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured)),
    bestselling: (a, b) => rank(a) - rank(b),
    newest: (a, b) => b.published_at.localeCompare(a.published_at),
    'price-low': (a, b) => a.list_price_kobo - b.list_price_kobo,
    'price-high': (a, b) => b.list_price_kobo - a.list_price_kobo,
    rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.review_count - a.review_count,
    title: (a, b) => a.title.localeCompare(b.title),
  }[sort];
  found.sort((a, b) => by(a, b) || rank(a) - rank(b));
  const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE)), current = Math.min(Math.max(1, page), pages);
  return { items: found.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), total: found.length, page: current, pages };
}

/** Admin's picks first, then same series, author, category, then bestsellers. */
function relatedTo(book, limit) {
  const pool = published().filter((b) => b.id !== book.id).sort((a, b) => store.salesRank.indexOf(a.id) - store.salesRank.indexOf(b.id));
  const ids = [
    ...(book.related || []),
    ...pool.filter((b) => book.series_id && b.series_id === book.series_id).map((b) => b.id),
    ...pool.filter((b) => b.authors.some((a) => book.authors.includes(a))).map((b) => b.id),
    ...pool.filter((b) => b.category_id === book.category_id).map((b) => b.id),
    ...pool.map((b) => b.id),
  ];
  return inOrder([...new Set(ids)].slice(0, limit));
}

export async function getBook(slug) {
  const row = published().find((b) => b.slug === slug);
  if (!row) return null;
  const list = store.reviews.filter((r) => r.book_id === row.id && r.status === 'approved');
  return {
    ...hydrate(row),
    author_books: published().filter((b) => b.id !== row.id && b.authors[0] === row.authors[0]).length,
    reviews: list,
    review_spread: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: list.filter((r) => r.rating === stars).length })),
    related: relatedTo(row, 6),
  };
}
