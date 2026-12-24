// Chatbots and other code pasted by staff. Saving asks for the password again,
// every change is recorded, and what was there before is kept.
import { z } from 'zod';
import { db, iso, json, locked, sqlDate } from '../db/connection.js';
import { DOMAIN, patterns } from '../lib/embeds.js';
import { flag, line } from '../lib/fields.js';
import { fieldErrors } from '../lib/forms.js';
import { refresh } from '../lib/store.js';
import { audit, changes } from './audit.js';
import { confirmPassword } from './auth.js';

const KEEP = 20, FIELDS = ['name', 'code', 'position', 'domains', 'include', 'exclude', 'device', 'delay_seconds', 'is_active', 'is_test'];
const pages = (empty) => z.string().trim().max(500, 'That list is too long.').default('').transform((v) => patterns(v).join(', ')).refine((v) => patterns(v).every((p) => p === '*' || /^\/[^\s*]*\*?$/.test(p)), 'Start each address with a slash, such as /shop or /books*.').refine((v) => !empty || v, empty);
const Script = z.object({
  name: line(80, 'Give the script a name.'), code: z.string().max(20000, 'That code is too long.').transform((v) => v.replace(/\r\n?/g, '\n').trim()).refine((v) => v, 'Paste the code.').refine((v) => /<script\b/i.test(v), 'Paste the whole code, including the <script> tags.'),
  position: z.enum(['head', 'body']).catch('body'), device: z.enum(['all', 'mobile', 'desktop']).catch('all'),
  domains: z.string().max(1000, 'That list is too long.').default('').transform((v) => patterns(v.toLowerCase()).map((d) => d.replace(/^(https?|wss?):\/\//, '').replace(/\/.*$/, '')).join(', ')).refine((v) => patterns(v).every((d) => DOMAIN.test(d)), 'Enter addresses such as chat.example.com or *.example.com.'),
  include: pages('Say where it should show. A single star means every page.'), exclude: pages(''),
  delay_seconds: z.coerce.number('Enter seconds, from 0 to 60.').int('Enter whole seconds.').min(0, 'Enter seconds, from 0 to 60.').max(60, 'Enter seconds, from 0 to 60.'), is_active: flag, is_test: flag,
});
const pick = (row) => Object.fromEntries(FIELDS.map((k) => [k, row[k]]));

export async function listScripts() {
  const rows = await db('scripts').orderBy('id'), old = await db('script_versions').orderBy('id', 'desc');
  return rows.map((s) => ({ ...s, versions: old.filter((v) => v.script_id === s.id).map((v) => ({ id: v.id, at: iso(v.created_at), by: v.actor })) }));
}
/** Runs save, restore or remove. Returns { errors } to show the form again. */
export async function changeScript(req, body) {
  const id = Number(body.id) || 0, viewer = req.res.locals.viewer, action = ['restore', 'remove'].includes(body.action) ? body.action : 'save';
  const parsed = action === 'save' ? Script.safeParse(body) : null; if (parsed && !parsed.success) return { errors: fieldErrors(parsed.error) };
  if (!(await confirmPassword(req, viewer, body.current))) return { errors: { current: 'That is not your current password.' } };
  const result = await locked(async (trx) => {
    const old = id ? await trx('scripts').where({ id }).forUpdate().first() : null; if (id ? !old : action !== 'save') return null;
    if (action === 'remove') { await trx('scripts').where({ id }).del(); await audit(req, 'Deleted a script', old.name, { before: pick(old), trx }); return { id }; }
    let next = parsed?.data;
    // An older version brings back its code and rules, not whether it was on.
    if (action === 'restore') { const v = await trx('script_versions').where({ id: Number(body.version) || 0, script_id: id }).first(); if (!v) return null; next = { ...pick(old), ...json(v.content), is_active: old.is_active, is_test: old.is_test }; }
    const same = old && FIELDS.every((k) => String(Number.isInteger(next[k]) || typeof next[k] === 'boolean' ? Number(next[k]) : next[k]) === String(typeof old[k] === 'boolean' ? Number(old[k]) : old[k])); if (same) return { id };
    const saved = old ? id : (await trx('scripts').insert(next))[0]; if (old) await trx('scripts').where({ id }).update(next);
    if (old && FIELDS.slice(0, 8).some((k) => String(old[k]) !== String(next[k]))) {
      await trx('script_versions').insert({ script_id: id, content: JSON.stringify(pick(old)), actor: viewer.email, created_at: sqlDate() });
      const extra = await trx('script_versions').where({ script_id: id }).orderBy('id', 'desc').offset(KEEP).limit(50).pluck('id'); if (extra.length) await trx('script_versions').whereIn('id', extra).del();
    }
    const diff = changes(old ? pick(old) : {}, next); await audit(req, action === 'restore' ? 'Restored a script' : old ? 'Changed a script' : 'Added a script', next.name, { ...(old ? diff : { after: diff?.after }), trx });
    return { id: saved };
  });
  if (result) await refresh(); return result;
}
