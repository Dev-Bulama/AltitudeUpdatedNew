// Brings the owner's content from altitudewithin.com into a database that was
// made before it was here. Runs once. Anything staff have already changed is
// left alone: a page they edited gets the new version as a draft instead.
import { menus as newMenus, settings } from '../data/demo/content.js';
import { categories } from '../data/demo/catalogue.js';
import { sitePages } from '../data/demo/pages.js';
import { dukeOfotare, JACKET, noExcuses, noExcusesFormats } from '../data/no-excuses.js';
import * as site from '../data/site-content.js';
import { json, sqlDate } from './connection.js';
import { fromRow, toRow } from './rows.js';

const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const alike = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const flat = (m) => [...m.header, ...m.footer.flatMap((c) => [{ label: c.heading, url: '' }, ...c.links])].map((l) => `${l.label}>${l.url}`).join('|');
const OLD_MENUS = 'Shop>/shop|Collections>/collections|Authors>/authors|Journal>/journal|Bulk orders>/bulk-orders|Read>|All books>/shop|Ebooks>/shop?format=ebook|Audiobooks>/shop?format=audiobook|Complete Editions>/shop?format=complete|Journal>/journal|Your order>|Track an order>/track|My Library>/account/library|Redeem a gift>/redeem|Bulk and institutional>/bulk-orders|Delivery>/policies/delivery|Refunds>/policies/refunds|Altitude Within>|About>/about|Our authors>/authors|Contact and FAQ>/contact|Privacy>/policies/privacy|Terms>/policies/terms';
const OLD_PRICES = { physical: 1500000, ebook: 650000, audiobook: 950000, complete: 2500000 };

