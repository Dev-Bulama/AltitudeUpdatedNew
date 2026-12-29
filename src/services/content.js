import { store } from '../lib/store.js';
import * as catalogue from './catalogue.js';
import { auditTest, listResources } from './growth.js';

export const getSettings = async () => store.settings;
export const getMenus = async () => store.menus;

const withLinks = (e) => {
  const book = store.books.find((b) => b.id === e.book_id);
  return { ...e, url: `/blog/${e.slug}`, author: store.authors.find((a) => a.id === e.author_id), book: { ...book, url: `/books/${book.slug}` } };
};
// Something planned for later opens by itself when its time comes.
const isOut = (x) => x.status === 'published' && (!x.published_at || x.published_at <= new Date().toISOString());
/** Published entries, newest first. Bodies are left out of lists. */
export const listEntries = async ({ book_id = null, author_id = null, tag = null, limit = Infinity } = {}) => store.journalEntries
  .filter((e) => isOut(e) && (!book_id || e.book_id === book_id) && (!author_id || e.author_id === author_id) && (!tag || e.tags.includes(tag)))
  .sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, limit)
  .map(({ body, ...e }) => withLinks(e));
export const listTags = async () => [...new Set(store.journalEntries.filter(isOut).flatMap((e) => e.tags))].sort();
/**
 * One entry. For buyers-only entries the body is removed here, not hidden in
 * the template, unless the reader owns the book. Phase 2 passes the real answer.
 */
export const getEntry = async (slug, { owns = false } = {}) => {
  const entry = store.journalEntries.find((e) => e.slug === slug && isOut(e));
  if (!entry) return null;
  const locked = entry.access === 'buyers' && !owns;
  return { ...withLinks(entry), is_locked: locked, body: locked ? null : entry.body };
};

// What each page-builder section needs from the catalogue.
const loaders = {
  book_hero_3d: async (p) => ({ books: await catalogue.getBooksByIds((p.book_ids || []).slice(0, 5)) }),
  book_grid: async (p) => ({ books: await catalogue.getBooksByIds(p.book_ids || []) }),
  book_carousel: async (p) => ({ books: await catalogue.getBooksByIds(p.book_ids || []) }),
  new_arrivals: async (p) => ({ books: await catalogue.getNewArrivals(p.limit) }),
  browse_formats: async () => ({ formats: (await catalogue.getFormatSummary()).filter((f) => f.count) }),
  bestsellers: async (p) => ({ books: await catalogue.getBestsellers(p.limit) }),
  collections: async (p) => ({ collections: await catalogue.getCollections(p.collection_ids || []) }),
  bio_page: async (p) => ({ book: (await catalogue.getBooksByIds([p.book_id]))[0] }),
  complete_edition: async (p) => ({ book: (await catalogue.getBooksByIds([p.book_id]))[0] }),
  featured_author: async (p) => ({ author: await catalogue.getAuthor(p.author_id) }),
  journal_latest: async (p) => ({ entries: await listEntries({ limit: p.limit }) }),
  audit_invite: async () => ({ types: auditTest().types }),
  free_resources: async (p) => ({ resources: listResources().slice(0, p.limit || 12) }),
  reviews: async (p) => ({ reviews: await catalogue.getReviews(p.review_ids || []) }),
  ...Object.fromEntries(['newsletter', 'page_header', 'rich_text', 'image_text', 'timeline', 'faq', 'contact_form', 'call_to_action', 'gallery', 'quote', 'video', 'statistics', 'team', 'spacer', 'statement', 'features', 'link_list', 'partner_form'].map((type) => [type, async () => ({})])),
};

/** Visible sections in order, each with the data its template needs. */
export const attachData = async (sections) => Promise.all(sections.filter((s) => !s.is_hidden && loaders[s.type]).map(async (s) => ({ ...s, data: await loaders[s.type](s.props) })));
/** A published page with visible sections in order and their data attached. */
/** Published pages, for the sitemap. */
export const listPages = async () => store.pages.filter(isOut);
export async function getPage(slug) {
  const page = store.pages.find((p) => p.slug === slug && isOut(p));
  if (!page) return null;
  return { ...page, sections: await attachData(page.sections) };
}
