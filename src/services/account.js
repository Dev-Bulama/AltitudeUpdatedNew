// The signed-in reader. Phase 2 swaps the demo cookie for real sessions.
import * as demo from '../data/demo/account.js';
import { demoOrders } from '../data/demo/commerce.js';
import { getBooksByIds } from './catalogue.js';
import { findOrder } from './orders.js';

export const getViewer = async (cookie) => (cookie?.demo === 1 ? demo.demoUser : null);
const withBooks = async (rows) => { const books = await getBooksByIds([...new Set(rows.map((r) => r.book_id))]); return rows.map((r) => ({ ...r, book: books.find((b) => b.id === r.book_id) })); };

export const listOrders = async (user) => (await Promise.all(demoOrders.filter((o) => o.email === user.email).map((o) => findOrder(o.number, o.email)))).sort((a, b) => b.placed_at.localeCompare(a.placed_at));
export const getOrder = async (user, number) => (await listOrders(user)).find((o) => o.number === number) || null;

/** One row per title owned digitally, with where the reader got to. */
export async function getLibrary(user) {
  const owned = new Map();
  for (const order of await listOrders(user)) for (const { book, format } of order.items) {
    const row = owned.get(book.id) || { book, has_ebook: false, has_audio: false, has_print: false, bought_at: order.placed_at };
    if (['ebook', 'complete'].includes(format.type)) row.has_ebook = true;
    if (['audiobook', 'complete'].includes(format.type)) row.has_audio = true;
    if (['physical', 'complete'].includes(format.type)) row.has_print = true;
    owned.set(book.id, row);
  }
  return [...owned.values()].map((r) => ({ ...r, progress: demo.demoProgress.find((p) => p.book_id === r.book.id) || null }));
}
export const ownsBook = async (user, book_id, kind = null) => Boolean(user && (await getLibrary(user)).some((r) => r.book.id === book_id && (!kind || r[kind === 'audio' ? 'has_audio' : 'has_ebook'])));
export const getWishlist = async () => (await withBooks(demo.demoWishlist)).map((w) => ({ ...w, format: w.book.formats.find((f) => f.type === w.format) }));
export const getAddresses = async () => demo.demoAddresses;
export const getNotes = async () => withBooks(demo.demoNotes);
export const getSessions = async () => demo.demoSessions;
export const getPreferences = async () => demo.demoPreferences;
