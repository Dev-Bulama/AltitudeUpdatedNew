// Everything staff can change about what the site shows. Each function checks
// its input, saves in one transaction with its audit record, then refreshes
// the site. Returns { errors } to show, or what was saved.
import { z } from 'zod';
import { db, sqlDate } from '../db/connection.js';
import { fromRow, toRow } from '../db/rows.js';
import { MOODS } from '../data/moods.js';
import { count, flag, isbnField, line, lines, localTime, many, maybe, naira, picture, slug, slugify, timing, webAddress } from '../lib/fields.js';
import { digits, isbnFormat } from '../lib/isbn.js';
import { fieldErrors } from '../lib/forms.js';
import { cleanHtml } from '../lib/sanitize.js';
import { refresh, store } from '../lib/store.js';
import { fromDollars } from './payments.js';
import { audit, changes } from './audit.js';
import * as storage from './storage.js';

class Refused extends Error { constructor(errors) { super('refused'); this.errors = errors; } }
const refuse = (field, message) => { throw new Refused({ [field]: message }); };
/** Runs a change. A refusal or a taken address undoes all of it. */
async function save(fn, { dry = false } = {}) {
  let out;
  try { await db.transaction(async (trx) => { out = await fn(trx); if (dry) throw new Refused(null); }); } catch (err) {
    if (err instanceof Refused) return err.errors ? { errors: err.errors } : out;
    if (err.code === 'ER_DUP_ENTRY') return { errors: /isbn|sku/.test(err.sqlMessage) ? { sku: 'That SKU belongs to another book.' } : { slug: 'Another one already uses that address or name.' } };
    throw err;
  }
  await refresh().catch((e) => console.error('Saved, but the site will show it in a minute:', e.code || e.message)); return out;
}
const read = async (trx, table, id) => { const r = await trx(table).where({ id }).forUpdate().first(); return r ? fromRow(table, r) : refuse('title', 'This was deleted by someone else.'); };
const write = async (trx, table, row, skip = []) => {
  const { id, updated_at, ...rest } = row, data = toRow(table, rest, skip);
  if (id) { await trx(table).where({ id }).update(data); return id; } return (await trx(table).insert(data))[0];
};
const record = async (req, trx, what, item, before, after) => { const c = before ? changes(before, after) : { after }; if (c) await audit(req, before ? `Changed ${what}` : `Added ${what}`, item, { ...c, trx }); };
/** Old links keep working after an address changes. */
async function moved(trx, from, to) {
  if (from === to) return;
  await trx('redirects').where({ from_path: to }).del(); await trx('redirects').where({ to_path: from }).update({ to_path: to });
  await trx('redirects').insert({ from_path: from, to_path: to }).onConflict('from_path').merge();
}

