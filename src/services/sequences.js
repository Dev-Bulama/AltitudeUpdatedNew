// Emails after a purchase, and letters. What to send lives in email_steps; each
// planned email is a row in email_queue. Consent is checked when an email is
// planned and again at the moment it is sent.
import { auditTest, listResources, resultValues } from './growth.js';
import { z } from 'zod';
import { db, iso, locked, sqlDate } from '../db/connection.js';
import { EMAIL_TEXTS } from '../data/emails.js';
import { checkTemplate, tagsFor } from '../lib/email-template.js';
import { flag, line } from '../lib/fields.js';
import { money } from '../lib/format.js';
import { digest, newToken } from '../lib/secrets.js';
import { store } from '../lib/store.js';
import { audit } from './audit.js';
import { latestConsents, saveConsent } from './auth.js';
import { getBooksByIds, listTitles } from './catalogue.js';
import { listEntries } from './content.js';

const DAY = 86400_000;
export const TOPICS = { recommendations: 'Books you may like', new_books: 'New books', journal: 'Journal entries' };
/** The Lagos clock time `hour`, `day` days after `from`. Never in the past. */
export function sendTime(from, day, hour) {
  const date = new Date(from.getTime() + 3600_000 + day * DAY).toISOString().slice(0, 10), at = new Date(`${date}T${hour}:00+01:00`);
  return at < from ? (day ? from : new Date(at.getTime() + DAY)) : at;
}
const NARROW = ['book', 'category', 'format', 'any'];
const fits = (s, items) => s.trigger_type === 'any' || items.some((i) => ({ book: String(i.book_id), format: i.type, category: String(store.books.find((b) => b.id === i.book_id)?.category_id) }[s.trigger_type] === s.trigger_value));

/** Plans the emails after a paid order. The most specific sequence wins, and a
 *  new purchase replaces whatever was still planned, so nobody gets two at once. */
export async function enroll(trx, order, items, origin) {
  if (!order.email || !(await latestConsents(order.email, trx)).recommendations) return;
  const sequence = (await trx('email_sequences').where({ is_active: true }).orderBy('id')).sort((a, b) => NARROW.indexOf(a.trigger_type) - NARROW.indexOf(b.trigger_type)).find((s) => fits(s, items)); if (!sequence) return;
  await stopPlanned(order.email, trx);
  const now = new Date(), steps = await trx('email_steps').where({ sequence_id: sequence.id, is_active: true });
  if (steps.length) await trx('email_queue').insert(steps.map((s) => ({ dedupe_key: `step:${s.id}:${order.id}`, kind: 'step', step_id: s.id, order_id: order.id, to_address: order.email, data: JSON.stringify({ origin }), send_at: sqlDate(sendTime(now, s.day, s.hour)), created_at: sqlDate() }))).onConflict('dedupe_key').ignore();
}
/** Drops planned emails about books, for one address or one order. */
export const stopPlanned = (email, trx = db) => trx('email_queue').where({ to_address: email, kind: 'step', status: 'waiting' }).update({ status: 'skipped' });
export const stopForOrder = (order_id, trx = db) => trx('email_queue').where({ order_id, kind: 'step', status: 'waiting' }).update({ status: 'skipped' });

/** Linked by staff, then series, author, category, bought together, bestsellers.
 *  Leaves out what they own, and anything that cannot be bought today. */
