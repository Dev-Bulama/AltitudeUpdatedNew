import express, { Router } from 'express';
import { z } from 'zod';
import { readCookie, writeCookie } from '../lib/cookies.js';
import { checkTemplate, REMINDER_WHY, renderEmail, tagsFor } from '../lib/email-template.js';
import { settingOf } from '../lib/settings.js';
import { form, sameOrigin } from '../lib/forms.js';
import { ADMIN_MENU, can, PERMISSIONS, permissionFor, permissionToPost, ROLE_PERMISSIONS, ROLES } from '../lib/permissions.js';
import * as admin from '../services/admin.js';
import { db } from '../db/connection.js';
import { audit } from '../services/audit.js';
import * as auth from '../services/auth.js';
import * as sell from '../services/commerce.js';
import { canSend, sendNow } from '../services/mail.js';
import { sendSoon } from '../services/outbox.js';
import * as mails from '../services/sequences.js';
import { changeScript } from '../services/scripts.js';
import { listLeads, SOURCES } from '../services/growth.js';
import { runChecks } from '../services/checks.js';
import { contentRoutes } from './admin-content.js';
import { adminPayments } from './admin-payments.js';

const { isStaff } = auth;

export const adminRouter = Router();
const DONE = { letter: 'The letter is on its way. A large list goes out over several hours.', retried: 'Trying it again now.', done: 'Saved.', resent: 'New links are on their way to the customer.', refunded: 'Refund sent. The customer gets an email.', quoted: 'The price and payment link are on their way.', signout: 'Signed out everywhere.', close: 'Account closed.', reopen: 'Account reopened.', role: 'Role changed. They need to sign in again.', 'two-step': 'Two-step sign-in is off for this person.', invited: 'Invitation sent.', saved: 'Saved. The site shows it now.', added: 'Added. Fill in the rest here.', deleted: 'Deleted.', imported: 'Import finished. New books are drafts.', draft: 'Draft saved. Visitors still see the published page.', published: 'Published. The site shows it now.', scheduled: 'Scheduled. It goes live by itself.', hidden: 'Hidden from visitors.', restored: 'The older version is back as a draft. Publish it to make it live.' };
const str = (v, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// The role comes from the signed-in person. With no database there are no
// accounts: a chooser sets the role and every row is example data.
adminRouter.use('/admin', (req, res, next) => {
  const viewer = res.locals.viewer, saved = readCookie(req, 'admin_role');
  if (db && !viewer) return res.redirect(303, `/sign-in?next=${encodeURIComponent(req.method === 'GET' ? `/admin${req.path === '/' ? '' : req.path}` : '/admin')}`);
  if (db && !isStaff(viewer)) return next('router'); // customers are not told it exists
  const role = db ? viewer.role : Object.hasOwn(ROLES, saved?.role || '') && saved.role !== 'customer' ? saved.role : 'super_admin';
  // Express matches addresses loosely (case, trailing slash), so compare a tidied one.
  let path; try { path = `/admin${decodeURIComponent(req.path)}`.toLowerCase().replace(/\/+/g, '/').replace(/\/$/, ''); } catch { return next('router'); }
  const needed = permissionFor(path);
  Object.assign(res.locals, { layout: 'admin', role, roles: ROLES, allowed: (p) => can(role, p), adminMenu: ADMIN_MENU.filter(([, , p]) => can(role, p)), saved: req.query.saved === '1', did: Object.hasOwn(DONE, String(req.query.did)) ? DONE[req.query.did] : '' });
  if (path === '/admin/role') return db ? next('router') : next();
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
get('/checks', 'checks', 'Launch checks', (req) => runChecks(req));
get('/orders', 'orders', 'Orders', async (req) => { const filters = { q: str(req.query.q), status: str(req.query.status, 20) }, orders = await admin.listAdminOrders({ ...filters, before: Number(req.query.before) || null }); return { filters, orders, more: db && orders.length === admin.ORDERS_PER_PAGE ? new URLSearchParams({ ...filters, before: orders.at(-1).id }) : '' }; });
get('/orders/:number', 'order', (d) => `Order ${d.order.number}`, async (req) => { const order = await admin.getAdminOrder(req.params.number); return order && { order, problem: '', posted: {} }; });
get('/quotes/:id', 'quote', (d) => `Quote for ${d.quote.organisation}`, async (req) => { const quote = await admin.getQuote(Number(req.params.id) || 0); return quote && { quote, problem: '', posted: {} }; });
adminRouter.get('/admin/orders/:number/:kind', async (req, res, next) => {
  const order = await admin.getAdminOrder(req.params.number), kind = { 'packing-slip': 'Packing slip', invoice: 'Invoice' }[req.params.kind];
  return order && kind && (order.delivery || req.params.kind === 'invoice') ? res.page('pages/admin/print', { title: `${kind} ${order.number}`, layout: 'print', kind, order, taxId: settingOf(await admin.getGroups(), 'tax_id') }) : next();
});
get('/customers', 'customers', 'Customers', async (req) => { const q = str(req.query.q), customers = await admin.listCustomers(q, Number(req.query.before) || null); return { q, customers, more: db && customers.length === admin.PER_PAGE ? new URLSearchParams({ q, before: customers.at(-1).id }) : '' }; });
get('/customers/:id', 'customer', (d) => d.person.name, async (req) => { const person = await admin.getCustomer(Number(req.params.id)); return person && { person }; });
get('/emails', 'emails', 'Emails', async () => ({ ...(await admin.getEmails()), problem: '' }));
// One screen edits all three: an order email (kind), a sequence step, a letter.
const editor = async (kind, id) => { const step = kind ? await mails.getText(kind) : await admin.getEmailStep(id); return step && { step, tags: tagsFor(kind), triggers: null, topics: mails.TOPICS, canSend: canSend(), posted: null, problem: '' }; };
get('/emails/texts/:kind', 'email', (d) => d.step.name, async (req) => editor(req.params.kind));
get('/emails/:id', 'email', (d) => d.step.name, async (req) => editor(null, Number(req.params.id) || 0));
const Email = z.object({ subject: z.string().max(200), preview: z.string().max(200).default(''), body: z.string().max(20000), is_marketing: z.boolean(), coupon: z.string().max(30).default(''), kind: z.string().max(20).default('') });
adminRouter.post('/admin/emails/preview', express.json({ limit: '60kb' }), async (req, res) => {
  const parsed = Email.safeParse(req.body);
  if (!sameOrigin(req) || !parsed.success) return res.status(422).json({ problems: ['Something in this email is too long.'] });
  const { origin } = res.locals, d = parsed.data, mail = renderEmail(d, { ...await mails.sampleValues(origin, d.coupon.trim().toUpperCase()), ...(d.kind === 'reminder' ? { why: REMINDER_WHY } : {}) }, { origin, isMarketing: d.is_marketing });
  return res.json({ ...mail, problems: checkTemplate(`${d.subject}${d.preview}${d.body}`, tagsFor(d.kind)) });
});
get('/scripts', 'scripts', 'Chatbot and scripts', async () => ({ scripts: await admin.getScripts(), errors: {}, posted: null }));
get('/users', 'users', 'Users and roles', async () => ({ staff: await admin.listStaff(), permissions: PERMISSIONS, rolePermissions: ROLE_PERMISSIONS }));
const auditFilters = (q) => ({ user: str(q.user), role: Object.hasOwn(ROLES, str(q.role)) ? q.role : '', action: str(q.action), from: /^\d{4}-\d\d-\d\d$/.test(q.from) ? q.from : '', to: /^\d{4}-\d\d-\d\d$/.test(q.to) ? q.to : '' });
get('/audit', 'audit', 'Activity log', async (req) => { const filters = auditFilters(req.query), logs = await admin.listAudit({ ...filters, before_id: Number(req.query.before) || null }); return { filters, logs, more: db && logs.length === 100 ? new URLSearchParams({ ...filters, before: logs.at(-1).id }) : '', actions: await admin.listAuditActions(), exportUrl: `/admin/audit/export.csv?${new URLSearchParams(filters)}` }; });
// A leading = + - or @ would run as a formula in a spreadsheet.
const csv = (v) => { const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
adminRouter.get('/admin/audit/export.csv', requires('audit.export'), async (req, res) => {
  const cols = ['created_at', 'actor', 'role', 'action', 'item', 'before', 'after', 'ip', 'device'], filters = auditFilters(req.query);
  await audit(req, 'Exported audit log', Object.values(filters).filter(Boolean).join(', '));
  res.attachment('audit.csv').type('text/csv'); res.write(`\ufeff${cols.join(',')}`);
  for (let before_id = null; ;) { // in pieces, so a long history never fills the memory
    const rows = await admin.listAudit({ ...filters, before_id, limit: 1000 });
    if (rows.length) res.write(`\r\n${rows.map((r) => cols.map((c) => csv(r[c])).join(',')).join('\r\n')}`);
    if (!db || rows.length < 1000) break; before_id = rows.at(-1).id;
  }
  res.end();
});

adminRouter.get('/admin/signups/export.csv', async (req, res) => {
  const cols = ['created_at', 'source', 'item', 'name', 'email', 'wants_letters'], source = Object.hasOwn(SOURCES, str(req.query.source)) ? req.query.source : ''; await audit(req, 'Exported sign-ups', source);
  res.attachment('sign-ups.csv').type('text/csv'); res.write(`\ufeff${cols.join(',')}`);
  for (let before = null; ;) { const rows = await listLeads({ source, before, limit: 1000 }); if (rows.length) res.write(`\r\n${rows.map((r) => cols.map((c) => csv(r[c])).join(',')).join('\r\n')}`); if (!db || rows.length < 1000) break; before = rows.at(-1).id; }
  res.end();
});

const body = express.urlencoded({ extended: false, limit: '3mb', parameterLimit: 2000 });
/** Every admin change passes here: from our own page, by someone allowed to. */
const change = [body, (req, res, next) => {
  if (!sameOrigin(req)) return res.status(403).type('text').send('That page was too old. Go back, reload it and try again.');
  return res.locals.allowed(permissionToPost(req.path.toLowerCase(), req.body)) ? next() : res.status(403).page('pages/admin/refused', { title: 'Not open to you', layout: 'admin', needed: 'That change' });
}];
contentRoutes(adminRouter, get, change);
if (db) {
  adminRouter.post('/admin/orders/:number', change, async (req, res, next) => {
    const order = await admin.getAdminOrder(req.params.number), b = req.body, origin = res.locals.origin; if (!order) return next();
    const run = {
      delivery: () => sell.changeDelivery(req, order.number, { status: str(b.status, 20), courier: str(b.courier, 80), tracking_number: str(b.tracking_number, 80), tell: b.tell === '1', restock: b.restock === '1', origin }),
      resend: async () => (order.has_digital && order.email && !order.is_closed ? sell.emailLinks(order, origin, req) : { problem: 'There is nothing digital to send in this order.' }),
      note: async () => (str(b.note, 1000) ? sell.addStaffNote(req, order, str(b.note, 1000)) : { problem: 'Write the note first.' }),
      refund: () => sell.refundOrder(req, order.number, { amount: b.amount, reason: str(b.reason, 300), origin }),
      sorted: () => sell.clearProblem(req, order),
    };
    if (!Object.hasOwn(run, b.action || '')) return next();
    const r = await run[b.action](); if (r?.problem) return res.status(422).page('pages/admin/order', { title: `Order ${order.number}`, layout: 'admin', order: await admin.getAdminOrder(order.number), problem: r.problem, posted: b });
    return res.redirect(303, `/admin/orders/${order.number}?did=${{ resend: 'resent', refund: 'refunded' }[b.action] || 'done'}`);
  });
  adminRouter.post('/admin/emails', change, async (req, res) => {
    const b = req.body, id = Number(b.id) || 0, run = { sequence: () => mails.saveSequence(req, id, b), copy: () => mails.copySequence(req, id), remove: () => mails.removeSequence(req, id), step: () => mails.addStep(req, id), letter: () => mails.addStep(req), retry: () => admin.retryEmail(req, id) };
    const r = Object.hasOwn(run, b.action || '') && await run[b.action](); if (!r) return res.redirect(303, '/admin/emails');
    if (b.action === 'retry') sendSoon();
    if (r.problem) return res.status(422).page('pages/admin/emails', { title: 'Emails', layout: 'admin', ...(await admin.getEmails()), problem: r.problem });
    return res.redirect(303, ['step', 'letter'].includes(b.action) ? `/admin/emails/${r.id}` : `/admin/emails?did=${b.action === 'retry' ? 'retried' : 'done'}`);
  });
  const mailPost = (path, run) => adminRouter.post(path, change, async (req, res, next) => {
    const kind = req.params.kind, id = Number(req.params.id) || 0, here = kind ? `/admin/emails/texts/${kind}` : `/admin/emails/${id}`, data = await editor(kind, id); if (!data) return next();
    const show = (problem) => res.status(422).page('pages/admin/email', { title: data.step.name, layout: 'admin', ...data, posted: req.body, problem });
    if (req.body.action === 'test') {
      const d = Email.safeParse({ ...req.body, is_marketing: !kind || kind === 'reminder' }), bad = d.success ? checkTemplate(`${d.data.subject}${d.data.preview}${d.data.body}`, tagsFor(kind))[0] : 'Something in this email is too long.'; if (bad) return show(bad);
      if (!canSend()) return show('Add your mailbox to the hosting settings first. The shop cannot send email yet.');
      const { origin, viewer } = res.locals; return (await sendNow(viewer.email, { ...d.data, subject: `Test: ${d.data.subject}` }, { ...await mails.sampleValues(origin, str(req.body.coupon_code, 30).toUpperCase()), ...(kind === 'reminder' ? { why: REMINDER_WHY } : {}) }, { origin, isMarketing: d.data.is_marketing })) ? res.page('pages/admin/email', { title: data.step.name, layout: 'admin', ...data, posted: req.body, tested: viewer.email }) : show('The mail server did not take the test. Check the mailbox settings.');
    }
    const r = await run(req, res, { kind, id }); if (!r) return next(); if (r.problem) return show(r.problem);
    if (r.people !== undefined) sendSoon();
    return res.redirect(303, r.go || `${here}?did=${r.people !== undefined ? 'letter' : 'done'}`);
  });
  mailPost('/admin/emails/texts/:kind', (req, res, { kind }) => (req.body.action === 'reset' ? mails.resetText(req, kind) : mails.saveText(req, kind, req.body)));
  mailPost('/admin/emails/:id', async (req, res, { id }) => {
    const { action } = req.body; if (action === 'copy') { const r = await mails.copyStep(req, id); return r && { go: `/admin/emails/${r.id}` }; }
    if (action === 'remove') { const r = await mails.removeStep(req, id); return r && { go: '/admin/emails?did=done' }; }
    const saved = await mails.saveStep(req, id, req.body); return !saved || saved.problem || action !== 'send' ? saved : mails.sendLetter(req, id, res.locals.origin);
  });
  adminRouter.post('/admin/scripts', change, async (req, res) => {
    const r = await changeScript(req, req.body); if (!r?.errors) return res.redirect(303, `/admin/scripts${r ? '?did=done' : ''}`);
    const { current: _current, ...posted } = req.body; return res.status(422).page('pages/admin/scripts', { title: 'Chatbot and scripts', layout: 'admin', scripts: await admin.getScripts(), errors: r.errors, posted });
  });
  adminRouter.post('/admin/quotes/:id', change, async (req, res, next) => {
    const id = Number(req.params.id) || 0, r = await sell.answerQuote(req, id, { total: req.body.total, delivery: str(req.body.delivery), note: str(req.body.note, 400), action: req.body.action, origin: res.locals.origin }); if (!r) return next();
    if (r.problem) { const quote = await admin.getQuote(id); return res.status(422).page('pages/admin/quote', { title: quote.organisation, layout: 'admin', quote, problem: r.problem, posted: req.body }); }
    return res.redirect(303, `/admin/quotes/${id}?did=${r.number ? 'quoted' : 'done'}`);
  });
  adminRouter.post('/admin/users', change, async (req, res) => {
    const parsed = z.object({ email: z.email().max(254), name: z.string().trim().max(80).default(''), role: z.enum(['support', 'manager', 'admin', 'super_admin']) }).safeParse(req.body);
    const show = async (data) => res.page('pages/admin/users', { title: 'Users and roles', layout: 'admin', staff: await admin.listStaff(), permissions: PERMISSIONS, rolePermissions: ROLE_PERMISSIONS, ...data });
    if (!parsed.success) return show({ problem: 'Enter an email address like name@example.com, and choose a role.' });
    const old = await auth.findUser({ email: auth.cleanEmail(parsed.data.email) }), no = old && await auth.refuseChange(res.locals.viewer, old, parsed.data.role);
    if (no) return show({ problem: no });
    const { link, sent } = await auth.grantRole(req, parsed.data, res.locals.origin);
    return sent ? res.redirect(303, '/admin/users?did=invited') : show({ link, problem: canSend() ? 'The invitation email could not be sent.' : '' });
  });
  adminRouter.post('/admin/customers/:id', change, async (req, res, next) => {
    const target = await auth.findUser({ id: Number(req.params.id) || 0 }), { action } = req.body; if (!target) return next();
    const role = action === 'role' ? req.body.role : action === 'close' ? 'customer' : target.role;
    const no = !Object.hasOwn(ROLES, role || '') ? 'Choose a role.' : await auth.refuseChange(res.locals.viewer, target, role);
    if (no) { const person = await admin.getCustomer(target.id); return res.status(422).page('pages/admin/customer', { title: person.name, layout: 'admin', person, problem: no }); }
    const run = { signout: async () => { await auth.endSessions(target.id); await audit(req, 'Signed out everywhere', target.email); }, close: () => auth.setStatus(req, target, 'closed'), reopen: () => auth.setStatus(req, target, 'active'), role: () => auth.changeRole(req, target, role), 'two-step': () => auth.disableTwoFactor(req, res.locals.viewer, target) };
    if (!Object.hasOwn(run, action || '')) return next();
    await run[action](); return res.redirect(303, `/admin/customers/${target.id}?did=${action}`);
  });
}
// Not connected yet: say so, and save nothing.
adminRouter.post('/admin/*path', change, (req, res) => res.redirect(303, `${req.path}?saved=1`));