export const TYPES = ['physical', 'ebook', 'audiobook', 'complete'];
/** Questions and answers typed as text: a question, then its answer below it. */
export const questions = z.string().max(30000).default('').transform((v) => v.split(/\r?\n\s*\r?\n/).map((b) => b.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)).filter((b) => b.length).map(([q, ...a]) => ({ q: q.slice(0, 200), a: a.join(' ').slice(0, 2000) })).slice(0, 40)).refine((v) => v.every((x) => x.a), 'Write each question on one line, its answer on the next, and leave an empty line between them.');
const Format = z.object({ active: flag, price: maybe(naira), sale: maybe(naira) });
const whole = maybe(count(100000));
const Book = z.object({
  title: line(200, 'Enter the title.'), subtitle: line(200), hook: line(200, 'Write one sentence about the book.'), description: z.string().max(40000).default('').transform(cleanHtml), toc: lines(200), who_for: lines(12), faq: questions,
  sample_heading: line(120), sample_text: z.string().max(12000).default('').transform((v) => v.split(/\n\s*\n|\r\n\s*\r\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)),
  opening: z.string().max(600, 'Keep this under 600 characters, or it will not fit the page.').transform((v) => v.replace(/\r\n/g, '\n').trim()).optional(), closing: z.string().max(3000, 'Keep this under 3,000 characters.').transform((v) => v.replace(/\r\n/g, '\n').trim()).optional(), slug, seo_title: line(120), seo_description: line(300), language: line(60, 'Enter the language.'), status: z.enum(['published', 'draft', 'scheduled', 'archived']), publish_at: localTime,
  author: count(1e9, 'Choose an author.'), category: count(1e9, 'Choose a subject.'), series: maybe(count(1e9)), related: many, cover: picture, back_cover: picture, cover_color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour.').default('#5b4214'),
  moods: z.union([z.string(), z.array(z.string())]).optional().transform((v) => [v ?? []].flat().filter((m) => Object.hasOwn(MOODS, m))), dedication_kobo: maybe(naira).transform((v) => v || null),
  is_featured: flag, details_pending: flag, binding: line(40), stock: whole, stock_was: whole, weight_g: maybe(count(20000, 'Enter the weight in grams, such as 450.')), pages: whole, dimensions: line(40), isbn: maybe(isbnField), narrator: line(120),
});
export async function saveBook(req, id, form) {
  const parsed = Book.safeParse(form), formats = Object.fromEntries(TYPES.map((t) => [t, Format.safeParse({ active: form[`${t}_active`], price: fromDollars(form[`${t}_price`]), sale: fromDollars(form[`${t}_sale`]) })])), errors = parsed.success ? {} : fieldErrors(parsed.error);
  for (const t of TYPES) { const f = formats[t]; if (!f.success) for (const [k, m] of Object.entries(fieldErrors(f.error))) errors[`${t}_${k}`] = m; else if (f.data.active && !f.data.price) errors[`${t}_price`] = 'Enter a price above zero, or switch this format off.'; else if (f.data.sale !== null && f.data.sale >= f.data.price) errors[`${t}_sale`] = 'The sale price must be lower than the price.'; }
  if (Object.keys(errors).length) return { errors };
  const v = parsed.data, on = TYPES.filter((t) => formats[t].data.active);
  if (on.includes('complete') && on.length < 3) return { errors: { complete_price: 'A Complete Edition needs at least two other formats switched on.' } };
  if (['published', 'scheduled'].includes(v.status) && !on.length) return { errors: { physical_price: 'Switch on at least one format before publishing.' } };
  return save(async (trx) => {
    const old = id && await read(trx, 'books', id), when = timing(v, old); if (when.error) refuse('publish_at', when.error);
    if (['published', 'scheduled'].includes(v.status) && !v.cover && (!old || old.art === null)) refuse('cover', 'Choose a front cover before publishing.');
    const { opening, closing, sample_heading, sample_text, related, author, category, series, stock, stock_was, weight_g, pages, dimensions, isbn, narrator, binding, status, publish_at, ...plain } = v;
    const base = old || { sales_rank: null, is_demo: false, art: null, tags: [], inside: null };
    // The drawn art is found by address, so remember it if the address changes.
    if (old && old.art === undefined) base.art = old.slug;
    // The first line is the heading.
    if (closing !== undefined) { const [heading, ...rest] = closing.split('\n'); base.closing = heading ? { heading: heading.trim(), body: rest.join('\n').trim() } : null; }
    if (opening !== undefined) base.inside = opening ? { text: opening } : null;
    const book = { ...base, ...plain, ...when, slug: v.slug || slugify(v.title), category_id: category, series_id: series, sample: sample_text.length ? { heading: sample_heading || 'From the book', paragraphs: sample_text } : null };
    if (!book.slug) refuse('slug', 'Enter an address using letters or numbers.');
    const book_id = await write(trx, 'books', book); if (old) await moved(trx, `/books/${old.slug}`, `/books/${book.slug}`);
    const [first] = await trx('book_authors').where({ book_id }).orderBy('position'); if (first?.author_id !== author) { await trx('book_authors').where({ book_id }).where((q) => q.where({ position: 0 }).orWhere({ author_id: author })).del(); await trx('book_authors').insert({ book_id, author_id: author, position: 0 }); }
    await trx('related_books').where({ book_id }).del(); const others = related.filter((r) => r !== book_id).slice(0, 12); if (others.length) await trx('related_books').insert(others.map((related_id, position) => ({ book_id, related_id, position })));
    await record(req, trx, 'a book', book.title, old && { ...old, description: undefined }, { ...plain, ...(opening === undefined ? {} : { inside: base.inside }), ...(closing === undefined ? {} : { closing: base.closing }), ...when, slug: book.slug, category_id: category, series_id: series, description: undefined });
    const rows = await trx('book_formats').where({ book_id }).forUpdate(); if (isbn) await freeIsbn(trx, isbn, book_id);
    for (const t of TYPES) {
      const f = formats[t].data, row = rows.find((r) => r.type === t), was = row && fromRow('book_formats', row); if (!row && !f.active) continue;
      const extra = t === 'physical' ? { weight_g, isbn: isbn || null, binding: binding || 'Paperback', pages, dimensions: dimensions || null } : t === 'ebook' ? { pages } : t === 'audiobook' ? { narrator: narrator || null } : {};
      const next = { ...(was || { book_id, type: t, sku: `AW-${String(book_id).padStart(3, '0')}-${t.slice(0, 2).toUpperCase()}`, stock: t === 'physical' ? 0 : null }), price_kobo: f.price ?? was?.price_kobo ?? 0, sale_price_kobo: f.sale, is_active: f.active, ...extra };
      const format_id = await write(trx, 'book_formats', next, ['stock']);
      await record(req, trx, `${t} price or details`, book.title, was && { price_kobo: was.price_kobo, sale_price_kobo: was.sale_price_kobo, is_active: was.is_active, ...Object.fromEntries(Object.keys(extra).map((k) => [k, was[k]])) }, { price_kobo: next.price_kobo, sale_price_kobo: next.sale_price_kobo, is_active: next.is_active, ...extra });
      // Copies may have sold while the form was open, so add the difference
      // the person meant instead of writing over today's number.
      if (t === 'physical' && stock !== null && stock !== (was ? stock_was : null)) await changeStock(req, trx, { format_id, change_by: stock - (was ? stock_was ?? was.stock ?? 0 : 0), reason: 'Counted by staff', item: book.title });
    }
    return { id: book_id };
  });
}
/** The other book that already has this ISBN, however its hyphens are placed. */
const isbnOwner = async (trx, isbn, book_id) => (await trx('book_formats').join('books', 'books.id', 'book_formats.book_id').whereNot({ book_id }).whereRaw("REPLACE(isbn, '-', '') = ?", [digits(isbn)]).first('books.title'))?.title;
const freeIsbn = async (trx, isbn, book_id) => { const taken = await isbnOwner(trx, isbn, book_id); if (taken) refuse('isbn', `That ISBN belongs to ${taken}. Every book needs its own.`); };
/** The number behind a book's barcode. Kept on the printed version, or on the
 *  first format of a book that is not printed. */
