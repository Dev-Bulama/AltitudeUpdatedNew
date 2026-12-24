// Who did what, when, from where. The site only ever adds and reads records:
// there is no code to change or remove one, apart from the retention period.
import { db, iso, json, sqlDate } from '../db/connection.js';

const SECRET = /pass|token|secret|code|key|card|cvv|note|body/i;
const safe = (values) => (values ? JSON.stringify(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, SECRET.test(k) ? '(hidden)' : typeof v === 'string' && v.length > 300 ? `${v.slice(0, 300)}…` : v]))) : null);
/** "Chrome on Android" from a browser's own description. */
export function deviceName(ua = '') {
  const browser = /Edg/.test(ua) ? 'Edge' : /OPR|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Unknown browser';
  const system = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown device';
  return `${browser} on ${system}`;
}
/** Keeps only the fields that differ, so the record reads as a change. */
export function changes(before, after) {
  const keys = Object.keys(after).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)), pick = (o) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
  return keys.length ? { before: pick(before), after: pick(after) } : null;
}
/** `who` defaults to the signed-in person. Pass `trx` to record with a change. */
export async function audit(req, action, item = '', { before = null, after = null, who = req?.res?.locals.viewer, trx = db } = {}) {
  if (!db) return;
  await trx('audit_logs').insert({ user_id: who?.id ?? null, actor: who?.email || 'system', role: who?.role || '', action, item: String(item).slice(0, 255), before_values: safe(before), after_values: safe(after), ip: req?.ip?.slice(0, 45) || null, device: req ? deviceName(req.get('user-agent')) : null, created_at: sqlDate() });
}
const like = (s) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
export async function readAudit({ user = '', user_id = null, role = '', action = '', from = '', to = '', before_id = null, limit = 100 } = {}) {
  const q = db('audit_logs').orderBy('id', 'desc').limit(limit);
  if (user) q.where('actor', 'like', like(user)); if (user_id) q.where({ user_id }); if (role) q.where({ role }); if (action) q.where({ action });
  // Days are Lagos days: one hour ahead of UTC, all year.
  if (from) q.where('created_at', '>=', sqlDate(`${from}T00:00:00+01:00`)); if (to) q.where('created_at', '<=', sqlDate(`${to}T23:59:59+01:00`)); if (before_id) q.where('id', '<', before_id);
  return (await q).map(({ before_values, after_values, ...r }) => ({ ...r, created_at: iso(r.created_at), before: json(before_values), after: json(after_values) }));
}
export const auditActions = async () => db('audit_logs').distinct('action').orderBy('action').pluck('action');