async function recommend(email, bought, { newest = false, limit = 3 } = {}) {
  const owned = new Set(await db('order_items as i').join('orders as o', 'o.id', 'i.order_id').where('o.email', email).whereNotNull('o.paid_at').pluck('i.book_id')), start = store.books.filter((b) => bought.includes(b.id));
  const pool = (await listTitles()).filter((b) => !owned.has(b.id) && b.formats.some((f) => f.is_available)), rank = (b) => { const n = store.salesRank.indexOf(b.id); return n < 0 ? 1e6 : n; };
  const same = (b) => start.some((s) => s.category_id === b.category_id);
  if (newest) return pool.sort((a, b) => Number(same(b)) - Number(same(a)) || String(b.published_at).localeCompare(String(a.published_at))).slice(0, limit);
  const together = bought.length ? await db('order_items as a').join('order_items as b', 'a.order_id', 'b.order_id').join('orders as o', 'o.id', 'a.order_id').whereNotNull('o.paid_at').whereIn('a.book_id', bought).whereNotIn('b.book_id', bought).groupBy('b.book_id').orderByRaw('COUNT(*) DESC').limit(20).pluck('b.book_id') : [];
  const tier = (b) => { const row = store.books.find((x) => x.id === b.id); if (start.some((s) => (s.related || []).includes(b.id))) return 0; if (start.some((s) => s.series_id && s.series_id === row.series_id)) return 1; if (start.some((s) => s.authors.some((a) => row.authors.includes(a)))) return 2; if (same(row)) return 3; return together.includes(b.id) ? 4 : 5; };
  return pool.map((b) => [tier(b), b]).sort(([a, x], [b, y]) => a - b || rank(x) - rank(y)).slice(0, limit).map(([, b]) => b);
}

/** What every email that sells needs: counted links and one-click unsubscribe. */
export function letterOptions(origin, token) {
  // Links to the shop go through /c so the report can count them. It only ever
  // leads to a page of this shop.
  const track = ({ html, text, subject }) => { const hop = (path) => `${origin}/c/${token}?to=${encodeURIComponent(path)}`; const base = origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), go = (path) => (path.startsWith('/u/') ? origin + path : hop(path)); return { subject, html: html.replace(new RegExp(`href="${base}(/[^"]*)"`, 'g'), (_, p) => `href="${go(p.replace(/&amp;/g, '&')).replace(/&/g, '&amp;')}"`), text: text.replace(new RegExp(`${base}(/[^\\s]*)`, 'g'), (_, p) => go(p)) }; };
  const stop = `${origin}/u/${token}`; return { origin, isMarketing: true, track, headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}
