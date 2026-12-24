// One small pool, or null when no database is set up. Creating it does not
// connect, so a wrong password can never stop the process from starting.
import knex from 'knex';
import { config } from '../lib/config.js';

export const db = config.database && knex({
  client: 'mysql2',
  connection: {
    ...config.database, charset: 'utf8mb4', timezone: 'Z', dateStrings: true, connectTimeout: 8000,
    // tinyint(1) is how MySQL and MariaDB both spell true and false.
    typeCast: (field, next) => { if (field.type !== 'TINY' || field.length !== 1) return next(); const v = field.string(); return v === null ? null : v === '1'; },
  },
  pool: { min: 0, max: 5, idleTimeoutMillis: 20000, afterCreate: (conn, done) => conn.query("SET time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'", (err) => done(err, conn)) }, acquireConnectionTimeout: 10000,
});
/** MariaDB returns JSON columns as text, MySQL as objects. */
export const json = (v, fallback = null) => { if (typeof v !== 'string') return v ?? fallback; try { return JSON.parse(v); } catch { return fallback; } };
/** "2026-12-24 08:55:00" from the database, in UTC, as an ISO string. */
export const iso = (v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d /.test(v) ? `${v.slice(0, 19).replace(' ', 'T')}.000Z` : v);
export const sqlDate = (v = new Date()) => new Date(v).toISOString().slice(0, 19).replace('T', ' ');

/** A transaction that starts over when the database breaks a tie between two
 *  that wait for each other. Only for work that stays inside the database. */
export async function locked(work, tries = 4) {
  for (let n = 1; ; n += 1) {
    try { return await db.transaction(work); } catch (e) { if (n >= tries || !['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(e.code)) throw e; await new Promise((r) => { setTimeout(r, 20 * n + Math.random() * 40); }); }
  }
}
