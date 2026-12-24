import { db, sqlDate } from '../db/connection.js';
import { digest } from '../lib/secrets.js';

/** Counts one try and says whether it is within the limit. Kept in the
 *  database, so a restart does not hand out a fresh set of guesses. */
export async function allow(name, limit, minutes) {
  if (!db) return true;
  const bucket = digest(name), now = sqlDate(), later = sqlDate(Date.now() + minutes * 60000);
  await db.raw('INSERT INTO rate_limits (bucket, hits, resets_at) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE hits = IF(resets_at < ?, 1, hits + 1), resets_at = IF(resets_at < ?, ?, resets_at)', [bucket, later, now, now, later]);
  return (await db('rate_limits').where({ bucket }).first()).hits <= limit;
}
export const forget = async (name) => { if (db) await db('rate_limits').where({ bucket: digest(name) }).del(); };