export async function saveIsbn(req, book_id, form) {
  const parsed = z.object({ isbn: isbnField }).safeParse({ isbn: typeof form.isbn === 'string' ? form.isbn : '' }); if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return save(async (trx) => {
    const book = await read(trx, 'books', book_id), format = isbnFormat(await trx('book_formats').where({ book_id }).forUpdate()), { isbn } = parsed.data;
    if (!format) refuse('isbn', 'Add a price for a format of this book first.');
    await freeIsbn(trx, isbn, book_id); await trx('book_formats').where({ id: format.id }).update({ isbn });
    await record(req, trx, 'an ISBN', book.title, { isbn: format.isbn }, { isbn }); return { isbn };
  });
}
/** The only way stock changes. Refuses to go below nothing. */
export async function changeStock(req, trx, { format_id, change_by, reason, reference = null, item = '' }) {
  const done = await trx('book_formats').where({ id: format_id }).whereRaw('CAST(COALESCE(stock, 0) AS SIGNED) + ? >= 0', [change_by]).update({ stock: trx.raw('CAST(COALESCE(stock, 0) AS SIGNED) + ?', [change_by]) });
  if (!done) refuse('stock', 'Copies sold while you were typing. Reload to see the current number.');
  const { stock } = await trx('book_formats').where({ id: format_id }).first('stock');
  await trx('stock_movements').insert({ format_id, user_id: req?.res?.locals.viewer?.id ?? null, change_by, stock_after: stock, reason, reference });
  if (item) await audit(req, 'Changed stock', item, { before: { stock: stock - change_by }, after: { stock }, trx });
}