export const importSite = (db) => db.transaction(async (trx) => {
  // Two copies of the app may start together: the row that says "done" is
  // written first, and the second copy waits for it.
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const group = async (name) => json((await trx('settings').where({ name }).first('value'))?.value, null), put = (name, value) => trx('settings').insert({ name, value: JSON.stringify(value) }).onConflict('name').merge(['value']);
  /** Adds a row unless its address is taken. Keeps our id when it is free. */
  const place = async (table, row, skip) => {
    const have = await trx(table).where({ slug: row.slug }).first('id'); if (have) return { id: have.id, fresh: false };
    const { id, ...rest } = row, free = !(await trx(table).where({ id }).first('id')); return { id: (await trx(table).insert(toRow(table, free ? row : rest, skip)))[0] || id, fresh: true };
  };

  // One US dollar on the old site, in naira at the rate saved for PayPal.
  const rate = Number((await group('payment_methods'))?.find?.((m) => m.id === 'paypal')?.rate_kobo) || 0, dollar = rate ? Math.max(100, Math.round(rate / 100) * 100) : site.bookFormats[0].price_kobo;
  const ids = new Map([[noExcuses.id, (await trx('books').where({ slug: noExcuses.slug }).first('id'))?.id ?? noExcuses.id]]), subjects = new Map(), author = (await place('authors', dukeOfotare)).id;
  for (const c of categories.filter((x) => [5, 6].includes(x.id))) subjects.set(c.id, (await place('categories', c)).id);
  for (const [i, b] of site.books.entries()) {
    const { id, fresh } = await place('books', { ...b, category_id: subjects.get(b.category_id), sales_rank: 100 + i }, ['authors', 'related']); ids.set(b.id, id); if (!fresh) continue;
    await trx('book_authors').insert({ book_id: id, author_id: author, position: 0 });
    for (const { id: _, ...f } of site.bookFormats.filter((x) => x.book_id === b.id)) await trx('book_formats').insert(toRow('book_formats', { ...f, book_id: id, sku: f.sku.replace(/\d+/, String(id).padStart(3, '0')), price_kobo: dollar }));
  }
  const real = (id) => ids.get(id) ?? id;
  for (const b of [noExcuses, ...site.books]) if (!(await trx('related_books').where({ book_id: real(b.id) }).first())) { const have = await trx('books').whereIn('id', [real(b.id), ...b.related.map(real)]).pluck('id'), rows = b.related.map(real).filter((x) => have.includes(x) && have.includes(real(b.id))); if (rows.length) await trx('related_books').insert(rows.map((related_id, position) => ({ book_id: real(b.id), related_id, position }))); }

  // The main title: only what still reads as we first wrote it.
  const row = await trx('books').where({ id: real(noExcuses.id) }).first();
  if (row) {
    const now = fromRow('books', row), next = { ...now }; if (now.description === JACKET) next.description = noExcuses.description; if (!now.who_for?.length) next.who_for = noExcuses.who_for; if (!now.faq?.length) next.faq = noExcuses.faq;
    const { id, updated_at, ...rest } = next; await trx('books').where({ id }).update(toRow('books', rest));
    for (const f of await trx('book_formats').where({ book_id: id })) {
      if (Number(f.price_kobo) !== OLD_PRICES[f.type] || f.sale_price_kobo !== null) continue; const { id: fid, updated_at: _, ...was } = fromRow('book_formats', f), fresh = noExcusesFormats.find((x) => x.type === f.type);
      const files = await trx('book_files').where({ book_id: id, kind: 'audio' }).first('id'), change = fresh.is_active ? { price_kobo: dollar } : files ? {} : { is_active: false };
      await trx('book_formats').where({ id: fid }).update(toRow('book_formats', { ...was, ...change, ...(f.type === 'physical' && was.binding === 'Hardcover' ? { binding: fresh.binding } : {}) }));
    }
  }
  const writer = await trx('authors').where({ id: author }).first(), w = fromRow('authors', writer); if (alike(w.biography, dukeOfotare.biography.slice(0, 2))) { const { id, updated_at, ...rest } = w; await trx('authors').where({ id }).update(toRow('authors', { ...rest, biography: dukeOfotare.biography })); }

  // Pages and the audit point at books by number, so follow any that moved.
  const follow = (v, key) => (Array.isArray(v) ? v.map((x) => (key === 'book_ids' ? real(x) : follow(x))) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'book_id' ? real(x) : k === 'author_id' ? author : follow(x, k)])) : v);
  for (const p of [site.pages[0], ...sitePages]) {
    const old = await trx('pages').where({ slug: p.slug }).first(), content = { title: p.title, seo: p.seo, sections: follow(p.sections) };
    if (!old) { const { id, ...rest } = { ...p, ...content }; await trx('pages').insert({ ...toRow('pages', rest), published_at: sqlDate() }); continue; }
    const was = fromRow('pages', old), before = { title: was.title, seo: was.seo, sections: was.sections }; if (alike(before, content) || p.is_draft_policy) continue;
    const versions = await trx('page_versions').where({ page_id: old.id }), keep = (kind, c) => trx('page_versions').insert({ page_id: old.id, kind, content: JSON.stringify(c), created_at: sqlDate() });
    if (versions.length || was.status !== 'published') { if (!versions.some((v) => v.kind !== 'published')) await keep('draft', content); continue; }
    await keep('published', before); await keep('published', content);
    const { id, updated_at, is_draft_policy, ...rest } = was; await trx('pages').where({ id }).update(toRow('pages', { ...rest, ...content }));
  }
  await put('audit_test', follow(site.auditTest));
  for (const r of site.resources) await place('resources', r);

  const menus = await group('menus');
  if (menus && flat(menus) === OLD_MENUS) await put('menus', newMenus);
  else if (menus && !alike(menus, newMenus)) { for (const l of newMenus.header) if (menus.header.length < 12 && ['/audit', '/free-resources'].includes(l.url) && !menus.header.some((x) => x.url === l.url)) menus.header.push(l); await put('menus', { button: newMenus.button, ...menus }); }
  const shop = await group('store');
  if (shop) await put('store', { ...shop, tagline: shop.tagline === 'Books in print, ebook and audio' ? settings.tagline : shop.tagline, support_email: shop.support_email || settings.support_email, announcement: /^Preview store\. Prices are examples/.test(shop.announcement?.text || '') ? { ...shop.announcement, text: settings.tagline } : shop.announcement });
  await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Imported content', item: 'Books, pages, audit and free resources from altitudewithin.com', created_at: sqlDate() });
  return true;
});

const SHORT = 'Altitude Within works with organizations, institutions, leadership programs, youth initiatives, conferences, and communities that understand a simple truth: weak thinking eventually becomes weak culture, weak leadership, and subsequently, weak communities and institutions.';
/** One later improvement to a page we made, applied once, to the live
 *  page and to any draft. `better` returns new sections, or null to leave them. */
