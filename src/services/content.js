import { journalEntries, menus, pages, settings } from '../data/demo/content.js';
import { authors, books } from '../data/demo/catalogue.js';
import * as catalogue from './catalogue.js';

export const getSettings = async () => settings;
export const getMenus = async () => menus;
export const getLatestEntries = async (limit) => journalEntries.filter((e) => e.status === 'published')
  .sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, limit)
  .map((e) => ({ ...e, url: `/journal/${e.slug}`, author: authors.find((a) => a.id === e.author_id), book: books.find((b) => b.id === e.book_id) }));

// What each page-builder section needs from the catalogue.
const loaders = {
  book_hero_3d: async (p) => ({ books: await catalogue.getBooksByIds(p.book_ids.slice(0, 5)) }),
  new_arrivals: async (p) => ({ books: await catalogue.getNewArrivals(p.limit) }),
  browse_formats: async () => ({ formats: await catalogue.getFormatSummary() }),
  bestsellers: async (p) => ({ books: await catalogue.getBestsellers(p.limit) }),
  collections: async (p) => ({ collections: await catalogue.getCollections(p.collection_ids) }),
  complete_edition: async (p) => ({ book: (await catalogue.getBooksByIds([p.book_id]))[0] }),
  featured_author: async (p) => ({ author: await catalogue.getAuthor(p.author_id) }),
  journal_latest: async (p) => ({ entries: await getLatestEntries(p.limit) }),
  reviews: async (p) => ({ reviews: await catalogue.getReviews(p.review_ids) }),
  newsletter: async () => ({}),
};

/** A published page with visible sections in order and their data attached. */
export async function getPage(slug) {
  const page = pages.find((p) => p.slug === slug && p.status === 'published');
  if (!page) return null;
  const sections = await Promise.all(page.sections.filter((s) => !s.is_hidden && loaders[s.type])
    .map(async (s) => ({ ...s, data: await loaders[s.type](s.props) })));
  return { ...page, sections };
}