export const TERMS = {
  authors: { one: 'author', table: 'authors', path: '/authors', schema: z.object({ name: line(160, 'Enter the name.'), slug, role: line(160), website: webAddress, short_bio: line(1000), biography: z.string().max(12000).default('').transform((v) => v.split(/\r?\n\s*\r?\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)), quote: line(300), portrait: picture, is_photo: flag, feature: picture, feature_alt: line(300) }) },
  subjects: { one: 'subject', table: 'categories', path: '/categories', schema: z.object({ name: line(120, 'Enter the name.'), slug, description: line(1000) }) },
  series: { one: 'series', table: 'series', path: null, schema: z.object({ name: line(160, 'Enter the name.'), slug }) },
  collections: { one: 'collection', table: 'collections', path: '/collections', schema: z.object({ name: line(160, 'Enter the name.'), slug, description: line(1000), books: many }) },
};
export async function saveTerm(req, kind, id, form) {
  const t = TERMS[kind], parsed = t.schema.safeParse(form); if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return save(async (trx) => {
    const old = id && await read(trx, t.table, id), { books, feature, feature_alt, ...v } = parsed.data, row = { ...(old || { is_demo: false }), ...v, slug: v.slug || slugify(v.name) };
    if (kind === 'authors') { row.portrait = v.portrait || (old?.portrait && !old.portrait.startsWith('/') ? old.portrait : null); row.quote = v.quote || null; row.feature_image = feature ? { src: feature, alt: feature_alt } : null; if (!v.biography.length) row.biography = [v.short_bio].filter(Boolean); }
    if (!row.slug) refuse('slug', 'Enter an address using letters or numbers.');
    const saved = await write(trx, t.table, row, ['book_ids', 'notes']); if (old && t.path) await moved(trx, `${t.path}/${old.slug}`, `${t.path}/${row.slug}`);
    if (kind === 'collections') {
      const notes = new Map((await trx('collection_books').where({ collection_id: saved })).map((x) => [x.book_id, x.note])); await trx('collection_books').where({ collection_id: saved }).del();
      if (books.length) await trx('collection_books').insert(books.map((book_id, position) => ({ collection_id: saved, book_id, position, note: notes.get(book_id) || null })));
    }
    await record(req, trx, `${kind === 'series' ? 'a series' : kind === 'authors' ? 'an author' : `a ${t.one}`}`, row.name, old, row); return { id: saved };
  });
}
export const deleteTerm = async (req, kind, id) => save(async (trx) => {
  const t = TERMS[kind], old = await read(trx, t.table, id), uses = { authors: [['book_authors', 'author_id'], ['journal_entries', 'author_id']], subjects: [['books', 'category_id']], series: [['books', 'series_id']], collections: [] }[kind];
  for (const [table, column] of uses) if (await trx(table).where({ [column]: id }).first()) refuse('name', `${old.name} still has books or journal entries. Move those first.`);
  await trx(t.table).where({ id }).del(); await audit(req, `Deleted ${kind === 'authors' ? 'an author' : `a ${t.one}`}`, old.name, { trx }); return { ok: true };
});