const improveHome = (db, name, item, better, slug = 'home') => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', [name, JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const home = await trx('pages').where({ slug }).first(); if (!home) return true;
  const { title, seo, sections } = fromRow('pages', home), next = better(sections);
  if (next) {
    await trx('page_versions').insert({ page_id: home.id, kind: 'published', content: JSON.stringify({ title, seo, sections: next }), created_at: sqlDate() });
    await trx('pages').where({ id: home.id }).update({ sections: JSON.stringify(next) }); await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a page', item, created_at: sqlDate() });
  }
  for (const v of await trx('page_versions').where({ page_id: home.id }).whereNot({ kind: 'published' })) { const c = json(v.content), n = better(c?.sections); if (n) await trx('page_versions').where({ id: v.id }).update({ content: JSON.stringify({ ...c, sections: n }) }); }
  return true;
});
/** The partnerships part in full, and higher up. Only where it still has our
 *  first, shortened words. */
export const importPartners = (db) => improveHome(db, 'site_import_partners', 'Home: the partnerships part in full', (sections) => {
  const at = sections?.findIndex?.((s) => s.id === 'partners' && s.type === 'statement' && s.props?.body === SHORT) ?? -1; if (at < 0) return null;
  const { body, tone } = site.pages[0].sections.find((s) => s.id === 'partners').props, next = [...sections], [s] = next.splice(at, 1), free = next.findIndex((x) => x.id === 'free');
  next.splice(free >= 0 && free < at ? free : at, 0, { ...s, props: { ...s.props, body, tone } }); return next;
});
/** The channel in place of one video, where the button is still ours. */
export const importChannel = (db) => improveHome(db, 'site_import_channel', 'Home: the link to the YouTube channel', (sections) => {
  const old = (s) => s.props?.cta2?.url === 'https://www.youtube.com/watch?v=MLpWrANjFbI', { cta2 } = site.pages[0].sections.find((s) => s.id === 'truth').props;
  return sections?.some?.(old) ? sections.map((s) => (old(s) ? { ...s, props: { ...s.props, cta2: { label: s.props.cta2.label === 'Play our reels' ? cta2.label : s.props.cta2.label, url: cta2.url } } } : s)) : null;
});
/** Once: the author's own site, where staff have not given one. */
export const importWebsite = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_website', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const row = await trx('authors').where({ slug: dukeOfotare.slug }).first(), a = row && fromRow('authors', row); if (!a || a.website) return true;
  const { id, updated_at, ...rest } = a; await trx('authors').where({ id }).update(toRow('authors', { ...rest, website: dukeOfotare.website }));
  await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed an author', item: `${a.name}: link to ${dukeOfotare.website}`, created_at: sqlDate() }); return true;
});
/** Once, asked for by the owner: the new Facebook address, the words on the
 *  first page of the 3D book, and the paperback's ISBN. Each only where staff
 *  have not put something of their own. */
export const importOpening = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_opening', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const note = (action, item) => trx('audit_logs').insert({ actor: 'system', role: '', action, item, created_at: sqlDate() }), old = 'https://www.facebook.com/thealtitudecode', now = 'https://www.facebook.com/altitudewithin/';
  const moved = (v) => { const text = typeof v === 'string' ? v : JSON.stringify(v ?? null); return text.includes(`"${old}"`) ? text.replaceAll(`"${old}"`, `"${now}"`) : null; };
  const company = await trx('settings').where({ name: 'company' }).first(), better = company && moved(company.value); if (better) await trx('settings').where({ name: 'company' }).update({ value: better });
  for (const [table, column] of [['pages', 'sections'], ['page_versions', 'content']]) for (const row of await trx(table).select('id', column)) { const next = moved(row[column]); if (next) await trx(table).where({ id: row.id }).update({ [column]: next }); }
  await note('Changed settings', `Facebook: ${now}`);
  const row = await trx('books').where({ slug: noExcuses.slug }).first(), book = row && fromRow('books', row); if (!book) return true;
  if (!book.inside || book.inside.heading === 'About the author') { const { id, updated_at, ...rest } = book; await trx('books').where({ id }).update(toRow('books', { ...rest, inside: noExcuses.inside })); await note('Changed a book', `${book.title}: first page of the 3D book`); }
  const { isbn } = noExcusesFormats.find((f) => f.type === 'physical'), taken = await trx('book_formats').whereRaw("REPLACE(isbn, '-', '') = ?", [isbn.replaceAll('-', '')]).first();
  if (!taken && await trx('book_formats').where({ book_id: book.id, type: 'physical' }).whereNull('isbn').update({ isbn })) await note('Changed an ISBN', `${book.title}: ${isbn}`);
  return true;
});
/** Why organizations use the book, before how they use it. */
export const importWhy = (db) => improveHome(db, 'site_import_why', 'Partnership: why organizations use this book', (sections) => {
  const at = sections?.findIndex?.((s) => s.props?.heading === 'How organizations use this work') ?? -1; if (at < 0 || JSON.stringify(sections).includes('Why organizations use this book')) return null;
  const why = site.pages.find((p) => p.slug === 'partnership').sections.find((s) => s.id === 'why'); return [...sections.slice(0, at), why, ...sections.slice(at)];
}, 'partnership');
const CLOSING = 'No miracle has come to build the life you keep postponing.';
/** The owner wants these words on the partnership page only: takes them off the
 *  home page and the book's page, where an earlier version had put them. */
