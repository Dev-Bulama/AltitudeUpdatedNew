// The Altitude Audit, the free downloads, and the people who used them.
import path from 'node:path';
import { z } from 'zod';
import { auditTest as original } from '../data/site-content.js';
import { db, iso, json, sqlDate } from '../db/connection.js';
import { flag, line, picture, slug, slugify } from '../lib/fields.js';
import { fieldErrors } from '../lib/forms.js';
import { digest, newToken } from '../lib/secrets.js';
import { refresh, store } from '../lib/store.js';
import { audit, changes } from './audit.js';
import { getBooksByIds } from './catalogue.js';
import * as storage from './storage.js';

// The audit -------------------------------------------------------------------
export const auditTest = () => store.groups.audit_test || original;
export const typeSlug = (t) => slugify(t.title);
export const TOP = 3; // the strongest answer
export const countQuestions = (test = auditTest()) => test.types.reduce((n, t) => n + t.questions.length, 0);
/** Reads the answers of a posted form. `missing` names the first gap. */
export function readAnswers(body, test = auditTest()) {
  const answers = {}; let missing = null;
  for (const t of test.types) answers[t.key] = t.questions.map((_, i) => { const v = body[`a-${t.key}-${i}`]; if (/^[0-3]$/.test(v)) return Number(v); missing ??= `a-${t.key}-${i}`; return null; });
  return { answers, missing };
}
/** Points in each part, as a share of the most it could have. The highest is
 *  the result, and the earlier part wins a tie. */
export function scoreAnswers(answers, test = auditTest()) {
  const scores = test.types.map((t) => ({ key: t.key, name: t.name, percent: Math.round((answers[t.key].reduce((n, x) => n + x, 0) / (t.questions.length * TOP)) * 100) }));
  return { scores, type: test.types.find((t) => t.key === scores.reduce((best, s) => (s.percent > best.percent ? s : best)).key) };
}
export async function getResult(name) {
  const type = auditTest().types.find((t) => typeSlug(t) === name); if (!type) return null;
  return { ...type, slug: name, books: await getBooksByIds(type.book_ids || []), resources: listResources().filter((r) => type.resources?.includes(r.slug)) };
}
/** What the merge tags in the result email stand for. */
export function resultValues({ origin, key }) {
  const t = auditTest().types.find((x) => x.key === key) || auditTest().types[0];
  return { result_title: t.title, result_enemy: t.enemy, result_intro: t.intro.join(' '), result_plan: t.plan, result_mission: t.mission, result_rule: t.rule, result_days: t.days.map((d, i) => `Day ${i + 1}: ${d}`).join('\n'), result_proof: t.proof, result_link: `${origin}/audit/results/${typeSlug(t)}` };
}

const many = (max, message) => z.string().max(20000).default('').transform((v) => v.split(/\r?\n/).map((x) => x.trim().slice(0, 1000)).filter(Boolean).slice(0, max)).refine((v) => v.length, message);
const chosen = z.union([z.string(), z.array(z.string())]).optional().transform((v) => [v ?? []].flat());
const Type = z.object({ name: line(40, 'Name this part.'), blurb: line(200), questions: many(10, 'Add at least one question.'), title: line(60, 'Name the result.'), enemy: line(200, 'Say what the enemy is.'), intro: many(8, 'Explain the result.'), happening: many(10, 'Add at least one point.'), plan: line(120, 'Name the plan.'), mission: line(300, 'Write the mission.'), rule: line(300, 'Write the rule.'), days: many(14, 'Add at least one day.'), proof: line(300, 'Say what counts as proof.'), next_step: line(500), resources: chosen, book_ids: chosen.transform((v) => v.map(Number).filter((n) => Number.isInteger(n) && n > 0)) });
/** The admin form: every field ends with the key of its part. */
export async function saveAudit(req, body) {
  const test = auditTest(), errors = {}, options = test.options.map((_, i) => String(body[`option-${i}`] || '').trim().slice(0, 60)); if (options.some((o) => !o)) errors['option-0'] = 'Every answer needs its words.';
  const types = test.types.map((t) => { const p = Type.safeParse(Object.fromEntries(Object.keys(Type.shape).map((k) => [k, body[`${k}-${t.key}`]]))); if (!p.success) for (const [k, m] of Object.entries(fieldErrors(p.error))) errors[`${k}-${t.key}`] = `${t.name}: ${m}`; return { key: t.key, ...p.data }; });
  if (!Object.keys(errors).length && new Set(types.map(typeSlug)).size < types.length) errors[`title-${types[0].key}`] = 'Two results have the same name.';
  if (Object.keys(errors).length) return { errors };
  const next = { options, types }, c = changes(Object.fromEntries(test.types.map((t) => [t.name, t])), Object.fromEntries(types.map((t) => [t.name, t])));
  await db('settings').insert({ name: 'audit_test', value: JSON.stringify(next) }).onConflict('name').merge(['value']);
  await audit(req, 'Changed the Altitude Audit', c ? Object.keys(c.after).join(', ') : 'Answers'); await refresh(); return {};
}