/** One planned email made ready, or null when it should not go out after all. */
export async function composeStep(row, origin) {
  const step = row.step_id && await db('email_steps').where({ id: row.step_id }).first(), sequence = step?.sequence_id && await db('email_sequences').where({ id: step.sequence_id }).first();
  if (!step || (sequence && (!sequence.is_active || !step.is_active)) || !(await latestConsents(row.to_address))[step.topic]) return null;
  const order = row.order_id && await db('orders').where({ id: row.order_id }).first(); if (order && (['returned', 'cancelled'].includes(order.status) || (Number(order.total_kobo) > 0 && Number(order.refunded_kobo) >= Number(order.total_kobo)))) return null;
  const values = await stepValues(step, { email: row.to_address, order, origin }), needs = (tag) => step.body.includes(`{{${tag}`);
  if ((needs('recommended_books') && !values.books.length) || (needs('new_books') && !values.fresh.length)) return null; // nothing to show is worse than no email
  const token = newToken(); await db('email_queue').where({ id: row.id }).update({ token: digest(token) });
  values.unsubscribe_link = `${origin}/u/${token}`;
  return { step, values, options: letterOptions(origin, token) };
}
async function stepValues(step, { email, order, origin }) {
  const bought = order ? await db('order_items').where({ order_id: order.id }).pluck('book_id') : [], [book] = await getBooksByIds(bought), card = (b) => ({ title: b.title, url: origin + b.url, image: `${b.images.medium.startsWith('http') ? '' : origin}${b.images.medium}`, price: `from ${money(b.from_price_kobo)}` });
  const code = step.coupon_code && store.coupons.find((c) => c.code === step.coupon_code && c.is_active !== false && (!c.ends_at || c.ends_at >= new Date().toISOString().slice(0, 10)))?.code, [entry] = [...(book ? await listEntries({ book_id: book.id, limit: 1 }) : []), ...await listEntries({ limit: 1 })];
  return {
    first_name: (order?.name || (await db('users').where({ email }).first('name'))?.name || '').split(' ')[0], book_title: book?.title || '', order_number: order?.number || '', order_link: `${origin}/track`, review_link: book ? `${origin}${book.url}/review` : `${origin}/shop`, store_name: store.settings.store_name,
    coupon_code: code || '', coupon_note: code ? `Use the code ${code} at checkout if one takes your fancy.` : '', books: (await recommend(email, bought)).map(card), fresh: (await recommend(email, bought, { newest: true })).map(card), entry: entry ? { title: entry.title, url: origin + entry.url } : null,
  };
}
/** Made-up values, for the preview and for a test sent to yourself. */
export async function sampleValues(origin, coupon = '') {
  const books = (await listTitles()).slice(0, 3).map((b) => ({ title: b.title, url: origin + b.url, image: origin + b.images.medium, price: `from ${money(b.from_price_kobo)}` })), [entry] = await listEntries({ limit: 1 }), link = `${origin}/track`;
  return { first_name: 'Ada', book_title: books[0]?.title || 'Your book', order_number: 'AW-10241', order_link: link, review_link: link, download_url: link, unsubscribe_link: `${origin}/unsubscribe`, confirm_link: link, pay_link: link, store_name: store.settings.store_name, coupon_code: coupon, coupon_note: coupon ? `Use the code ${coupon} at checkout if one takes your fancy.` : '', books, fresh: books, entry: entry ? { title: entry.title, url: origin + entry.url } : null, order_items: `${books[0]?.title || 'A book'} (ebook), 1 copy`, order_total: money(650000), order_notes: 'The button works for a limited time. You can ask for a new one from Track an order whenever you like.', update_title: 'On its way', update_text: 'Your parcel has left us.', tracking: 'Example Courier, tracking number 12345', refund_amount: money(650000), refund_note: 'The digital copies from this order are now closed.', gift_from: 'Bola', gift_to: 'Ada', gift_message: '“I thought of you.”', code: 'ABCD-EFGH-JKMN', organisation: 'Example School', quote_note: 'Thank you for asking.', ...resultValues({ origin, key: auditTest().types[0].key }), resource_title: listResources()[0]?.title || 'Free resource', resource_link: link, cart: books.slice(0, 2), cart_link: `${origin}/cart`, join_note: 'You also ticked the box for our emails. Confirm it here and we will start.' };
}

// Clicks, unsubscribing, joining ----------------------------------------------
const byToken = async (token) => (/^[\w-]{43}$/.test(token || '') ? db('email_queue').where({ token: digest(token) }).first() : null);
export async function countClick(token) { const row = await byToken(token); if (row && !row.clicked_at) await db('email_queue').where({ id: row.id }).update({ clicked_at: sqlDate() }); }
export const knowsToken = async (token) => Boolean(await byToken(token));
/** Stops every email about books for the address it was sent to, at once. */
export async function unsubscribe(req, token) {
  const row = await byToken(token); if (!row || !['step', 'reminder'].includes(row.kind)) return false;
  const user = await db('users').where({ email: row.to_address }).first('id'), now = await latestConsents(row.to_address);
  for (const topic of Object.keys(TOPICS)) if (now[topic]) await saveConsent(req, { id: user?.id ?? null, email: row.to_address }, topic, false, 'Unsubscribe link');
  if (row.kind === 'reminder' && now.reminders !== false) await saveConsent(req, { id: user?.id ?? null, email: row.to_address }, 'reminders', false, 'Unsubscribe link');
  await stopPlanned(row.to_address); await db('email_queue').where({ id: row.id }).whereNull('unsubscribed_at').update({ unsubscribed_at: sqlDate() }); return true;
}
/** Someone who followed the link in the confirmation really owns the address. */
export async function confirmJoin(req, token) {
  const row = await byToken(token); if (!row || !['subscribe', 'audit', 'resource'].includes(row.kind) || Date.now() - new Date(iso(row.created_at)) > 7 * DAY) return false;
  const user = await db('users').where({ email: row.to_address }).first('id'), now = await latestConsents(row.to_address);
  for (const topic of ['new_books', 'journal']) if (!now[topic]) await saveConsent(req, { id: user?.id ?? null, email: row.to_address }, topic, true, { audit: 'Altitude Audit', resource: 'Free resource' }[row.kind] || 'Newsletter form');
  return true;
}

