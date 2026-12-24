// First content for an empty database, and the optional demo shelf.
import * as catalogue from '../data/demo/catalogue.js';
import * as commerce from '../data/demo/commerce.js';
import * as content from '../data/demo/content.js';
import { sitePages } from '../data/demo/pages.js';
import { toRow } from './rows.js';

const REAL = 13; // No Excuses. No Miracles.
const missing = async (trx, table, rows) => { const have = new Set(await trx(table).pluck('id')); return rows.filter((r) => !have.has(r.id)); };
const add = async (trx, table, rows, skip) => { const fresh = await missing(trx, table, rows); if (fresh.length) await trx(table).insert(fresh.map((r) => toRow(table, r, skip))); return fresh; };

async function addBooks(trx, books) {
  const rank = (b) => catalogue.salesRank.indexOf(b.id) + 1, fresh = await add(trx, 'books', books.map((b) => ({ ...b, sales_rank: rank(b) })), ['authors', 'related']);
  if (!fresh.length) return;
  await trx('book_authors').insert(fresh.flatMap((b) => b.authors.map((author_id, position) => ({ book_id: b.id, author_id, position }))));
  await add(trx, 'book_formats', catalogue.bookFormats.filter((f) => fresh.some((b) => b.id === f.book_id)));
}
/** Related titles can only be linked once both books exist. */
async function relate(trx) {
  const have = new Set(await trx('books').pluck('id'));
  const rows = catalogue.books.filter((b) => have.has(b.id)).flatMap((b) => (b.related || []).filter((r) => have.has(r)).map((related_id, position) => ({ book_id: b.id, related_id, position })));
  if (rows.length) await trx('related_books').insert(rows).onConflict(['book_id', 'related_id']).ignore();
}

/** Runs once, on an empty database: the real book, the site's pages and settings. */
export const seedBase = (db) => db.transaction(async (trx) => {
  if (await trx('settings').where({ name: 'seeded' }).first()) return false;
  const book = catalogue.books.find((b) => b.id === REAL);
  await add(trx, 'categories', catalogue.categories.filter((c) => c.id === book.category_id));
  await add(trx, 'authors', catalogue.authors.filter((a) => book.authors.includes(a.id)));
  await addBooks(trx, [book]);
  await add(trx, 'pages', [...content.pages, ...sitePages]);
  await add(trx, 'delivery_zones', commerce.deliveryZones); await add(trx, 'delivery_rates', commerce.deliveryRates);
  const values = { store: { ...content.settings, announcement: { is_active: true, text: 'Preview store. Prices are examples.' } }, menus: content.menus, delivery: commerce.deliverySettings, bulk_tiers: commerce.bulkTiers, payment_methods: commerce.paymentMethods, seeded: true };
  await trx('settings').insert(Object.entries(values).map(([name, value]) => ({ name, value: JSON.stringify(value) })));
  return true;
});

export const seedDemo = (db) => db.transaction(async (trx) => {
  const demo = (rows) => rows.map((r) => ({ ...r, is_demo: true })), real = new Set(await trx('categories').where({ is_demo: false }).pluck('id'));
  await add(trx, 'categories', demo(catalogue.categories.filter((c) => !real.has(c.id)))); await add(trx, 'series', demo(catalogue.series)); await add(trx, 'authors', catalogue.authors);
  await addBooks(trx, catalogue.books.filter((b) => b.is_demo)); await relate(trx);
  const shelves = await add(trx, 'collections', demo(catalogue.collections), ['book_ids', 'notes']);
  if (shelves.length) await trx('collection_books').insert(shelves.flatMap((c) => c.book_ids.map((book_id, position) => ({ collection_id: c.id, book_id, position, note: c.notes?.[book_id] || null }))));
  await add(trx, 'reviews', catalogue.reviews); await add(trx, 'journal_entries', demo(content.journalEntries));
  const codes = new Set(await trx('coupons').pluck('code')), coupons = commerce.coupons.filter((c) => !codes.has(c.code));
  if (coupons.length) await trx('coupons').insert(demo(coupons));
});
/** Takes the demo shelf away again. Rows the shop really uses are kept. */
export const removeDemo = (db) => db.transaction(async (trx) => {
  for (const t of ['journal_entries', 'reviews', 'coupons', 'collections', 'books', 'authors', 'series']) await trx(t).where({ is_demo: true }).del();
  await trx('categories').where({ is_demo: true }).whereNotIn('id', trx('books').whereNotNull('category_id').select('category_id')).del();
});