const Entry = z.object({ title: line(200, 'Enter a title.'), slug, kind: line(60, 'Choose a kind.'), excerpt: line(300, 'Write a short summary.'), body: z.string().max(200000).transform(cleanHtml).refine((v) => v.replace(/<[^>]+>/g, '').trim(), 'The entry is empty.'), status: z.enum(['published', 'draft', 'scheduled']), publish_at: localTime, access: z.enum(['public', 'buyers']), book: count(1e9, 'Choose a book.'), author: count(1e9, 'Choose an author.'), tags: z.string().max(300).default('').transform((v) => [...new Set(v.toLowerCase().split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean))].slice(0, 10)), cover: picture });
export async function saveEntry(req, id, form) {
  const parsed = Entry.safeParse(form); if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return save(async (trx) => {
    const old = id && await read(trx, 'journal_entries', id), { status, publish_at, book, author, ...v } = parsed.data, when = timing({ status, publish_at }, old); if (when.error) refuse('publish_at', when.error);
    const words = v.body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    const row = { ...(old || { is_demo: false }), ...v, ...when, slug: v.slug || slugify(v.title), book_id: book, author_id: author, reading_minutes: Math.max(1, Math.round(words / 220)) };
    const saved = await write(trx, 'journal_entries', row); if (old) await moved(trx, `/journal/${old.slug}`, `/journal/${row.slug}`);
    await record(req, trx, 'a journal entry', row.title, old && { ...old, body: old.body?.length }, { ...row, body: row.body.length }); return { id: saved };
  });
}
export const deleteEntry = async (req, id) => save(async (trx) => { const old = await read(trx, 'journal_entries', id); await trx('journal_entries').where({ id }).del(); await audit(req, 'Deleted a journal entry', old.title, { trx }); return { ok: true }; });

// The public site owns these first words; a page there would never be seen.
const TAKEN = ['admin', 'account', 'authors', 'books', 'bulk-orders', 'build', 'cart', 'categories', 'checkout', 'collections', 'fonts', 'forgot-password', 'health', 'img', 'audio', 'journal', 'media', 'newsletter', 'order', 'orders', 'redeem', 'register', 'reset-password', 'search', 'setup', 'shop', 'sign-in', 'sign-out', 'styleguide', 'track', 'unsubscribe', 'verify-email', 'webhooks', 'downloads', 'cron', 'gift', 'audit', 'free-resources', 'join'];
const Page = z.object({ title: line(120, 'Enter the page title.'), slug: z.string().max(160).default('').transform((v) => v.split('/').map(slugify).filter(Boolean).join('/')), seo_title: line(120), description: line(300), publish_at: localTime, menu: z.enum(['', 'header', 'footer']).default('') });
/**
 * Drafts and older versions live in page_versions, so nothing unfinished can
 * reach the public site. action: draft | publish | hide.
 */