// For the admin screens -------------------------------------------------------
const TRIGGERS = () => [['any', 'Any purchase'], ...['physical', 'ebook', 'audiobook', 'complete'].map((t) => [`format:${t}`, `Buying: ${{ physical: 'print', ebook: 'an ebook', audiobook: 'an audiobook', complete: 'a Complete Edition' }[t]}`]), ...store.categories.map((c) => [`category:${c.id}`, `Subject: ${c.name}`]), ...store.books.map((b) => [`book:${b.id}`, `Book: ${b.title}`])];
export const listTriggers = async () => TRIGGERS();
/** Sent, failed, clicked, stopped, and what was bought within 30 days of a click. */
async function report() {
  const rows = await db('email_queue').whereNotNull('step_id').groupBy('step_id').select('step_id', db.raw("SUM(status = 'sent') as sent"), db.raw("SUM(status = 'failed') as failed"), db.raw("SUM(status = 'waiting') as waiting"), db.raw('SUM(clicked_at IS NOT NULL) as clicked'), db.raw('SUM(unsubscribed_at IS NOT NULL) as `left`'));
  // Each order counts once, for the last email clicked before it.
  const [earned] = await db.raw('SELECT step_id, SUM(total) AS revenue_kobo FROM (SELECT CAST(o.total_kobo AS SIGNED) - CAST(o.refunded_kobo AS SIGNED) AS total, (SELECT q.step_id FROM email_queue q WHERE q.to_address = o.email AND q.clicked_at <= o.paid_at AND q.clicked_at >= o.paid_at - INTERVAL 30 DAY ORDER BY q.clicked_at DESC, q.id DESC LIMIT 1) AS step_id FROM orders o WHERE o.paid_at IS NOT NULL) x WHERE step_id IS NOT NULL GROUP BY step_id');
  return (id) => { const r = rows.find((x) => x.step_id === id) || {}; return { ...Object.fromEntries(['sent', 'failed', 'waiting', 'clicked', 'left'].map((k) => [k, Number(r[k] || 0)])), revenue_kobo: Number(earned.find((e) => e.step_id === id)?.revenue_kobo || 0) }; };
}
const shape = (s) => ({ ...s, coupon_code: s.coupon_code || '', is_active: Boolean(s.is_active), sent_at: iso(s.sent_at) });
export async function listSequences() {
  const figures = await report(), steps = (await db('email_steps').orderBy('day').orderBy('id')).map(shape), withFigures = (s) => ({ ...s, ...figures(s.id) });
  const sequences = (await db('email_sequences').orderBy('id')).map((s) => ({ id: s.id, name: s.name, is_active: Boolean(s.is_active), trigger: s.trigger_type === 'any' ? 'any' : `${s.trigger_type}:${s.trigger_value}`, steps: steps.filter((x) => x.sequence_id === s.id).map(withFigures) }));
  return { sequences, letters: steps.filter((s) => !s.sequence_id).map(withFigures).reverse() };
}
export async function getStep(id) {
  const s = await db('email_steps').where({ id }).first(); if (!s) return null;
  const sequence = s.sequence_id ? await db('email_sequences').where({ id: s.sequence_id }).first() : null; return { ...shape(s), sequence, people: sequence ? null : await countList(s.topic) };
}
const listFor = (topic) => db('consents as c').whereIn('c.id', db('consents').where({ topic }).groupBy('email').max('id')).where('c.is_granted', true);
const countList = async (topic) => Number((await listFor(topic).count('* as n').first()).n);

