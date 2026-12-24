import express, { Router } from 'express';
import { z } from 'zod';
import { readCookie, writeCookie } from '../lib/cookies.js';
import { checkTemplate, MERGE_TAGS, renderEmail } from '../lib/email-template.js';
import { form, sameOrigin } from '../lib/forms.js';
import { ADMIN_MENU, can, PERMISSIONS, permissionFor, permissionToPost, ROLE_PERMISSIONS, ROLES } from '../lib/permissions.js';
import { blankProps, SECTION_TYPES, Sections } from '../lib/sections.js';
import * as admin from '../services/admin.js';
import { getBooksByIds, listCollections, listTitles } from '../services/catalogue.js';
import { attachData } from '../services/content.js';
import { adminPayments } from './admin-payments.js';

export const adminRouter = Router();
const str = (v, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Phase 1: no accounts, so the role comes from a chooser and every row is demo
// data. Phase 2 takes the role from the signed-in session instead.
adminRouter.use('/admin', (req, res, next) => {
  const saved = readCookie(req, 'admin_role'), role = Object.hasOwn(ROLES, saved?.role || '') && saved.role !== 'customer' ? saved.role : 'super_admin';
  // Express matches addresses loosely (case, trailing slash), so compare a tidied one.
  let path; try { path = `/admin${decodeURIComponent(req.path)}`.toLowerCase().replace(/\/+/g, '/').replace(/\/$/, ''); } catch { return next('router'); }
  const needed = permissionFor(path);
  Object.assign(res.locals, { layout: 'admin', role, roles: ROLES, allowed: (p) => can(role, p), adminMenu: ADMIN_MENU.filter(([, , p]) => can(role, p)), saved: req.query.saved === '1' });
  if (path === '/admin/role') return next();
  if (!needed) return next('router');
  if (path === '/admin' && !can(role, needed)) return res.redirect(303, res.locals.adminMenu[0][1]);
  if (needed && !can(role, needed)) return res.status(403).page('pages/admin/refused', { title: 'Not open to you', layout: 'admin', needed: PERMISSIONS[needed] });
  return next();
});
const requires = (permission) => (req, res, next) => (res.locals.allowed(permission) ? next() : res.status(403).page('pages/admin/refused', { title: 'Not open to you', layout: 'admin', needed: PERMISSIONS[permission] }));
const get = (path, view, title, load = async () => ({})) => adminRouter.get(`/admin${path}`, async (req, res, next) => {
  const data = await load(req, res);
  return data === null ? next() : res.page(`pages/admin/${view}`, { title: typeof title === 'function' ? title(data) : title, layout: 'admin', noindex: true, ...data });
});
adminRouter.post('/admin/role', form, (req, res) => { if (Object.hasOwn(ROLE_PERMISSIONS, req.body.role || '')) writeCookie(res, 'admin_role', { role: req.body.role }, 86400); res.redirect(303, '/admin'); });
adminRouter.use(adminPayments);

get('', 'dashboard', 'Dashboard', async () => admin.getDashboard());
get('/orders', 'orders', 'Orders', async (req) => { const filters = { q: str(req.query.q), status: str(req.query.status, 20) }; return { filters, orders: await admin.listAdminOrders(filters) }; });
get('/orders/:number', 'order', (d) => `Order ${d.order.number}`, async (req) => { const order = await admin.getAdminOrder(req.params.number); return order && { order }; });
adminRouter.get('/admin/orders/:number/:kind', async (req, res, next) => {
  const order = await admin.getAdminOrder(req.params.number), kind = { 'packing-slip': 'Packing slip', invoice: 'Invoice' }[req.params.kind];
  return order && kind && (order.delivery || req.params.kind === 'invoice') ? res.page('pages/admin/print', { title: `${kind} ${order.number}`, layout: 'print', kind, order }) : next();
});
get('/customers', 'customers', 'Customers', async (req) => ({ q: str(req.query.q), customers: await admin.listCustomers(str(req.query.q)) }));
get('/customers/:id', 'customer', (d) => d.person.name, async (req) => { const person = await admin.getCustomer(Number(req.params.id)); return person && { person }; });
get('/books', 'books', 'Books', async (req) => ({ q: str(req.query.q), books: await admin.listAdminBooks(str(req.query.q)), taxonomy: await admin.getTaxonomy() }));
get('/books/:id', 'book', (d) => d.book?.title || 'Add a book', async (req) => { const book = req.params.id === 'new' ? undefined : await admin.getAdminBook(Number(req.params.id)); return book === null ? null : { book, taxonomy: await admin.getTaxonomy(), titles: await listTitles() }; });
get('/journal', 'journal', 'Journal', async () => ({ entries: await admin.listAdminEntries() }));
get('/journal/:id', 'entry', (d) => d.entry?.title || 'Write an entry', async (req) => { const entry = req.params.id === 'new' ? undefined : (await admin.listAdminEntries()).find((e) => e.id === Number(req.params.id)) || null; return entry === null ? null : { entry, titles: await listTitles(), taxonomy: await admin.getTaxonomy(), media: await admin.listMedia() }; });
get('/pages', 'pages', 'Pages', async () => ({ pages: await admin.listPages() }));
get('/pages/:id', 'builder', (d) => `Edit ${d.page.title}`, async (req) => {
  const page = req.params.id === 'new' ? { id: 'new', title: 'New page', slug: 'new-page', status: 'draft', seo: { title: 'New page', description: '' }, sections: [{ id: 's1', type: 'page_header', is_hidden: false, props: blankProps('page_header') }] } : await admin.getAdminPage(Number(req.params.id));
  if (!page) return null;
  const taxonomy = await admin.getTaxonomy();
  return { page, builder: { sections: page.sections, types: SECTION_TYPES, blanks: Object.fromEntries(Object.keys(SECTION_TYPES).map((t) => [t, blankProps(t)])), choices: { books: (await listTitles()).map((b) => [b.id, b.title]), authors: taxonomy.authors.map((a) => [a.id, a.name]), collections: (await listCollections()).map((c) => [c.id, c.name || c.title]), reviews: (await admin.listAdminReviews()).map((r) => [r.id, `${r.book.title}: ${r.body.slice(0, 40)}`]), images: (await admin.listMedia()).map((m) => [m.base, m.name]) } } };
});
// Draws unsaved sections exactly as the site would, for the preview frame.
adminRouter.post('/admin/pages/preview', express.json({ limit: '200kb' }), async (req, res) => {
  if (!sameOrigin(req)) return res.status(403).type('text').send('Refused');
  const parsed = Sections.safeParse(req.body?.sections);
  if (!parsed.success) { const i = parsed.error.issues[0]; return res.status(422).json({ section: i.path[0] ?? 0, message: i.message }); }
  return res.page('pages/page', { layout: 'main', title: 'Preview', noindex: true, values: {}, errors: {}, sent: false, page: { sections: await attachData(parsed.data) } });
});
get('/media', 'media', 'Media', async () => ({ media: await admin.listMedia() }));
get('/emails', 'emails', 'Emails', async () => admin.getEmails());
get('/emails/:id', 'email', (d) => d.step.name, async (req) => { const step = await admin.getEmailStep(Number(req.params.id)); return step && { step, tags: MERGE_TAGS }; });
const Email = z.object({ subject: z.string().max(200), preview: z.string().max(200).default(''), body: z.string().max(20000), is_marketing: z.boolean() });
adminRouter.post('/admin/emails/preview', express.json({ limit: '60kb' }), async (req, res) => {
  const parsed = Email.safeParse(req.body);
  if (!sameOrigin(req) || !parsed.success) return res.status(422).json({ problems: ['Something in this email is too long.'] });
  const { origin, money } = res.locals, books = await getBooksByIds([13, 5, 1]);
  const mail = renderEmail(parsed.data, { first_name: 'Demo', book_title: 'Salt Roads North', order_number: 'AW-10241', order_link: `${origin}/track`, download_url: `${origin}/track`, unsubscribe_link: `${origin}/unsubscribe`, books: books.map((b) => ({ title: b.title, url: origin + b.url, image: origin + b.images.medium, price: `from ${money(b.from_price_kobo)}` })) }, { origin, isMarketing: parsed.data.is_marketing });
  return res.json({ ...mail, problems: checkTemplate(`${parsed.data.subject}${parsed.data.preview}${parsed.data.body}`) });
});
get('/marketing', 'marketing', 'Marketing', async () => admin.getMarketing());
get('/reviews', 'reviews', 'Reviews', async () => ({ reviews: await admin.listAdminReviews() }));
get('/scripts', 'scripts', 'Chatbot and scripts', async () => ({ scripts: await admin.getScripts() }));
get('/users', 'users', 'Users and roles', async () => ({ staff: await admin.listStaff(), permissions: PERMISSIONS, rolePermissions: ROLE_PERMISSIONS }));
const auditFilters = (q) => ({ user: str(q.user), role: Object.hasOwn(ROLES, str(q.role)) ? q.role : '', action: str(q.action), from: /^\d{4}-\d\d-\d\d$/.test(q.from) ? q.from : '', to: /^\d{4}-\d\d-\d\d$/.test(q.to) ? q.to : '' });
get('/audit', 'audit', 'Audit', async (req) => { const filters = auditFilters(req.query); return { filters, logs: await admin.listAudit(filters), actions: await admin.listAuditActions(), exportUrl: `/admin/audit/export.csv?${new URLSearchParams(filters)}` }; });
// A leading = + - or @ would run as a formula in a spreadsheet.
const csv = (v) => { const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
adminRouter.get('/admin/audit/export.csv', requires('audit.export'), async (req, res) => {
  const cols = ['created_at', 'actor', 'role', 'action', 'item', 'before', 'after', 'ip', 'device'], rows = await admin.listAudit(auditFilters(req.query));
  res.attachment('audit.csv').type('text/csv').send(`\ufeff${[cols.join(','), ...rows.map((r) => cols.map((c) => csv(r[c])).join(','))].join('\r\n')}`);
});
get('/settings', 'settings', 'Settings', async () => ({ delivery: await admin.getDelivery() }));

// Writing starts in Phase 2 and 3. Until then every form says so.
adminRouter.post('/admin/*path', express.urlencoded({ extended: false, limit: '200kb', parameterLimit: 500 }), (req, res) => {
  if (!sameOrigin(req)) return res.status(403).type('text').send('Refused');
  if (!res.locals.allowed(permissionToPost(req.path.toLowerCase(), req.body))) return res.status(403).page('pages/admin/refused', { title: 'Not open to you', layout: 'admin', needed: 'That change' });
  return res.redirect(303, `${req.path}?saved=1`);
});