export const removeClosing = async (db) => {
  if (!await improveHome(db, 'site_remove_closing', 'Home: the closing words, now on the partnership page only', (sections) => (sections?.some?.((s) => s.props?.heading === CLOSING) ? sections.filter((s) => s.props?.heading !== CLOSING) : null))) return false;
  const row = await db('books').where({ slug: noExcuses.slug }).first(), book = row && fromRow('books', row); if (!book?.closing) return true;
  const { id, updated_at, closing, ...rest } = book; await db('books').where({ id }).update(toRow('books', rest));
  await db('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a book', item: `${book.title}: closing words taken off its page`, created_at: sqlDate() }); return true;
};
/** The closing words of the old book page, just before the partnership form. */
export const importClosingPartners = (db) => improveHome(db, 'site_import_closing_partners', 'Partnership: the closing words before the form', (sections) => {
  if (!sections?.length || JSON.stringify(sections).includes(CLOSING)) return null; const form = sections.findIndex((s) => s.type === 'partner_form'), at = form < 0 ? sections.length : form;
  return [...sections.slice(0, at), site.pages.find((p) => p.slug === 'partnership').sections.find((s) => s.id === 'closing'), ...sections.slice(at)];
}, 'partnership');
/** The delivery page for readers everywhere. Only where it still says what our
 *  first draft said. */
const words = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const FIRST_DELIVERY = 'Where we deliver Every state in Nigeria and the Federal Capital Territory, and a list of countries abroad. What it costs The price depends on where you are, how heavy the parcel is and how fast you want it. Checkout shows each choice with its price and expected dates before you pay. Free delivery Standard delivery in Nigeria is free on larger orders. Your cart tells you how close you are. Following your parcel Use your order number and email on the tracking page . Outside Nigeria Your country may charge import tax. That is paid by the person receiving the parcel.';
const SECOND_DELIVERY = 'Where we deliver We post printed books across Africa and to many countries beyond it. Every country we deliver to is listed at the end of this page. If yours is not there, write to us before you order. Ebooks need no delivery. They are ready as soon as you pay, wherever you are. What it costs The price depends on where you are, how heavy the parcel is and how fast you want it. For international orders you can choose tracked airmail or a faster international courier. Checkout shows each choice with its price and expected dates before you pay. Import tax and customs When a parcel crosses a border, the country it arrives in may charge import tax or customs fees. These are not part of our price. They are paid by the person receiving the parcel. Customs checks can also add to the delivery time. Free delivery Larger orders sent within Nigeria get free standard delivery. Your cart tells you how close you are. For every other country, the price is the one shown at checkout. Following your parcel Use your order number and email on the tracking page . Many copies at once For a school, team, program or event in any country, tell us what you need and we will send you a price.';
const deliveryPage = (db, name, item, was) => improveHome(db, name, item, (sections) => {
  const now = sitePages.find((p) => p.slug === 'policies/delivery').sections, old = (s) => s.type === 'rich_text' && words(s.props?.html) === was; if (!sections?.some?.(old)) return null;
  return sections.map((s) => (old(s) ? { ...s, props: { ...s.props, html: now[1].props.html } } : s.type === 'page_header' && s.props?.body === 'Where we deliver, what it costs and how to follow a parcel.' ? { ...s, props: { ...s.props, body: now[0].props.body } } : s));
}, 'policies/delivery');
export const importDelivery = (db) => deliveryPage(db, 'site_import_delivery', 'Delivery: countries across the world', FIRST_DELIVERY);
/** Asked for by the owner: no free delivery, "ship", and the whole world. */
export const importShipping = (db) => deliveryPage(db, 'site_import_shipping', 'Delivery: shipping across the world, never free', SECOND_DELIVERY);
const THIRD_DELIVERY = 'Where we ship We ship printed books across the world. Every country we ship to is listed at the end of this page. If yours is not there, write to us before you order. Ebooks need no shipping. They are ready as soon as you pay, wherever you are. What it costs The price depends on where you are, how heavy the parcel is and how fast you want it. Checkout shows each choice with its price and expected dates before you pay. Shipping charges Shipping is charged on every order of printed books, whatever its size and wherever it is going. It is added to the price of the books at checkout, so you see the full amount before you pay. Import tax and customs When a parcel crosses a border, the country it arrives in may charge import tax or customs fees. These are not part of our price. They are paid by the person receiving the parcel. Customs checks can also add to the delivery time. Following your parcel Use your order number and email on the tracking page . Many copies at once For a school, team, program or event in any country, tell us what you need and we will send you a price.';
/** The owner's own delivery policy, from their Word file. It is no longer a
 *  draft, so the notice above it goes too. */
