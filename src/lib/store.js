// What the public site reads: books, pages, menus, settings. A bookshop's
// catalogue is small, so it is kept in memory and refreshed from the database
// after a change or once a minute. Pages stay fast, and stay up if the
// database blinks. Money, stock and accounts are never decided from here.
import * as catalogue from '../data/demo/catalogue.js';
import * as commerce from '../data/demo/commerce.js';
import * as content from '../data/demo/content.js';
import { sitePages } from '../data/demo/pages.js';
import { db, json, sqlDate } from '../db/connection.js';
import { migrate } from '../db/migrations.js';
import { fromRow } from '../db/rows.js';
import { seedBase } from '../db/seed.js';
import { importBio, importBookWords, importBundleEnd, importBundleLast, importBundleLine, importBundleSystem, importBundleWho, importBundleWords, importChannel, importClosingPartners, importDelivery, importEbookIsbn, importEbookSpelling, importExploit, importFixes, importFullStop, importShipping, importHeadings, importIneffective, importKicker, importNations, importOpening, importOwnDelivery, importPartners, importResistant, importSite, importWebsite, importWhy, removeClosing, renameAirmail, shortenHook } from '../db/site-import.js';
import { resources } from '../data/site-content.js';

export const store = {};
const MAX_AGE = 60_000;
let loadedAt = 0, loading = null, prepared = false, retryAt = 0;

if (!db) {
  const { authors, bookFormats, books, categories, collections, reviews, salesRank, series } = catalogue, { bulkTiers, coupons, deliveryRates, deliverySettings, deliveryZones, paymentMethods } = commerce, { journalEntries, menus, settings } = content;
  Object.assign(store, { authors, bookFormats, books, categories, collections, reviews, salesRank, series, bulkTiers, coupons, deliveryRates, deliverySettings, deliveryZones, paymentMethods, journalEntries, menus, settings, pages: [...content.pages, ...sitePages], groups: {}, media: [], bookFiles: [], redirects: [], resources });
}

/** A change to a page that was planned for later goes live the first time
 *  anyone visits after its moment, so it needs no timer. */
async function publishDue() {
  for (const v of await db('page_versions').where({ kind: 'scheduled' })) {
    const { publish_at, ...content } = json(v.content); if (publish_at > new Date().toISOString()) continue;
    await db.transaction(async (trx) => {
      if (!(await trx('page_versions').where({ id: v.id, kind: 'scheduled' }).update({ kind: 'published', content: JSON.stringify(content) }))) return;
      await trx('pages').where({ id: v.page_id }).update({ title: content.title, seo: JSON.stringify(content.seo), sections: JSON.stringify(content.sections), status: 'published', published_at: sqlDate(publish_at) });
    });
  }
}
async function load() {
  if (!prepared) { await migrate(db); await seedBase(db); await importSite(db); await importPartners(db); await importChannel(db); await importWebsite(db); await importOpening(db); await importWhy(db); await importClosingPartners(db); await removeClosing(db); await importDelivery(db); await importShipping(db); await importOwnDelivery(db); await renameAirmail(db); await shortenHook(db); await importKicker(db); await importHeadings(db); await importResistant(db); await importEbookIsbn(db); await importIneffective(db); await importEbookSpelling(db); await importFullStop(db); await importExploit(db); await importBookWords(db); await importNations(db); await importBundleLine(db); await importBundleWords(db); await importBundleEnd(db); await importBundleSystem(db); await importBundleWho(db); await importBundleLast(db); await importFixes(db); await importBio(db); prepared = true; }
  await publishDue();
  const all = async (table, order = 'id') => (await db(table).orderBy(order)).map((r) => fromRow(table, r));
  // In turn, not at once: a refresh must not take every connection in the pool.
  const authors = await all('authors'), categories = await all('categories'), series = await all('series'), shelves = await all('collections'), rows = await all('books'), bookFormats = await all('book_formats');
  const links = await db('book_authors').orderBy('position'), related = await db('related_books').orderBy('position'), shelved = await db('collection_books').orderBy('position');
  const reviews = await all('reviews'), journalEntries = await all('journal_entries'), pages = await all('pages'), deliveryZones = await all('delivery_zones'), deliveryRates = await all('delivery_rates', 'zone_id'), coupons = await all('coupons');
  const media = (await db('media').orderBy('id', 'desc')).map((m) => ({ ...m, size_bytes: Number(m.size_bytes) })), bookFiles = (await db('book_files').orderBy(['kind', 'position', 'id'])).map((f) => ({ ...f, size_bytes: Number(f.size_bytes) })), redirects = await db('redirects');
  const freebies = (await all('resources', 'position')).map((r) => ({ ...r, size_bytes: Number(r.size_bytes) }));
  const scripts = (await db('scripts').where({ is_active: true }).orderBy('id'));
  const groups = Object.fromEntries((await db('settings')).map((s) => [s.name, json(s.value)]));
  // Bestsellers are what sold most in 90 days. Before any sales, staff's order.
  const sold = new Map((await db('order_items as i').join('orders as o', 'o.id', 'i.order_id').whereNotNull('o.paid_at').whereNot('o.kind', 'code').whereNot('o.status', 'cancelled').whereRaw('o.paid_at > UTC_TIMESTAMP() - INTERVAL 90 DAY').groupBy('i.book_id').select('i.book_id').sum('i.qty as n')).map((r) => [r.book_id, Number(r.n)]));
  const of = (list, key, id, take) => list.filter((x) => x[key] === id).map((x) => x[take]);
  Object.assign(store, {
    authors, categories, series, bookFormats, reviews, deliveryZones, deliveryRates, coupons, groups, media, bookFiles, redirects, scripts, resources: freebies,
    books: rows.map((b) => ({ ...b, authors: of(links, 'book_id', b.id, 'author_id'), related: of(related, 'book_id', b.id, 'related_id') })),
    collections: shelves.map((c) => ({ ...c, book_ids: of(shelved, 'collection_id', c.id, 'book_id'), notes: Object.fromEntries(shelved.filter((x) => x.collection_id === c.id && x.note).map((x) => [x.book_id, x.note])) })),
    salesRank: [...rows].sort((a, b) => (sold.get(b.id) || 0) - (sold.get(a.id) || 0) || (a.sales_rank ?? 1e9) - (b.sales_rank ?? 1e9) || a.id - b.id).map((b) => b.id),
    // An entry about a book that is hidden is hidden with it.
    journalEntries: journalEntries.map((e) => (rows.find((b) => b.id === e.book_id)?.status === 'published' ? e : { ...e, status: e.status === 'published' ? 'hidden' : e.status })), pages,
    settings: groups.store, menus: groups.menus, deliverySettings: groups.delivery, bulkTiers: groups.bulk_tiers, paymentMethods: groups.payment_methods,
  });
  loadedAt = Date.now();
}
/** Loads again now. Call after any change to what the site shows. */
export async function refresh() {
  if (loading) await loading.catch(() => {}); // that one may have started before the change
  loading ??= load().finally(() => { loading = null; }); return loading;
}
/** Settles when there is something to show. Rejects only if nothing ever loaded. */
export async function ready() {
  if (!db || Date.now() - loadedAt < MAX_AGE) return;
  if (loadedAt) { if (Date.now() > retryAt) { retryAt = Date.now() + 10_000; refresh().catch((e) => console.error('Showing saved content, the database did not answer:', e.code || e.message)); } return; }
  await (loading ?? refresh());
}
