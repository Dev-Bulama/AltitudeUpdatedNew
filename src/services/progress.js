// Where a reader got to in a book, kept for every device they sign in on.
import { z } from 'zod';
import { db, sqlDate } from '../db/connection.js';

export const Progress = z.object({ kind: z.enum(['ebook', 'audiobook']), spot: z.string().regex(/^[\d.:]{1,80}$/), percent: z.coerce.number().min(0).max(100).transform(Math.floor), label: z.string().trim().max(400).default('').transform((v) => v.slice(0, 160)) });
export const saveProgress = async (user, book_id, { kind, spot, percent, label }) => db('reading_progress').insert({ user_id: user.id, book_id, type: kind, position: spot, percent, label, updated_at: sqlDate() }).onConflict(['user_id', 'book_id', 'type']).merge();
export const spotOf = async (user, book_id, type) => (db && user && (await db('reading_progress').where({ user_id: user.id, book_id, type }).first('position'))?.position) || '';
/** The latest place in each book, whichever way it was being enjoyed. */
export async function listProgress(user) {
  const seen = new Map(); for (const p of await db('reading_progress').where({ user_id: user.id }).orderBy('updated_at', 'desc')) if (!seen.has(p.book_id)) { const percent = Math.floor(Number(p.percent)); seen.set(p.book_id, { book_id: p.book_id, type: p.type, percent, at: percent >= 99 ? 'Finished' : p.label || `${percent}%` }); }
  return [...seen.values()];
}
