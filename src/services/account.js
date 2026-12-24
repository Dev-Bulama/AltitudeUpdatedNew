// The signed-in reader. With no database, the demo account stands in.
import * as demo from '../data/demo/account.js';
import { demoOrders } from '../data/demo/commerce.js';
import { db, iso } from '../db/connection.js';
import { refresh } from '../lib/store.js';
import { audit } from './audit.js';
import * as auth from './auth.js';
import { getBooksByIds } from './catalogue.js';
import { readerPrice } from './cart.js';
import { listProgress } from './progress.js';
import { digitalFor, findOrder, presentMany } from './orders.js';

export const getViewer = async (cookie) => (cookie?.demo === 1 ? demo.demoUser : null);
const withBooks = async (rows) => { const books = await getBooksByIds([...new Set(rows.map((r) => r.book_id))]); return rows.map((r) => ({ ...r, book: books.find((b) => b.id === r.book_id) })).filter((r) => r.book); };

/** Orders made while signed in, and those made as a guest with the same address
 *  once that address is confirmed to be theirs. */
const ordersOf = async (user) => presentMany(await db('orders').where((q) => { q.where({ user_id: user.id }); if (user.is_verified) q.orWhere({ email: user.email }); }).whereNot({ status: 'pending' }).orderBy('id', 'desc').limit(500));
export const listOrders = async (user) => (db ? ordersOf(user) : (await Promise.all(demoOrders.filter((o) => o.email === user.email).map((o) => findOrder(o.number, o.email)))).sort((a, b) => b.placed_at.localeCompare(a.placed_at)));
export const getOrder = async (user, number) => (await listOrders(user)).find((o) => o.number === number) || null;

/** One row per title owned digitally, with where the reader got to. */
export async function getLibrary(user) {
  const owned = new Map();
  for (const order of await listOrders(user)) for (const { book, format, ...line } of order.items) {
    if (db && !line.has_ebook && !line.has_audio && (!line.needs_post || order.is_closed)) continue;
    const row = owned.get(book.id) || { book, has_ebook: false, has_audio: false, has_print: false, bought_at: order.placed_at, order_id: null };
    if (line.has_ebook) row.order_id ??= order.id; // the newest one, whose name goes on the PDF
    if (db ? line.has_ebook : ['ebook', 'complete'].includes(format.type)) row.has_ebook = true;
    if (db ? line.has_audio : ['audiobook', 'complete'].includes(format.type)) row.has_audio = true;
    if (db ? line.needs_post : ['physical', 'complete'].includes(format.type)) row.has_print = true;
    owned.set(book.id, row);
  }
  const places = db ? await listProgress(user) : demo.demoProgress;
  for (const r of owned.values()) r.digital = await digitalFor(r.book, r);
  const reduced = readerPrice(10_000) < 10_000 ? readerPrice : null;
  return [...owned.values()].map((r) => ({ ...r, upgrade: reduced && r.has_print ? { ebook: r.has_ebook ? null : reduced, audiobook: r.has_audio ? null : reduced } : null, progress: places.find((p) => p.book_id === r.book.id) || null }));
}
export const ownsBook = async (user, book_id, kind = null) => Boolean(user && (await getLibrary(user)).some((r) => r.book.id === book_id && (!kind || r[kind === 'audio' ? 'has_audio' : 'has_ebook'])));

/** Titles this person has in print and not yet in the other format. */
export async function printOwner(user) {
  if (!db || !user) return null;
  return new Map((await getLibrary(user)).filter((r) => r.has_print).map((r) => [r.book.id, { ebook: !r.has_ebook, audiobook: !r.has_audio }]));
}
// Every query below names the owner, so no id from a form can reach someone else's row.
export const getWishlist = async (user) => (await withBooks(db ? await db('wishlists').where({ user_id: user.id }).orderBy('created_at', 'desc') : demo.demoWishlist)).map((w) => ({ ...w, format: w.book.formats.find((f) => f.type === w.format) || w.book.formats[0] }));
export const saveToWishlist = async (user, book_id, format) => db('wishlists').insert({ user_id: user.id, book_id, format }).onConflict(['user_id', 'book_id']).merge(['format']);
export const removeFromWishlist = async (user, book_id) => db('wishlists').where({ user_id: user.id, book_id }).del();

export const MAX_ADDRESSES = 20;
export const getAddresses = async (user) => (db ? db('addresses').where({ user_id: user.id }).orderBy([{ column: 'is_default', order: 'desc' }, 'id']) : demo.demoAddresses);
export async function addAddress(user, address) {
  const [{ n }] = await db('addresses').where({ user_id: user.id }).count('* as n'); if (n >= MAX_ADDRESSES) return false;
  await db('addresses').insert({ ...address, user_id: user.id, is_default: !n }); return true;
}
export const useAddressFirst = async (user, id) => (await db('addresses').where({ user_id: user.id, id }).first('id')) && db('addresses').where({ user_id: user.id }).update({ is_default: db.raw('(id = ?)', [id]) });
export async function removeAddress(user, id) {
  await db('addresses').where({ user_id: user.id, id }).del();
  const left = await getAddresses(user); if (left.length && !left[0].is_default) await useAddressFirst(user, left[0].id);
}

export const getNotes = async (user) => withBooks(db ? (await db('reader_notes').where({ user_id: user.id }).orderBy('id', 'desc').limit(200)).map((n) => ({ ...n, created_at: iso(n.created_at) })) : demo.demoNotes);
export const addNote = async (user, note) => db('reader_notes').insert({ ...note, user_id: user.id });
export const removeNote = async (user, id) => db('reader_notes').where({ user_id: user.id, id }).del();

export const getSessions = async (user) => (db ? auth.listSessions(user) : demo.demoSessions);
export const TOPICS = ['recommendations', 'new_books', 'journal'];
export const getPreferences = async (user) => (db ? auth.latestConsents(user.email) : demo.demoPreferences);
/** Writes a new line only for choices that changed. */
export async function setPreferences(req, user, wanted, source) {
  const now = await getPreferences(user);
  for (const t of TOPICS) if (Boolean(now[t]) !== Boolean(wanted[t])) await auth.saveConsent(req, user, t, Boolean(wanted[t]), source);
}

export const myReview = async (user, book_id) => db('reviews').where({ user_id: user.id, book_id }).first('rating', 'body', 'reviewer');
/** One review per person and book. A changed one is read by staff again. */
export async function saveReview(req, user, book, values) {
  const old = await myReview(user, book.id), row = { ...values, status: 'pending', is_verified: true };
  if (old) await db('reviews').where({ user_id: user.id, book_id: book.id }).update(row); else await db('reviews').insert({ ...row, user_id: user.id, book_id: book.id });
  await audit(req, 'Wrote a review', book.title, { after: { rating: values.rating } }); await refresh();
}