export const importOwnDelivery = async (db) => {
  if (!await deliveryPage(db, 'site_import_own_delivery', 'Delivery: the owner’s own words', THIRD_DELIVERY)) return false;
  const row = await db('pages').where({ slug: 'policies/delivery' }).first(), page = row && fromRow('pages', row), own = sitePages.find((p) => p.slug === 'policies/delivery').sections[1].props.html;
  if (!page?.is_draft_policy || !page.sections?.some?.((s) => words(s.props?.html) === words(own))) return true;
  const { id, updated_at, is_draft_policy, ...rest } = page; await db('pages').where({ id }).update(toRow('pages', rest)); return true;
};
/** Once, asked for by the owner: a new name for the cheaper way to ship abroad.
 *  Orders already placed keep the name they were sold under. */
export const renameAirmail = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_rename_airmail', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  if (await trx('delivery_rates').where({ id: 'world-tracked', name: 'Tracked airmail' }).update({ name: 'Standard international shipping' })) await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed delivery', item: 'Tracked airmail is now Standard international shipping', created_at: sqlDate() });
  return true;
});
/** Once, asked for by the owner: "doesn’t" in the line under the title in the hero. */
export const shortenHook = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_shorten_hook', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const row = await trx('books').where({ slug: noExcuses.slug }).first(), book = row && fromRow('books', row); if (!book?.hook?.includes('Work that does not comfort')) return true;
  const { id, updated_at, ...rest } = book; await trx('books').where({ id }).update(toRow('books', { ...rest, hook: book.hook.replace('Work that does not comfort', 'Work that doesn’t comfort') }));
  await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a book', item: `${book.title}: “doesn’t” in its one-line description`, created_at: sqlDate() }); return true;
});
/** Asked for by the owner: how the small line on the home page is written. */
export const importKicker = (db) => improveHome(db, 'site_import_kicker', 'Home: PAIN | PURPOSE | PASSPORT', (sections) => {
  const old = (s) => s.props?.kicker === 'Pain, purpose, passport'; return sections?.some?.(old) ? sections.map((s) => (old(s) ? { ...s, props: { ...s.props, kicker: 'PAIN | PURPOSE | PASSPORT' } } : s)) : null;
});
/** Asked for by the owner: two headings on the home page in their words. */
const HEADINGS = { 'Books, journals and field guides': 'Books, journals, and more', 'Books, journals, and field guides': 'Books, journals, and more', 'You do not need another motivational speech. You need a diagnosis.': 'You don’t need another motivational speech. You need a diagnosis.' };
export const importHeadings = (db) => improveHome(db, 'site_import_headings', 'Home: two headings in the owner’s words', (sections) => {
  const better = (s) => (Object.hasOwn(HEADINGS, s.props?.heading ?? '') ? HEADINGS[s.props.heading] : ''); return sections?.some?.(better) ? sections.map((s) => (better(s) ? { ...s, props: { ...s.props, heading: better(s) } } : s)) : null;
});
/** Asked for by the owner: "resistant" for "dangerous" in what the brand is for. */
export const importResistant = (db) => improveHome(db, 'site_import_resistant', 'Home: “resistant” in place of “dangerous”', (sections) => {
  const old = (s) => typeof s.props?.body === 'string' && s.props.body.startsWith('It exists to challenge illusion') && s.props.body.includes('more dangerous to'); return sections?.some?.(old) ? sections.map((s) => (old(s) ? { ...s, props: { ...s.props, body: s.props.body.replace('more dangerous to', 'more resistant to') } } : s)) : null;
});
/** Once, from the owner: the ebook's own ISBN, where staff have not given one. */
export const importEbookIsbn = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_ebook_isbn', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const { isbn } = noExcusesFormats.find((f) => f.type === 'ebook'), book = await trx('books').where({ slug: noExcuses.slug }).first('id', 'title'), taken = await trx('book_formats').whereRaw("REPLACE(isbn, '-', '') = ?", [isbn.replaceAll('-', '')]).first();
  if (book && !taken && await trx('book_formats').where({ book_id: book.id, type: 'ebook' }).whereNull('isbn').update({ isbn })) await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed an ISBN', item: `${book.title}, ebook: ${isbn}`, created_at: sqlDate() });
  return true;
});
/** Once, asked for by the owner: "ineffective" for "unserious" in About the book. */
export const importIneffective = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_ineffective', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const row = await trx('books').where({ slug: noExcuses.slug }).first(), book = row && fromRow('books', row); if (!book?.description?.includes('keep leaders unserious')) return true;
  const { id, updated_at, ...rest } = book; await trx('books').where({ id }).update(toRow('books', { ...rest, description: book.description.replace('keep leaders unserious', 'keep leaders ineffective') }));
  await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a book', item: `${book.title}: “ineffective” in About the book`, created_at: sqlDate() }); return true;
});
/** Asked for by the owner: "eBook", in the two pages that spelled it another way. */
const spellEbook = (sections) => { const text = JSON.stringify(sections ?? null), next = text.replace(/(?<=[ >“])ebook(s?)\b/g, 'eBook$1'); return next === text ? null : JSON.parse(next); };
export const importEbookSpelling = async (db) => { for (const slug of ['contact', 'policies/refunds']) await improveHome(db, `site_import_ebook_${slug}`, `${slug}: eBook`, spellEbook, slug); };
/** Once, asked for by the owner: the title always ends in a full stop. */
export const importFullStop = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_full_stop', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const row = await trx('books').where({ slug: noExcuses.slug }).first(), book = row && fromRow('books', row), description = book?.description?.replace(/No Excuses\. No Miracles(?=\s)/g, 'No Excuses. No Miracles.'); if (!book || description === book.description) return true;
  const { id, updated_at, ...rest } = book; await trx('books').where({ id }).update(toRow('books', { ...rest, description }));
  await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a book', item: `${book.title}: the full stop in About the book`, created_at: sqlDate() }); return true;
});
/** Phrases of About the book, [from, to], changed once where they still read as we wrote them. */
const rewordBook = (db, name, item, pairs, slug = noExcuses.slug) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', [name, JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const row = await trx('books').where({ slug }).first(), book = row && fromRow('books', row), was = book?.description || '', description = pairs.reduce((text, [from, to]) => text.replace(from, to), was); if (description === was) return true;
  const { id, updated_at, ...rest } = book; await trx('books').where({ id }).update(toRow('books', { ...rest, description }));
  await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a book', item: `${book.title}: ${item}`, created_at: sqlDate() }); return true;
});
/** Asked for by the owner. */
export const importExploit = (db) => rewordBook(db, 'site_import_exploit', '“exploit” in What this book confronts', [['stagnant, and easier to control.', 'stagnant, and easier to exploit.']]);
export const BOOK_WORDS = [
  ['passive, dependent, and easy to control.', 'passive, dependent, and susceptible to manipulation.'],
  ['It attacks the theater', 'It confronts the theater'],
  ['do not stay private, but eventually harden into weak institutions', 'don’t stay private, but eventually lead to weak institutions'],
  ['serious enough to outgrow them, or strong', 'determined enough to outgrow them, or strong'],
  ['Africa does not need more performance', 'Africa doesn’t need more performance'],
  ['It does not need louder excuses', 'It doesn’t need louder excuses'],
];
export const importBookWords = (db) => rewordBook(db, 'site_import_book_words', 'six phrases in About the book', BOOK_WORDS);
export const NATIONS = [['eventually lead to weak institutions, weak communities, and weak nations.', 'eventually leads to weak institutions, broken communities, and vulnerable nations.']];
export const importNations = (db) => rewordBook(db, 'site_import_nations', 'Private Weakness and Public Collapse', NATIONS);
/** Once, asked for by the owner: the line under the bundle's title. */
export const importBundleLine = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_bundle_line', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  if (await trx('books').where({ slug: 'no-excuses-no-miracles-bundle', subtitle: 'The book, the journal and both guides' }).update({ subtitle: 'The book, journal, guide and answer key' })) await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a book', item: 'No Excuses. No Miracles. (Bundle): the line under its title', created_at: sqlDate() });
  return true;
});
/** Once, asked for by the owner: two sentences on the bundle's page, each only where it is still ours. */
export const importBundleWords = (db) => db.transaction(async (trx) => {
  const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_bundle_words', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
  const row = await trx('books').where({ slug: 'no-excuses-no-miracles-bundle' }).first(), book = row && fromRow('books', row); if (!book) return true;
  const hook = book.hook === 'The book, the 90-Day Journal, the Discussion Guide and the Facilitator Answer Key, together.' ? 'This bundle consists of the book, the 90-Day Journal, the Discussion Guide and the Facilitator Answer Key.' : book.hook, description = (book.description || '').replace('needed to achieve lasting success through', 'needed to take charge of your mind and achieve lasting success through');
  if (hook === book.hook && description === (book.description || '')) return true;
  const { id, updated_at, ...rest } = book; await trx('books').where({ id }).update(toRow('books', { ...rest, hook, description }));
  await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed a book', item: `${book.title}: two sentences on its page`, created_at: sqlDate() }); return true;
});
/** Asked for by the owner: the end of the bundle's description. */
export const BUNDLE_END = [
  ['<p>Across every resource, Duke', '<p><strong>Across every resource</strong>, Duke'],
  ['Instead, you’ll develop the mindset', 'You’ll develop the mindset'],
  ['a complete personal growth system', 'a complete mind ownership growth system'],
];
export const importBundleEnd = (db) => rewordBook(db, 'site_import_bundle_end', 'the end of its description', BUNDLE_END, 'no-excuses-no-miracles-bundle');
export const BUNDLE_SYSTEM = [['a complete mind ownership growth system designed for lasting transformation', 'a complete mind ownership and growth system for lasting transformation']];
export const importBundleSystem = (db) => rewordBook(db, 'site_import_bundle_system', 'the end of its description', BUNDLE_SYSTEM, 'no-excuses-no-miracles-bundle');
export const BUNDLE_WHO = [['pursuing ambitious goals, growing a business, leading others, or simply refusing to settle for average, this bundle', 'pursuing ambitious goals, leading others, or simply refusing to surrender to inherited beliefs, this bundle']];
export const importBundleWho = (db) => rewordBook(db, 'site_import_bundle_who', 'who the bundle is for', BUNDLE_WHO, 'no-excuses-no-miracles-bundle');
export const BUNDLE_LAST = [['Become the architect of your own destiny.', 'Become the architect of your own mind.']];
export const importBundleLast = (db) => rewordBook(db, 'site_import_bundle_last', 'the last word of its description', BUNDLE_LAST, 'no-excuses-no-miracles-bundle');

