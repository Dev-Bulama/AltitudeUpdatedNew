// PDFs with the buyer's name on them. Each is made once for an order and a
// file, by whoever gets there first: the sale, the cron job or the download.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { db, sqlDate } from '../db/connection.js';
import { markPdf } from '../lib/pdf-mark.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { locate, remove, save, sizeOf, storageProblem } from './storage.js';

const MINUTE = 60_000, TRIES = 3, LARGEST = 60 * 1024 * 1024, KEEP_DAYS = 30;
export const marksPdfs = () => settingOf(store.groups, 'mark_pdfs') !== 'no';
let running = null;

/** Puts the PDFs of an order in the queue. Safe to call again. */
export async function planCopies(order_id, book_ids, trx = db) {
  const files = store.bookFiles?.filter((f) => f.kind === 'pdf' && book_ids.includes(f.book_id)) || []; if (!files.length || !marksPdfs()) return;
  await trx('pdf_copies').insert(files.map((f) => ({ order_id, file_id: f.id, used_at: sqlDate() }))).onConflict(['order_id', 'file_id']).ignore();
}
async function makeOne(row) {
  const file = store.bookFiles.find((f) => f.id === row.file_id), order = await db('orders').where({ id: row.order_id }).first('name', 'email', 'number'); if (!file || !order) { await db('pdf_copies').where({ id: row.id }).del(); return; }
  try {
    if (file.size_bytes > LARGEST) throw Object.assign(new Error('too large to mark'), { final: true });
    const key = `copy-${row.id}-${crypto.randomBytes(9).toString('hex')}.pdf`; await save('private', key, await markPdf(await fs.readFile(locate('private', file.file_key)), { name: order.name || order.email, number: order.number }));
    await db('pdf_copies').where({ id: row.id }).update({ status: 'ready', file_key: key });
  } catch (err) {
    // A locked or damaged PDF cannot be marked. The buyer still gets the book.
    const over = err.final || row.attempts >= TRIES; if (over) console.error(`A PDF of ${order.number} went out without a name on it:`, err.message);
    await db('pdf_copies').where({ id: row.id }).update({ status: over ? 'plain' : 'waiting' });
  }
}
/** Makes what is waiting, one at a time so memory stays low. */
export async function makeCopies(until = Infinity) {
  if (!db || storageProblem) return 0; let n = 0;
  await db('pdf_copies').where({ status: 'making' }).where('claimed_at', '<', sqlDate(Date.now() - 10 * MINUTE)).update({ status: 'waiting' });
  while (Date.now() < until) {
    const next = await db('pdf_copies').where({ status: 'waiting' }).orderBy('id').first('id'); if (!next) break;
    if (!(await db('pdf_copies').where({ id: next.id, status: 'waiting' }).update({ status: 'making', claimed_at: sqlDate(), attempts: db.raw('attempts + 1') }))) continue;
    await makeOne(await db('pdf_copies').where({ id: next.id }).first()); n += 1;
  }
  return n;
}
export const makeSoon = () => { running ??= makeCopies().catch((e) => console.error('Preparing PDFs:', e.code || e.message)).finally(() => { running = null; }); return running; };

/** The file to send for a PDF: { file_key }, or null while it is being made. */
export async function copyFor(order_id, file, wait = 6000) {
  if (file.kind !== 'pdf' || !marksPdfs() || !order_id) return { file_key: file.file_key };
  const find = () => db('pdf_copies').where({ order_id, file_id: file.id }).first(), end = Date.now() + wait;
  await planCopies(order_id, [file.book_id]);
  for (let row = await find(); row; row = await find()) {
    if (row.status === 'plain') return { file_key: file.file_key };
    if (row.status === 'ready') { if (await sizeOf('private', row.file_key)) { await db('pdf_copies').where({ id: row.id }).update({ used_at: sqlDate() }); return { file_key: row.file_key }; } await db('pdf_copies').where({ id: row.id }).update({ status: 'waiting', attempts: 0 }); }
    if (Date.now() > end) return null; makeSoon(); await new Promise((r) => { setTimeout(r, 250); });
  }
  return null;
}
/** Copies nobody has opened for a month make room. They can be made again. */
export async function tidyCopies() {
  const live = store.bookFiles.map((f) => f.id), old = await db('pdf_copies').where((q) => { q.where('used_at', '<', sqlDate(Date.now() - KEEP_DAYS * 1440 * MINUTE)).orWhereNotIn('file_id', live.length ? live : [0]); }).whereNot({ status: 'making' }).limit(200);
  for (const c of old) { if (c.file_key) await remove('private', c.file_key); await db('pdf_copies').where({ id: c.id }).del(); }
}