export async function savePage(req, id, form, sections) {
  const parsed = Page.safeParse(form); if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return save(async (trx) => {
    const v = parsed.data, old = id && await read(trx, 'pages', id), slugNow = old?.slug === 'home' ? 'home' : v.slug || slugify(v.title), user_id = req.res.locals.viewer.id;
    if (!slugNow || (TAKEN.includes(slugNow.split('/')[0]) && slugNow !== old?.slug) || (slugNow === 'home' && old?.slug !== 'home')) refuse('slug', 'The shop already uses that address. Choose another.');
    if (form.action === 'hide') { if (slugNow === 'home') refuse('title', 'The home page cannot be hidden.'); await trx('pages').where({ id }).update({ status: 'draft' }); await audit(req, 'Hid a page', old.title, { trx }); return { id, did: 'hidden' }; }
    const content = { title: v.title, seo: { title: v.seo_title || v.title, description: v.description }, sections }, later = form.action === 'publish' && v.publish_at > new Date().toISOString();
    let page = id;
    if (!old) page = await write(trx, 'pages', { ...content, slug: slugNow, status: 'draft', published_at: null });
    else if (slugNow !== old.slug) { await trx('pages').where({ id }).update({ slug: slugNow }); await moved(trx, `/${old.slug}`, `/${slugNow}`); }
    await trx('page_versions').where({ page_id: page }).whereIn('kind', ['draft', 'scheduled']).del();
    if (form.action !== 'publish') await trx('page_versions').insert({ page_id: page, user_id, kind: 'draft', content: JSON.stringify(content) });
    else if (later) await trx('page_versions').insert({ page_id: page, user_id, kind: 'scheduled', content: JSON.stringify({ ...content, publish_at: v.publish_at }) });
    else {
      // The first time, keep what was there before as something to go back to.
      if (old?.status === 'published' && !(await trx('page_versions').where({ page_id: page, kind: 'published' }).first())) await trx('page_versions').insert({ page_id: page, kind: 'published', content: JSON.stringify({ title: old.title, seo: old.seo, sections: old.sections }), created_at: sqlDate(old.updated_at) });
      await write(trx, 'pages', { ...(old || {}), id: page, ...content, slug: slugNow, status: 'published', published_at: old?.status === 'published' && old.published_at ? old.published_at : new Date().toISOString(), is_draft_policy: undefined });
      await trx('page_versions').insert({ page_id: page, user_id, kind: 'published', content: JSON.stringify(content) });
      const extra = await trx('page_versions').where({ page_id: page, kind: 'published' }).orderBy('id', 'desc').offset(30).limit(100).pluck('id'); if (extra.length) await trx('page_versions').whereIn('id', extra).del();
    }
    if (v.menu) { const menus = structuredClone(store.menus), link = { label: v.title.slice(0, 60), url: slugNow === 'home' ? '/' : `/${slugNow}` }, list = v.menu === 'header' ? menus.header : menus.footer.at(-1).links; if (!list.some((l) => l.url === link.url)) { list.push(link); await put(trx, 'menus', menus); } }
    const did = form.action !== 'publish' ? 'draft' : later ? 'scheduled' : 'published';
    await audit(req, { draft: 'Saved a page draft', scheduled: 'Scheduled a page', published: 'Published a page' }[did], v.title, { after: { slug: slugNow, sections: sections.length, ...(later ? { publish_at: v.publish_at } : {}) }, trx }); return { id: page, did };
  });
}
/** Puts an older version back as a draft, so it can be checked before going live. */
export const restorePage = async (req, page_id, version_id) => save(async (trx) => {
  const v = await trx('page_versions').where({ id: version_id, page_id, kind: 'published' }).first(); if (!v) refuse('title', 'That version is no longer there.');
  await trx('page_versions').where({ page_id }).whereIn('kind', ['draft', 'scheduled']).del();
  await trx('page_versions').insert({ page_id, user_id: req.res.locals.viewer.id, kind: 'draft', content: typeof v.content === 'string' ? v.content : JSON.stringify(v.content) });
  await audit(req, 'Restored an older page', store.pages.find((p) => p.id === page_id)?.title, { trx }); return { id: page_id };
});

const put = async (trx, name, value) => trx('settings').insert({ name, value: JSON.stringify(value) }).onConflict('name').merge(['value']);
/** Changes one group of settings: `edit` gets the current value, returns the next. */
export const saveGroup = async (req, name, edit, { label = name, quiet = false } = {}) => save(async (trx) => {
  await trx('settings').where({ name }).forUpdate().first(); const now = store.groups[name] ?? {}, next = await edit(structuredClone(now), trx);
  await put(trx, name, next); const c = quiet ? {} : changes(Array.isArray(now) ? { list: now } : now, Array.isArray(next) ? { list: next } : next); if (c) await audit(req, 'Changed settings', label, { ...c, trx }); return { ok: true };
});
export const saveRates = async (req, trx, rates) => { for (const r of rates) { const { id, ...v } = r, old = store.deliveryRates.find((x) => x.id === id); await trx('delivery_rates').where({ id }).update(v); const c = changes(old, v); if (c) await audit(req, 'Changed delivery prices', `${store.deliveryZones.find((z) => z.id === old.zone_id).name}, ${old.name}`, { ...c, trx }); } };