// Free resources --------------------------------------------------------------
const BUNDLED = path.resolve(import.meta.dirname, '../../assets/free');
export const listResources = () => store.resources.filter((r) => r.is_active && r.file_key).map((r) => ({ ...r, url: `/free-resources/${r.slug}`, file_url: `/free-resources/${r.slug}/file` }));
export const getResource = (name) => listResources().find((r) => r.slug === name) || null;
export const listAllResources = () => store.resources;
export function sendResource(req, res, r, next) {
  res.type('application/pdf').attachment(`${r.title.replace(/[^\p{L}\p{N} ._-]+/gu, '')}.pdf`).set('Cache-Control', 'private, no-cache');
  if (r.file_key.startsWith('bundled/')) return res.sendFile(path.basename(r.file_key), { root: BUNDLED, cacheControl: false }, (e) => { if (e && !res.headersSent) next(e); });
  return storage.send(req, res, 'private', r.file_key, next);
}
/** One download, however many parts a browser asks for. */
export async function countResource(req, r) { if (db && req.method === 'GET' && !/^bytes=[1-9]/.test(req.get('range') || '')) await db('resources').where({ id: r.id }).increment('downloads', 1); }

const Resource = z.object({ title: line(200, 'Enter the title.'), slug, body: line(2000, 'Say what it is.'), image: picture, position: z.coerce.number().int().min(0).max(999).catch(0), is_active: flag });
export async function saveResource(req, id, form) {
  const p = Resource.safeParse(form); if (!p.success) return { errors: fieldErrors(p.error) };
  const old = id ? await db('resources').where({ id }).first() : null; if (id && !old) return { errors: { title: 'This was deleted by someone else.' } };
  const row = { ...p.data, slug: p.data.slug || slugify(p.data.title) }; if (!row.slug) return { errors: { slug: 'Enter an address using letters or numbers.' } };
  if (row.is_active && !old?.file_key) return { errors: { is_active: 'Save it first, then add its PDF before you show it.' } };
  try {
    const saved = old ? id : (await db('resources').insert(row))[0]; if (old) await db('resources').where({ id }).update(row);
    if (old && old.slug !== row.slug) await db('redirects').insert({ from_path: `/free-resources/${old.slug}`, to_path: `/free-resources/${row.slug}` }).onConflict('from_path').merge();
    const c = old ? changes({ ...old, is_active: Boolean(old.is_active) }, row) : { after: row }; if (c) await audit(req, old ? 'Changed a free resource' : 'Added a free resource', row.title, c); await refresh(); return { id: saved };
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') return { errors: { slug: 'Another one already uses that address.' } }; throw e; }
}
export async function deleteResource(req, id) { const old = await db('resources').where({ id }).first(); if (!old) return; await db('resources').where({ id }).del(); if (old.file_key && !old.file_key.startsWith('bundled/')) await storage.remove('private', old.file_key); await audit(req, 'Deleted a free resource', old.title); await refresh(); }

// People ----------------------------------------------------------------------
export const SOURCES = { audit: 'Altitude Audit', resource: 'Free resource', newsletter: 'Email list' };
/** Returns a token that opens the downloads from an email. Only its
 *  fingerprint is kept. */
export async function saveLead({ source, email, name = '', item, scores = null, wants_letters }) {
  const token = newToken(); await db('leads').insert({ source, email, name, item, scores: scores && JSON.stringify(scores), wants_letters, token: digest(token), created_at: sqlDate() }); return token;
}
export const knowsLead = async (token) => Boolean(db && typeof token === 'string' && /^[\w-]{43}$/.test(token) && await db('leads').where({ token: digest(token) }).first('id'));
const EXAMPLES = [{ id: 1, source: 'audit', email: 'ada@example.com', name: 'Ada', item: 'The Drifter', wants_letters: true, created_at: '2026-12-20T09:10:00.000Z' }, { id: 2, source: 'resource', email: 'bola@example.com', name: '', item: 'Boundary Arsenal', wants_letters: false, created_at: '2026-12-19T17:40:00.000Z' }];
export async function listLeads({ source = '', q = '', before = null, limit = 100 } = {}) {
  if (!db) return EXAMPLES.filter((l) => !source || l.source === source);
  const rows = db('leads').orderBy('id', 'desc').limit(limit); if (source) rows.where({ source }); if (before) rows.where('id', '<', before);
  if (q) { const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`; rows.where((w) => w.where('email', 'like', like).orWhere('name', 'like', like).orWhere('item', 'like', like)); }
  return (await rows).map(({ token, ...l }) => ({ ...l, scores: json(l.scores, null), wants_letters: Boolean(l.wants_letters), created_at: iso(l.created_at) }));
}
export async function countResults() { return db ? (await db('leads').where({ source: 'audit' }).groupBy('item').select('item').count('* as n').orderBy('n', 'desc')).map((r) => [r.item, Number(r.n)]) : [['The Drifter', 1]]; }
/** Everything held about one address, because that is what people ask for. */
export async function deleteLead(req, id) { const l = await db('leads').where({ id }).first('email'); if (!l) return; await db('leads').where({ email: l.email }).del(); await audit(req, 'Deleted a sign-up', l.email); }