const wrong = (error) => ({ problem: error.issues[0].message });
const Words = { subject: line(200, 'Write a subject.'), preview: line(200), body: z.string().max(20000).transform((v) => v.replace(/\r\n/g, '\n').trim()).refine(Boolean, 'Write a message.') };
const Step = z.object({ ...Words, name: line(120, 'Give this email a name.'), day: z.coerce.number('Enter the number of days.').int('Enter whole days.').min(0, 'Enter zero or more days.').max(365, 'Enter up to 365 days.').default(0), hour: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time.').default('09:00'), coupon_code: z.string().trim().toUpperCase().max(30).default('').transform((v) => v || null).refine((v) => !v || store.coupons.some((c) => c.code === v), 'There is no coupon with that code.'), topic: z.enum(Object.keys(TOPICS)).default('recommendations'), is_active: flag });
const broken = (v, kind) => checkTemplate(`${v.subject}\n${v.preview}\n${v.body}`, tagsFor(kind))[0];
export async function saveStep(req, id, values) {
  const old = await db('email_steps').where({ id }).first(); if (!old) return null; if (!old.sequence_id && old.sent_at) return { problem: 'This letter has been sent, so it cannot change. Copy it to write another.' };
  const p = Step.safeParse(values); if (!p.success) return wrong(p.error); const problem = broken(p.data); if (problem) return { problem };
  const next = old.sequence_id ? { ...p.data, topic: 'recommendations' } : { ...p.data, day: 0, hour: '09:00', is_active: true };
  await db('email_steps').where({ id }).update(next); await audit(req, 'Changed an email', next.name, { before: { subject: old.subject, day: old.day, on: Boolean(old.is_active) }, after: { subject: next.subject, day: next.day, on: next.is_active } }); return { id };
}
export async function addStep(req, sequence_id = null) {
  if (sequence_id && !(await db('email_sequences').where({ id: sequence_id }).first())) return null;
  const last = sequence_id ? (await db('email_steps').where({ sequence_id }).max('day as d').first()).d || 0 : 0;
  const [id] = await db('email_steps').insert({ sequence_id, topic: sequence_id ? 'recommendations' : 'new_books', name: sequence_id ? 'New email' : 'New letter', day: sequence_id ? Math.min(365, last + 7) : 0, body: '', is_active: !sequence_id }); await audit(req, 'Added an email', sequence_id ? 'New email' : 'New letter'); return { id };
}
export async function copyStep(req, id, into) { const s = await db('email_steps').where({ id }).first(); if (!s) return null; const { id: _i, created_at: _c, updated_at: _u, ...rest } = s, [n] = await db('email_steps').insert({ ...rest, sent_at: null, ...(into ? { sequence_id: into } : { name: `${s.name.slice(0, 112)}, copy`, is_active: !s.sequence_id }) }); if (!into) await audit(req, 'Copied an email', s.name); return { id: n }; }
export async function removeStep(req, id) { const s = await db('email_steps').where({ id }).first(); if (!s) return null; await db('email_queue').where({ step_id: id, status: 'waiting' }).update({ status: 'skipped' }); await db('email_steps').where({ id }).del(); await audit(req, 'Deleted an email', s.name, { before: { subject: s.subject } }); return {}; }
/** Queues a letter once for everyone who agreed to its list. */
export async function sendLetter(req, id, origin) {
  const s = await db('email_steps').where({ id }).whereNull('sequence_id').first(); if (!s) return null; const problem = !s.subject || !s.body ? 'Write and save the letter first.' : broken(s); if (problem) return { problem };
  if (!(await countList(s.topic))) return { problem: 'Nobody is on this list yet.' };
  return locked(async (trx) => {
    if (!(await trx('email_steps').where({ id }).whereNull('sent_at').update({ sent_at: sqlDate() }))) return { problem: 'This letter has already been sent.' };
    const now = sqlDate(), [r] = await trx.raw("INSERT IGNORE INTO email_queue (dedupe_key, kind, step_id, to_address, data, send_at, created_at) SELECT CONCAT('letter:', ?, ':', SHA2(c.email, 256)), 'step', ?, c.email, ?, ?, ? FROM consents c WHERE c.id IN (SELECT m.id FROM (SELECT MAX(id) AS id FROM consents WHERE topic = ? GROUP BY email) m) AND c.is_granted = 1", [id, id, JSON.stringify({ origin }), now, now, s.topic]);
    await audit(req, 'Sent a letter', s.name, { after: { people: r.affectedRows }, trx }); return { people: r.affectedRows };
  });
}
export async function saveSequence(req, id, values) {
  const old = id ? await db('email_sequences').where({ id }).first() : {}; if (!old) return null;
  const p = z.object({ name: line(120, 'Give the sequence a name.'), trigger: z.string().refine((v) => TRIGGERS().some(([k]) => k === v), 'Choose what starts it.'), is_active: flag }).safeParse(values); if (!p.success) return wrong(p.error);
  const [trigger_type, trigger_value = ''] = p.data.trigger.split(':'), row = { name: p.data.name, trigger_type, trigger_value, is_active: p.data.is_active };
  const [made] = id ? [id] : await db('email_sequences').insert(row); if (id) await db('email_sequences').where({ id }).update(row);
  await audit(req, id ? 'Changed an email sequence' : 'Added an email sequence', row.name, { before: id ? { name: old.name, on: Boolean(old.is_active) } : undefined, after: { name: row.name, on: row.is_active } }); return { id: made };
}
export async function copySequence(req, id) { const s = await db('email_sequences').where({ id }).first(); if (!s) return null; const [n] = await db('email_sequences').insert({ name: `${s.name.slice(0, 112)}, copy`, trigger_type: s.trigger_type, trigger_value: s.trigger_value, is_active: false }); for (const step of await db('email_steps').where({ sequence_id: id }).pluck('id')) await copyStep(req, step, n); await audit(req, 'Copied an email sequence', s.name); return { id: n }; }
export async function removeSequence(req, id) { const s = await db('email_sequences').where({ id }).first(); if (!s) return null; await db('email_queue').whereIn('step_id', db('email_steps').where({ sequence_id: id }).select('id')).where({ status: 'waiting' }).update({ status: 'skipped' }); await db('email_sequences').where({ id }).del(); await audit(req, 'Deleted an email sequence', s.name); return {}; }

// Emails about orders ---------------------------------------------------------
/** The words to send. One that no longer works gives way to the original. */
export async function textFor(kind) { const mine = await db('email_texts').where({ kind }).first(); return mine && !broken(mine, kind) ? mine : EMAIL_TEXTS[kind]; }
export const listTexts = async () => { const changed = db ? await db('email_texts').pluck('kind') : []; return Object.entries(EMAIL_TEXTS).map(([kind, t]) => ({ kind, name: t.name, when: t.when, is_changed: changed.includes(kind) })); };
export async function getText(kind) { if (!Object.hasOwn(EMAIL_TEXTS, kind)) return null; const mine = db && await db('email_texts').where({ kind }).first(), { name, when, subject, preview, body } = EMAIL_TEXTS[kind]; return { kind, name, when, subject, preview, body, ...(mine ? { subject: mine.subject, preview: mine.preview, body: mine.body } : {}), is_changed: Boolean(mine) }; }
export async function saveText(req, kind, values) {
  if (!Object.hasOwn(EMAIL_TEXTS, kind)) return null; const p = z.object(Words).safeParse(values); if (!p.success) return wrong(p.error);
  const must = { order: 'download_link', links: 'download_link', gift: 'code', code: 'code', quote: 'pay_link', subscribe: 'confirm_link', audit: 'result_link', resource: 'resource_link' }[kind], problem = broken(p.data, kind) || (must && !p.data.body.includes(`{{${must}`) ? `This email must contain {{${must}}}, or it does not do its job.` : ''); if (problem) return { problem };
  await db('email_texts').insert({ kind, ...p.data }).onConflict('kind').merge(); await audit(req, 'Changed an email', EMAIL_TEXTS[kind].name, { after: { subject: p.data.subject } }); return {};
}
export async function resetText(req, kind) { if (!Object.hasOwn(EMAIL_TEXTS, kind)) return null; await db('email_texts').where({ kind }).del(); await audit(req, 'Put back the original email', EMAIL_TEXTS[kind].name); return {}; }