const Coupon = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, 'Use 3 to 30 letters and numbers.'), kind: z.enum(['percent', 'fixed']), value: z.unknown(), min: maybe(naira), ends_at: z.string().regex(/^(\d{4}-\d\d-\d\d)?$/).default('').transform((v) => v || null) });
export async function addCoupon(req, form) {
  const parsed = Coupon.safeParse(form), value = (form.kind === 'percent' ? count(100, 'Enter a percentage from 1 to 100.') : naira).safeParse(form.value);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) }; if (!value.success || !value.data) return { errors: { value: value.error?.issues[0].message || 'Enter an amount above zero.' } };
  const { min, ...c } = parsed.data, row = { ...c, value: value.data, min_kobo: min ?? 0 };
  const out = await save(async (trx) => { await trx('coupons').insert(row); await audit(req, 'Added a coupon', c.code, { after: row, trx }); return { ok: true }; });
  return out.errors ? { errors: { code: 'You already have a coupon with that code.' } } : out;
}
export const toggleCoupon = async (req, id) => save(async (trx) => { const c = await trx('coupons').where({ id }).forUpdate().first(); if (!c) refuse('code', 'That coupon is gone.'); await trx('coupons').where({ id }).update({ is_active: !c.is_active }); await audit(req, c.is_active ? 'Stopped a coupon' : 'Started a coupon', c.code, { trx }); return { ok: true }; });
export const answerReview = async (req, id, { action, reply }) => save(async (trx) => {
  const r = await trx('reviews').where({ id }).forUpdate().first(); if (!r) refuse('title', 'That review is gone.');
  const next = action === 'reply' ? { reply: String(reply || '').trim().slice(0, 1000) || null } : { status: action === 'hide' ? 'hidden' : 'approved' };
  await trx('reviews').where({ id }).update(next); await audit(req, action === 'reply' ? 'Replied to a review' : action === 'hide' ? 'Hid a review' : 'Approved a review', store.books.find((b) => b.id === r.book_id)?.title, { trx }); return { ok: true };
});

/** Titles, order and removal of a book's files. */
export async function saveFiles(req, book_id, form) {
  const gone = []; const out = await save(async (trx) => {
    const files = await trx('book_files').where({ book_id }).forUpdate();
    for (const f of files) {
      if (form.remove === String(f.id)) { await trx('book_files').where({ id: f.id }).del(); gone.push(f.file_key); await audit(req, 'Deleted a book file', f.title, { trx }); continue; }
      const title = String(form[`title-${f.id}`] ?? f.title).trim().slice(0, 200) || f.title, position = Number.parseInt(form[`position-${f.id}`], 10) || f.position; if (title !== f.title || position !== f.position) await trx('book_files').where({ id: f.id }).update({ title, position });
    }
    if (!gone.length) await audit(req, 'Changed book files', store.books.find((b) => b.id === book_id)?.title, { trx }); return { ok: true };
  });
  for (const key of gone) await storage.remove('private', key); return out;
}

