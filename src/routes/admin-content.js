// Books, journal, pages, media, marketing, reviews and settings. Without a
// database the screens show example rows and save nothing.
import express from 'express';
import { z } from 'zod';
import { REGIONS } from '../data/countries.js';
import { MOODS } from '../data/moods.js';
import { db } from '../db/connection.js';
import { barcodeSvg, isbnFormat, readIsbn } from '../lib/isbn.js';
import { sameOrigin } from '../lib/forms.js';
import { CORE_SETTINGS } from '../lib/settings.js';
import { blankProps, SECTION_TYPES, safeUrl, Sections } from '../lib/sections.js';
import * as admin from '../services/admin.js';
import { listCollections } from '../services/catalogue.js';
import { attachData } from '../services/content.js';
import * as edit from '../services/editor.js';
import { COUNTRIES } from '../services/delivery.js';
import * as growth from '../services/growth.js';
import { PARTNER } from './pages.js';
import * as media from '../services/media.js';

const str = (v, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : ''), num = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : 0);

export function contentRoutes(router, get, change) {
  const page = (res, view, title, data, status = 200) => res.status(status).page(`pages/admin/${view}`, { title, layout: 'admin', noindex: true, ...data });
  const post = (path, fn) => { if (db) router.post(`/admin${path}`, change, fn); };
  const done = (res, path, did = 'saved') => res.redirect(303, `/admin${path}?did=${did}`);
  // Each screen's data in one place, so an error can draw the same screen again.
  const load = {
    books: async (q = '') => ({ q, books: await admin.listAdminBooks(q), taxonomy: await admin.getTaxonomy(), terms: edit.TERMS, csvColumns: edit.CSV_COLUMNS }),
    book: async (id) => { const book = id === 'new' ? undefined : await admin.getAdminBook(num(id)); return book === null ? null : { MOODS, book, taxonomy: await admin.getTaxonomy(), titles: await admin.listAdminBooks(), pictures: await admin.listPictures(), posted: null, errors: {} }; },
    entry: async (id) => { const entry = id === 'new' ? undefined : (await admin.listAdminEntries()).find((e) => e.id === num(id)) || null; return entry === null ? null : { entry, titles: await admin.listAdminBooks(), taxonomy: await admin.getTaxonomy(), pictures: await admin.listPictures(), posted: null, errors: {} }; },
    term: async (kind, id) => { const t = Object.hasOwn(edit.TERMS, kind) && edit.TERMS[kind], row = t && (await admin.getTaxonomy())[t.table].find((x) => x.id === num(id)); return row ? { kind, term: t, row, titles: await admin.listAdminBooks(), pictures: await admin.listPictures(), posted: null, errors: {} } : null; },
    page: async (id, sections) => {
      const p = id === 'new' ? { id: 'new', title: 'New page', slug: '', status: 'draft', seo: { title: '', description: '' }, sections: [{ id: 's1', type: 'page_header', is_hidden: false, props: blankProps('page_header') }], versions: [] } : await admin.getAdminPage(num(id)); if (!p) return null;
      const taxonomy = await admin.getTaxonomy(), files = await media.listMedia();
      return { page: p, posted: null, errors: {}, builder: { sections: sections || p.sections, types: SECTION_TYPES, blanks: Object.fromEntries(Object.keys(SECTION_TYPES).map((t) => [t, blankProps(t)])), choices: { books: (await admin.listAdminBooks()).map((b) => [b.id, b.title]), authors: taxonomy.authors.map((a) => [a.id, a.name]), collections: (await listCollections()).map((c) => [c.id, c.name]), reviews: (await admin.listAdminReviews()).filter((r) => r.status === 'approved').map((r) => [r.id, `${r.book?.title}: ${r.body.slice(0, 40)}`]), images: files.filter((m) => m.kind === 'image').map((m) => [m.base, m.name]), files: files.filter((m) => m.kind === 'video').map((m) => [m.base, m.name]) } } };
    },
    marketing: async () => ({ ...(await admin.getMarketing()), errors: {}, posted: {} }),
    settings: async () => ({ delivery: await admin.getDelivery(), regions: REGIONS, groups: await admin.getGroups(), core: CORE_SETTINGS, errors: {}, posted: {} }),
  };

  get('/books', 'books', 'Books', async (req) => load.books(str(req.query.q)));
  get('/books/:id', 'book', (d) => d.book?.title || 'Add a book', async (req) => load.book(req.params.id));
  get('/books/:id/files', 'files', (d) => `Files for ${d.book.title}`, async (req) => { const book = await admin.getAdminBook(num(req.params.id)); return book && { book, files: await admin.listFiles(book.id), storageProblem: media.storageProblem }; });
  // The barcode asks for its number in a pop-up; the same address is a page
  // of its own without JavaScript.
  const barcode = async (req) => { const book = await admin.getAdminBook(num(req.params.id)); if (!book) return null; const isbn = isbnFormat(book.formats)?.isbn || ''; return { book, isbn, ready: Boolean(isbn && readIsbn(isbn).isbn), did: '', posted: null, errors: {} }; };
  const showBarcode = (req, res, data, status = 200) => { res.vary('X-Fragment').set('Cache-Control', 'private, no-store').status(status); return req.get('x-fragment') ? res.fragment('partials/admin/barcode', { popup: true, ...data }) : page(res, 'barcode', `Barcode for ${data.book.title}`, data, status); };
  router.get('/admin/books/:id/barcode', async (req, res, next) => { const data = await barcode(req); return data ? showBarcode(req, res, { ...data, did: req.query.saved === '1' ? 'Nothing is saved in this preview.' : '' }) : next(); });
  router.get('/admin/books/:id/barcode.svg', async (req, res, next) => {
    const data = await barcode(req); if (!data?.ready) return next(); const isbn = readIsbn(data.isbn).isbn;
    if (req.query.save === '1') res.attachment(`isbn-${isbn.replaceAll('-', '')}.svg`);
    return res.set('Cache-Control', 'private, no-store').type('image/svg+xml').send(barcodeSvg(isbn, { scale: Math.min(num(str(req.query.scale)), 40) }));
  });
  post('/books/:id/barcode', async (req, res, next) => {
    const data = await barcode(req); if (!data) return next(); const r = await edit.saveIsbn(req, data.book.id, req.body);
    return r.errors ? showBarcode(req, res, { ...data, errors: r.errors, posted: req.body }, 422) : showBarcode(req, res, { ...(await barcode(req)), did: 'Barcode ready. The ISBN is saved with the book.' });
  });
  get('/books/:kind/:id', 'term', (d) => d.row.name, async (req) => load.term(req.params.kind, req.params.id));
  post('/books/import', async (req, res) => {
    const csv = str(req.body.csv, 1_000_000), dry = req.body.action !== 'confirm', r = await edit.importBooks(req, csv, { dry });
    return !dry && !r.problems.length ? done(res, '/books', 'imported') : page(res, 'import', 'Check the import', { ...r, csv }, r.problems.length ? 422 : 200);
  });
  post('/books/taxonomy', async (req, res) => {
    const kind = Object.keys(edit.TERMS).find((k) => k === req.body.kind); if (!kind) return res.redirect(303, '/admin/books');
    const r = await edit.saveTerm(req, kind, null, { name: req.body.name }); if (r.errors) return page(res, 'books', 'Books', { ...(await load.books()), problem: Object.values(r.errors)[0] }, 422);
    return res.redirect(303, `/admin/books/${kind}/${r.id}?did=added`);
  });
  post('/books/:id/files', async (req, res, next) => { const book = await admin.getAdminBook(num(req.params.id)); if (!book) return next(); await edit.saveFiles(req, book.id, req.body); return done(res, `/books/${book.id}/files`); });
  post('/books/:kind/:id', async (req, res, next) => {
    const data = await load.term(req.params.kind, req.params.id); if (!data) return next(); const { kind, row } = data;
    const r = req.body.action === 'delete' ? await edit.deleteTerm(req, kind, row.id) : await edit.saveTerm(req, kind, row.id, req.body);
    return r.errors ? page(res, 'term', row.name, { ...data, errors: r.errors, posted: req.body }, 422) : r.id ? done(res, `/books/${kind}/${row.id}`) : done(res, '/books', 'deleted');
  });
  post('/books/:id', async (req, res, next) => {
    const data = await load.book(req.params.id); if (!data) return next(); const r = await edit.saveBook(req, data.book?.id || null, req.body);
    return r.errors ? page(res, 'book', data.book?.title || 'Add a book', { ...data, errors: r.errors, posted: req.body }, 422) : done(res, `/books/${r.id}`);
  });

  get('/journal', 'journal', 'Journal', async () => ({ entries: await admin.listAdminEntries() }));
  get('/journal/:id', 'entry', (d) => d.entry?.title || 'Write an entry', async (req) => load.entry(req.params.id));
  post('/journal/:id', async (req, res, next) => {
    const data = await load.entry(req.params.id); if (!data) return next(); if (data.entry && req.body.action === 'delete') { await edit.deleteEntry(req, data.entry.id); return done(res, '/journal', 'deleted'); }
    const r = await edit.saveEntry(req, data.entry?.id || null, req.body);
    return r.errors ? page(res, 'entry', data.entry?.title || 'Write an entry', { ...data, errors: r.errors, posted: req.body }, 422) : done(res, `/journal/${r.id}`);
  });

  get('/pages', 'pages', 'Pages', async () => ({ pages: await admin.listPages() }));
  get('/pages/:id', 'builder', (d) => `Edit ${d.page.title}`, async (req) => load.page(req.params.id));
  // Draws unsaved sections exactly as the site would, for the preview frame.
  router.post('/admin/pages/preview', express.json({ limit: '400kb' }), async (req, res) => {
    if (!sameOrigin(req)) return res.status(403).type('text').send('Refused');
    const parsed = Sections.safeParse(req.body?.sections);
    if (!parsed.success) { const i = parsed.error.issues[0]; return res.status(422).json({ section: i.path[0] ?? 0, message: i.message }); }
    return res.page('pages/page', { partner: PARTNER, reasons: [''], layout: 'main', title: 'Preview', noindex: true, values: {}, errors: {}, sent: false, page: { sections: await attachData(parsed.data) } });
  });
  // One menu per form: rows of a label and an address, an "up" button each.
  post('/pages/menus', async (req, res) => {
    const list = (v) => [v ?? []].flat().map((x) => str(x, 200)), button = { label: str(req.body.button_label, 40), url: str(req.body.button_url, 200) }, labels = list(req.body.label), urls = list(req.body.url), up = Number(req.body.up), column = Number(req.body.column);
    const links = labels.map((label, i) => ({ label: label.slice(0, 60), url: urls[i] || '' })).filter((l) => l.label);
    const problem = links.some((l) => !l.url || !safeUrl(l.url)) || (button.label && !safeUrl(button.url)) ? 'Every link needs an address that starts with / or https://' : links.length > 12 ? 'A menu can hold up to 12 links.' : req.body.where !== 'footer' && !links.length ? 'The top menu needs at least one link.' : '';
    if (problem) return page(res, 'pages', 'Pages', { pages: await admin.listPages(), problem }, 422);
    if (up > 0 && links[up]) links.splice(up - 1, 0, ...links.splice(up, 1));
    await edit.saveGroup(req, 'menus', (m) => { if (req.body.where === 'footer') { if (m.footer[column]) m.footer[column] = { heading: str(req.body.heading, 40) || m.footer[column].heading, links }; } else { m.header = links; m.button = button.label ? button : null; } return m; }, { label: 'Menus' });
    return done(res, '/pages');
  });
  post('/pages/:id', async (req, res, next) => {
    const id = req.params.id; let raw = null; try { raw = JSON.parse(req.body.sections); } catch { /* reported below */ }
    const parsed = Sections.safeParse(raw), data = await load.page(id, parsed.success ? parsed.data : null); if (!data) return next();
    if (req.body.restore && id !== 'new') { const r = await edit.restorePage(req, data.page.id, num(req.body.restore)); return r.errors ? page(res, 'builder', data.page.title, { ...data, errors: r.errors }, 422) : done(res, `/pages/${id}`, 'restored'); }
    const bad = parsed.success ? null : { sections: `${SECTION_TYPES[raw?.[parsed.error.issues[0].path[0]]?.type]?.label || 'The page'}: ${parsed.error.issues[0].message}` };
    const r = bad ? { errors: bad } : await edit.savePage(req, id === 'new' ? null : data.page.id, req.body, parsed.data);
    return r.errors ? page(res, 'builder', data.page.title, { ...data, errors: r.errors, posted: req.body }, 422) : done(res, `/pages/${r.id}`, r.did);
  });

  // The Altitude Audit, the free downloads and the people who used them.
  const auditScreen = async (more = {}) => ({ test: growth.auditTest(), results: await growth.countResults(), titles: await admin.listAdminBooks(), resources: growth.listAllResources(), errors: {}, posted: null, ...more });
  get('/altitude-audit', 'altitude-audit', 'Altitude Audit', async () => auditScreen());
  post('/altitude-audit', async (req, res) => { const r = await growth.saveAudit(req, req.body); return r.errors ? page(res, 'altitude-audit', 'Altitude Audit', await auditScreen({ errors: r.errors, posted: req.body }), 422) : done(res, '/altitude-audit'); });
  const resource = async (id) => { const row = id === 'new' ? undefined : growth.listAllResources().find((r) => r.id === num(id)) || null; return row === null ? null : { row, pictures: await admin.listPictures(), storageProblem: media.storageProblem, errors: {}, posted: null }; };
  get('/free-resources', 'resources', 'Free resources', async () => ({ resources: growth.listAllResources() }));
  get('/free-resources/:id', 'resource', (d) => d.row?.title || 'Add a free resource', async (req) => resource(req.params.id));
  post('/free-resources/:id', async (req, res, next) => {
    const data = await resource(req.params.id); if (!data) return next(); if (data.row && req.body.action === 'delete') { await growth.deleteResource(req, data.row.id); return done(res, '/free-resources', 'deleted'); }
    const r = await growth.saveResource(req, data.row?.id || null, req.body); return r.errors ? page(res, 'resource', data.row?.title || 'Add a free resource', { ...data, errors: r.errors, posted: req.body }, 422) : done(res, `/free-resources/${r.id}`);
  });
  const leadFilters = (q) => ({ source: Object.hasOwn(growth.SOURCES, str(q.source)) ? q.source : '', q: str(q.q) });
  get('/signups', 'signups', 'Sign-ups', async (req) => { const filters = leadFilters(req.query), leads = await growth.listLeads({ ...filters, before: num(req.query.before) || null }); return { filters, leads, sources: growth.SOURCES, more: db && leads.length === 100 ? new URLSearchParams({ ...filters, before: leads.at(-1).id }) : '' }; });
  post('/signups', async (req, res) => { await growth.deleteLead(req, num(req.body.id)); return done(res, '/signups', 'deleted'); });

  get('/media', 'media', 'Media', async () => ({ media: await media.listMedia(), focuses: media.FOCUS, storageProblem: media.storageProblem }));
  const json = (res, r) => res.status(r.problem ? 422 : 200).json(r);
  if (db) {
    const mine = (req, res, next) => (sameOrigin(req) ? next() : res.status(403).json({ problem: 'Reload the page and try again.' }));
    router.post('/admin/media/images', mine, express.raw({ type: 'application/octet-stream', limit: '12mb' }), async (req, res) => {
      const q = z.object({ name: z.string().min(1).max(200), w: z.coerce.number().int().min(1).max(20000), h: z.coerce.number().int().min(1).max(20000), sizes: z.string().regex(/^\d+:\d+(,\d+:\d+)*$/) }).safeParse(req.query);
      return json(res, q.success && Buffer.isBuffer(req.body) ? await media.addImage(req, { name: q.data.name, width: q.data.w, height: q.data.h, sizes: q.data.sizes.split(',').map((x) => x.split(':').map(Number)) }, req.body) : { problem: 'That picture could not be read.' });
    });
    const Start = z.object({ name: z.string().trim().min(1).max(200), size: z.number().int().min(1), purpose: z.enum(Object.keys(media.PURPOSES)), book_id: z.number().int().positive().nullable().default(null) });
    router.post('/admin/media/uploads', express.json({ limit: '4kb' }), mine, async (req, res) => {
      const p = Start.safeParse(req.body); if (!p.success) return json(res, { problem: 'That file could not be read.' });
      const needsBook = !['video', 'resource'].includes(p.data.purpose); if (needsBook && (!res.locals.allowed('books.manage') || !(await admin.getAdminBook(p.data.book_id)))) return json(res, { problem: 'Save the book first.' });
      return json(res, await media.startUpload(res.locals.viewer, { ...p.data, book_id: needsBook ? p.data.book_id : null }));
    });
    const found = async (req, res, next) => { req.upload = await media.findUpload(res.locals.viewer, req.params.id); return req.upload ? next() : json(res, { problem: 'That upload ran out. Choose the file again.' }); };
    router.put('/admin/media/uploads/:id', mine, found, async (req, res) => {
      try { return json(res, await media.addPiece(req.upload, num(req.query.offset), req)); } catch (err) { if (!res.headersSent && !req.destroyed) return res.status(400).json({ again: true, message: err.code === 'ENOSPC' ? 'The server is out of space.' : 'That piece did not arrive.' }); return undefined; }
    });
    router.post('/admin/media/uploads/:id', express.json({ limit: '4kb' }), mine, found, async (req, res) => json(res, await media.finishUpload(req, req.upload, { title: str(req.body?.title, 200), seconds: Number.isFinite(req.body?.seconds) && req.body.seconds > 0 && req.body.seconds < 1e6 ? Math.round(req.body.seconds) : null, item: num(req.body?.item) })));
  }
  post('/media', async (req, res) => {
    const problem = await media.changeMedia(req, num(req.body.id), { action: req.body.action, alt: str(req.body.alt, 300), focus: Object.hasOwn(media.FOCUS, req.body.focus || '') ? req.body.focus : 'center' });
    return problem ? page(res, 'media', 'Media', { media: await media.listMedia(), focuses: media.FOCUS, storageProblem: media.storageProblem, problem }, 422) : done(res, '/media', req.body.action === 'delete' ? 'deleted' : 'saved');
  });

  get('/marketing', 'marketing', 'Marketing', load.marketing);
  post('/marketing', async (req, res) => {
    const b = req.body, list = (v) => [v ?? []].flat().map(num); let r = {};
    if (b.action === 'coupon') r = await edit.addCoupon(req, b);
    else if (b.action === 'toggle') r = await edit.toggleCoupon(req, num(b.id));
    else if (b.action === 'announcement') r = !str(b.text) && b.active ? { errors: { text: 'Write the announcement first.' } } : await edit.saveGroup(req, 'store', (s) => ({ ...s, announcement: { is_active: b.active === '1', text: str(b.text, 140) } }), { label: 'Announcement bar' });
    else if (b.action === 'tiers') {
      const from = list(b.from), percent = list(b.percent), tiers = from.map((f, i) => ({ from: f, percent: percent[i] })).filter((t) => t.from).sort((x, y) => x.from - y.from);
      r = !tiers.length || tiers.some((t, i) => t.from < 2 || !t.percent || t.percent > 90 || (i && (t.from === tiers[i - 1].from || t.percent < tiers[i - 1].percent))) ? { errors: { from: 'Each step needs more copies and at least as much off as the one before, up to 90 percent.' } } : await edit.saveGroup(req, 'bulk_tiers', () => tiers, { label: 'Quantity discounts' });
    } else return res.redirect(303, '/admin/marketing?saved=1');
    return r.errors ? page(res, 'marketing', 'Marketing', { ...(await load.marketing()), errors: r.errors, posted: b, problem: Object.values(r.errors)[0] }, 422) : done(res, '/marketing');
  });
  get('/reviews', 'reviews', 'Reviews', async () => ({ reviews: await admin.listAdminReviews() }));
  post('/reviews', async (req, res) => { if (['reply', 'hide', 'show'].includes(req.body.action)) await edit.answerReview(req, num(req.body.id), req.body); return done(res, '/reviews'); });

  get('/settings', 'settings', 'Settings', load.settings);
  post('/settings', async (req, res) => {
    const group = req.body.group, again = async (errors) => page(res, 'settings', 'Settings', { ...(await load.settings()), errors, posted: req.body, problem: Object.values(errors)[0] }, 422);
    if (group === 'delivery') {
      const d = await admin.readDelivery(req.body); if (d.errors) return again(d.errors);
      await edit.saveGroup(req, 'delivery', async (s, trx) => { await edit.saveRates(req, trx, d.rates); return { ...s, free_from_kobo: d.free_from_kobo, ...(req.body.countries_shown ? { countries: Object.keys(COUNTRIES).filter((c) => c === 'NG' || [req.body.countries ?? []].flat().includes(c)) } : {}) }; }, { label: 'Delivery' }); return done(res, '/settings');
    }
    const g = CORE_SETTINGS.find((x) => x.id === group); if (!g) return res.redirect(303, '/admin/settings');
    const values = {}, errors = {}; for (const f of g.fields) { const p = f.schema.safeParse(req.body[f.name]); if (p.success) values[f.name] = p.data; else errors[f.name] = p.error.issues[0].message; }
    if (Object.keys(errors).length) return again(errors);
    await edit.saveGroup(req, g.group, (s) => ({ ...s, ...values }), { label: g.label }); return done(res, '/settings');
  });
}
