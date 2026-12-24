// Data access for books. Async throughout, so Phase 2 can swap the arrays for
// Knex queries without touching routes or templates.
import { authors, bookFormats, books, categories, collections, reviews, salesRank } from '../data/demo/catalogue.js';

export const FORMAT_LABELS = { physical: 'Print', ebook: 'Ebook', audiobook: 'Audiobook', complete: 'Complete Edition' };
const priceOf = (f) => f.sale_price_kobo ?? f.price_kobo;

function hydrate(book) {
  const list = bookFormats.filter((f) => f.book_id === book.id && f.is_active).map((f) => ({
    ...f, label: f.type === 'physical' ? f.binding : FORMAT_LABELS[f.type], current_price_kobo: priceOf(f),
    is_available: f.type !== 'physical' || f.stock > 0,
  }));
  const parts = list.filter((f) => f.type !== 'complete');
  const complete = list.find((f) => f.type === 'complete');
  if (complete) {
    complete.parts_total_kobo = parts.reduce((n, f) => n + f.current_price_kobo, 0);
    complete.saving_kobo = complete.parts_total_kobo - complete.current_price_kobo;
    complete.is_available = parts.every((f) => f.is_available);
  }
  const bookReviews = reviews.filter((r) => r.book_id === book.id && r.status === 'approved');
  const image = `/img/covers/${book.slug}`;
  return {
    ...book,
    url: `/books/${book.slug}`,
    authors: book.authors.map((id) => authors.find((a) => a.id === id)),
    category: categories.find((c) => c.id === book.category_id),
    formats: list,
    from_price_kobo: Math.min(...parts.filter((f) => f.is_available).map((f) => f.current_price_kobo)),
    rating: bookReviews.length ? bookReviews.reduce((n, r) => n + r.rating, 0) / bookReviews.length : null,
    images: { small: `${image}-200.webp`, medium: `${image}-400.webp`, large: `${image}-800.webp`, back: `${image}-back.webp`, spine: `${image}-spine.webp`, foil: `${image}-foil.webp`, poster: `/img/scenes/poster-${book.slug}` },
  };
}
const published = () => books.filter((b) => b.status === 'published');
const inOrder = (ids) => ids.map((id) => published().find((b) => b.id === id)).filter(Boolean).map(hydrate);

export const getBooksByIds = async (ids) => inOrder(ids);
export const getNewArrivals = async (limit) => published().sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, limit).map(hydrate);
export const getBestsellers = async (limit) => inOrder(salesRank).slice(0, limit);
export const getAuthor = async (id) => {
  const author = authors.find((a) => a.id === id);
  return author && { ...author, url: `/authors/${author.slug}`, books: published().filter((b) => b.authors.includes(id)).map(hydrate) };
};
export const getCollections = async (ids) => ids.map((id) => collections.find((c) => c.id === id)).filter(Boolean)
  .map((c) => ({ ...c, url: `/collections/${c.slug}`, books: inOrder(c.book_ids) }));
export const getReviews = async (ids) => ids.map((id) => reviews.find((r) => r.id === id)).filter((r) => r?.status === 'approved')
  .map((r) => ({ ...r, book: inOrder([r.book_id])[0] }));
export const getFormatSummary = async () => ['physical', 'ebook', 'audiobook'].map((type) => {
  const rows = bookFormats.filter((f) => f.type === type && f.is_active && (type !== 'physical' || f.stock > 0));
  return { type, count: rows.length, from_price_kobo: Math.min(...rows.map(priceOf)) };
});

/** Title, author and category match for the header search. */
export const searchBooks = async (query, limit = 5) => {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return [];
  return published().map(hydrate).filter((b) => {
    const hay = ` ${b.title} ${b.authors.map((a) => a.name).join(' ')} ${b.category.name} ${b.hook}`.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
    return words.every((w) => hay.includes(` ${w}`));
  }).slice(0, limit);
};