// ---- Spreadsheet import: one row per format.
/** Rows of cells, with quotes and either kind of line ending understood. */
export function csvRows(text) {
  const rows = [[]]; let cell = '', quoted = false; const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) { if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true; else if (c === ',') { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); } else cell += c;
  }
  rows.at(-1).push(cell.replace(/\r$/, '')); return rows.filter((r) => r.some((c) => c.trim()));
}
export function parseCsv(text) {
  const [head, ...body] = csvRows(text), keys = (head || []).map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return { keys, rows: body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()]))) };
}
export const CSV_COLUMNS = ['title', 'author', 'subject', 'hook', 'format', 'price', 'sale_price', 'stock', 'weight_g', 'isbn'];
const Row = z.object({ title: line(200, 'title is missing'), author: line(160).default(''), subject: line(120).default(''), hook: line(200).default(''), format: z.string().toLowerCase().transform((v) => ({ print: 'physical', complete_edition: 'complete', 'complete edition': 'complete' }[v] || v)).pipe(z.enum(TYPES, 'format must be print, ebook, audiobook or complete')), price: naira, sale_price: maybe(naira), stock: whole, weight_g: whole, isbn: maybe(isbnField) });
/** With `dry`, does everything and then undoes it, so the preview is the truth. */
export async function importBooks(req, text, { dry }) {
  const { keys, rows } = parseCsv(text), done = [], problems = [];
  for (const k of ['title', 'format', 'price']) if (!keys.includes(k)) problems.push(`The first row needs a column called ${k}.`); if (rows.length > 1000) problems.push('Import up to 1,000 rows at a time.'); if (!rows.length) problems.push('That file has no rows.');
  if (problems.length) return { done, problems };
  const good = rows.map((r, i) => { const p = Row.safeParse(r); if (!p.success) { problems.push(`Row ${i + 2}: ${Object.entries(fieldErrors(p.error)).map(([k, m]) => (m.includes(k) ? m : `${k}: ${m}`)).join(' ')}`); return null; } if (!p.data.price) problems.push(`Row ${i + 2}: price must be above zero.`); if (p.data.sale_price !== null && p.data.sale_price >= p.data.price) problems.push(`Row ${i + 2}: the sale price must be lower than the price.`); return p.data; });
  if (problems.length) return { done, problems };
  const out = await save(async (trx) => {
    for (const [i, r] of good.entries()) {
      const s = slugify(r.title); let book = await trx('books').where({ slug: s }).first();
      if (!book) {
        const subject = await trx('categories').where({ name: r.subject }).first(); if (!r.author || !subject) { problems.push(`Row ${i + 2}: a new book needs an author, and a subject that already exists.`); continue; }
        let author = await trx('authors').where({ name: r.author }).first(); if (!author) { const id = await write(trx, 'authors', { name: r.author, slug: slugify(r.author), is_demo: false, short_bio: '', biography: [], portrait: null }); author = { id }; done.push([r.author, 'New author', '']); }
        const id = await write(trx, 'books', { title: r.title, slug: s, subtitle: '', hook: r.hook, description: '', status: 'draft', language: 'English', cover_color: '#5b4214', category_id: subject.id, series_id: null, published_at: null, is_featured: false, is_demo: false, art: null, tags: [], toc: [], who_for: [], faq: [], sample: null, inside: null }); await trx('book_authors').insert({ book_id: id, author_id: author.id, position: 0 }); book = { id, title: r.title }; done.push([r.title, 'New book', 'Saved as a draft']);
      }
      const taken = r.isbn && await isbnOwner(trx, r.isbn, book.id); if (taken) { problems.push(`Row ${i + 2}: that ISBN belongs to ${taken}.`); continue; }
      const old = await trx('book_formats').where({ book_id: book.id, type: r.format }).forUpdate().first(), next = { price_kobo: r.price, sale_price_kobo: r.sale_price, ...(r.weight_g !== null ? { weight_g: r.weight_g } : {}), ...(r.isbn ? { isbn: r.isbn } : {}) };
      const format_id = old ? old.id : await write(trx, 'book_formats', { book_id: book.id, type: r.format, sku: `AW-${String(book.id).padStart(3, '0')}-${r.format.slice(0, 2).toUpperCase()}`, stock: r.format === 'physical' ? 0 : null, is_active: true, ...(r.format === 'physical' ? { binding: 'Paperback' } : {}), ...next });
      if (old) await trx('book_formats').where({ id: old.id }).update(next); const c = old ? changes(old, next) : { after: next }; if (c) { await audit(req, old ? `Changed ${r.format} price or details` : `Added ${r.format}`, book.title, { ...c, trx }); done.push([book.title, r.format, c]); }
      const have = old?.stock ?? 0; if (r.format === 'physical' && r.stock !== null && r.stock !== have) { await changeStock(req, trx, { format_id, change_by: r.stock - have, reason: 'Spreadsheet import', item: book.title }); done.push([book.title, 'stock', { before: { stock: have }, after: { stock: r.stock } }]); }
    }
    if (problems.length) refuse('csv', 'x'); return { ok: true };
  }, { dry });
  if (out?.errors?.slug || out?.errors?.sku) problems.push('Two books or authors would get the same address.'); return { done, problems };
}
