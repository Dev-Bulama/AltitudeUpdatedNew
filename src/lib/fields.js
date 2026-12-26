// Turning what people type into what we store, with messages they can act on.
import { z } from 'zod';
import { readIsbn } from './isbn.js';

const MAX_NAIRA = 10_000_000;
const tidy = (v) => String(v ?? '').replace(/[₦,\s]/g, '');
/** "15,000.50" -> 1500050. Money is never held as a decimal. */
export const naira = z.unknown().transform((v, ctx) => {
  const [, whole, part = ''] = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(tidy(v)) || [];
  if (whole === undefined || Number(whole) > MAX_NAIRA) { ctx.addIssue({ code: 'custom', message: 'Enter an amount in naira, such as 15000.' }); return z.NEVER; }
  return Number(whole) * 100 + Number(part.padEnd(2, '0'));
});
export const count = (max = 1_000_000, message = 'Enter a whole number, such as 25.') => z.unknown().transform((v, ctx) => {
  const t = tidy(v); if (!/^\d{1,9}$/.test(t) || Number(t) > max) { ctx.addIssue({ code: 'custom', message }); return z.NEVER; } return Number(t);
});
/** Empty means "not known", never zero. */
export const maybe = (schema) => z.unknown().optional().transform((v, ctx) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const r = schema.safeParse(v); if (r.success) return r.data; ctx.addIssue({ code: 'custom', message: r.error.issues[0].message }); return z.NEVER;
});
export const line = (max, message) => { const s = z.string().trim().max(max, `Keep this under ${max} characters.`); return message ? s.min(1, message) : s.default(''); };
export const webAddress = z.string().trim().max(200).default('').refine((v) => !v || /^https:\/\/[^\s<>"']+$/.test(v), 'Use a link that starts with https://');
export const isbnField = z.string().max(40, 'That is too long for an ISBN.').transform((v, ctx) => { const r = readIsbn(v); if (r.isbn) return r.isbn; ctx.addIssue({ code: 'custom', message: r.problem }); return z.NEVER; });
// An unticked box is not sent at all.
export const flag = z.string().optional().transform((v) => v === '1');
export const lines = (max) => z.string().max(20000).default('').transform((v) => v.split(/\r?\n/).map((x) => x.trim().slice(0, 300)).filter(Boolean).slice(0, max));
export const many = z.union([z.string(), z.array(z.string())]).optional().transform((v) => [...new Set([v ?? []].flat().map(Number).filter((n) => Number.isInteger(n) && n > 0))]);
export const picture = z.string().max(200).regex(/^(\/(img|media)\/[\w\-/]+)?$/, 'Choose a picture from Media.').default('').transform((v) => v || null);
export const slugify = (v) => String(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120).replace(/-+$/, '');
export const slug = z.string().max(160).default('').transform(slugify);
// Lagos is one hour ahead of UTC all year.
export const toLocal = (iso) => (iso ? new Date(Date.parse(iso) + 3600_000).toISOString().slice(0, 16) : '');
export const localTime = z.string().default('').transform((v, ctx) => { if (!v) return null; const t = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? Date.parse(`${v}:00+01:00`) : NaN; if (Number.isNaN(t)) { ctx.addIssue({ code: 'custom', message: 'Choose a date and a time.' }); return z.NEVER; } return new Date(t).toISOString(); });

/** What the Status list and the date mean together, as a status and a date. */
export function timing({ status, publish_at }, old = null) {
  const now = new Date().toISOString();
  if (status === 'scheduled') return publish_at > now ? { status: 'published', published_at: publish_at } : { error: 'Choose a time that has not passed yet.' };
  if (status !== 'published') return { status, published_at: publish_at || old?.published_at || null };
  return { status, published_at: publish_at || (old?.published_at && old.published_at <= now ? old.published_at : now) };
}
/** The word staff see for a row. */
export const statusOf = (row) => (row.status === 'published' ? (row.published_at > new Date().toISOString() ? 'scheduled' : 'published') : row.status);
export const STATUS = { published: ['Published', 'good'], scheduled: ['Scheduled', 'warn'], draft: ['Draft', 'plain'], archived: ['Archived', 'plain'], hidden: ['Hidden', 'plain'] };