/** Once, from the owner's list of 29 December 2026. [from, to], each only where it is still ours. */
export const FIXES = {
  about: ['To empower individuals globally with transformative tools that elevate mindset, productivity, and personal growth.', 'We publish ideas and develop practical tools that strengthen independent thinking, personal responsibility, and disciplined action.'],
  statement: ['Truth that exposes, discipline that rebuilds, and the kind of seriousness that can actually alter a life.', 'Truth that exposes, discipline that rebuilds, and intellectual clarity that transforms how you think, decide, and act.'],
  categories: [['Arguments about belief, responsibility and the standards people live by.', 'Confronting beliefs, responsibility and the standards people live by.'], ['Journals, playbooks and workbooks that turn the reading into daily proof.', 'Journals and tools that turn the reading into daily proof.']],
  war: [['<p>It is not the War-Manual. The War-Manual is the fire that wakes you up.</p>', '']],
  faq: ['institutions, and serious cohorts that want', 'institutions, and cohorts that want'],
  pages: [['Write to us about speaking, collaboration, or a product. Most quick answers are further down.', 'Reach out to us for product questions, speaking, collaboration, and more. Most questions have been answered in the [FAQ](#s3) section below.'], ['"heading":"Common questions"', '"heading":"Frequently Asked Questions"'], ['Give your email once and every tool here opens.', 'Submit your email once and every tool here opens.'], ['7-day prescription', '7-day action plan']],
};
export const importFixes = async (db) => {
  // Every page that may hold one of the phrases; each is guarded by its own row.
  for (const slug of ['contact', 'free-resources', 'audit', 'home']) await improveHome(db, `site_import_fixes_${slug}`, `${slug}: the owner’s corrections`, (sections) => {
    const was = JSON.stringify(sections ?? null), faq = sections?.find?.((s) => s.type === 'faq')?.id; let text = was;
    for (const [from, to] of FIXES.pages) text = text.replaceAll(from, faq ? to.replace('#s3', `#${faq}`) : to); return text === was ? null : JSON.parse(text);
  }, slug);
  await rewordBook(db, 'site_import_fixes_war', 'What it is', FIXES.war, '30-day-war-plan');
  return db.transaction(async (trx) => {
    const [{ affectedRows }] = await trx.raw('INSERT IGNORE INTO settings (name, value) VALUES (?, ?)', ['site_import_fixes', JSON.stringify({ at: new Date().toISOString() })]); if (!affectedRows) return false;
    for (const [from, to] of FIXES.categories) await trx('categories').where({ description: from }).update({ description: to });
    for (const row of await trx('authors')) { const { id, updated_at, ...author } = fromRow('authors', row); if (author.statement === FIXES.statement[0]) await trx('authors').where({ id }).update(toRow('authors', { ...author, statement: FIXES.statement[1] })); }
    const row = await trx('books').where({ slug: noExcuses.slug }).first(), book = row && fromRow('books', row), faq = JSON.stringify(book?.faq ?? null);
    if (faq.includes(FIXES.faq[0])) { const { id, updated_at, ...rest } = book; await trx('books').where({ id }).update(toRow('books', { ...rest, faq: JSON.parse(faq.replace(...FIXES.faq)) })); }
    const settings = Object.fromEntries((await trx('settings').whereIn('name', ['company', 'menus'])).map((s) => [s.name, json(s.value)]));
    if (settings.company?.about === FIXES.about[0]) await trx('settings').where({ name: 'company' }).update({ value: JSON.stringify({ ...settings.company, about: FIXES.about[1] }) });
    if (settings.menus) await trx('settings').where({ name: 'menus' }).update({ value: JSON.stringify(settings.menus).replaceAll('"url":"/journal"', '"url":"/blog"') });
    for (const s of await trx('email_steps').where('body', 'like', '%[Open the journal](/journal)%')) await trx('email_steps').where({ id: s.id }).update({ body: s.body.replace('[Open the journal](/journal)', '[Open the blog](/blog)') });
    for (const t of await trx('email_texts').where('body', 'like', '%7-day prescription%')) await trx('email_texts').where({ kind: t.kind }).update({ body: t.body.replaceAll('7-day prescription', '7-day action plan') });
    await trx('audit_logs').insert({ actor: 'system', role: '', action: 'Changed the site', item: 'The owner’s corrections, and the blog moved to /blog', created_at: sqlDate() }); return true;
  });
};
/** Once, asked for by the owner: the link-in-bio page as it was on their old site. Only where it is still our first version. */
export const importBio = (db) => improveHome(db, 'site_import_bio', 'Link in bio: as on the old site', (sections) => (sections?.length === 2 && sections[0].type === 'page_header' && sections[0].props?.heading === 'Duke Ofotare' && sections[1].type === 'link_list' ? site.pages.find((p) => p.slug === 'link-in-bio').sections : null), 'link-in-bio');
