// Books people have paid for. Every request is checked: the signed-in owner,
// or a browser holding a private link to an order that is still open.
import { Router } from 'express';
import { readCookie, writeCookie } from '../lib/cookies.js';
import { form } from '../lib/forms.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { db } from '../db/connection.js';
import { getLibrary, ownsBook } from '../services/account.js';
import { copyFor } from '../services/copies.js';
import { Progress, saveProgress, spotOf } from '../services/progress.js';
import { getBooksByIds, hydrate } from '../services/catalogue.js';
import { audit } from '../services/audit.js';
import { openLink } from '../services/orders.js';
import { locate, storageProblem } from '../services/storage.js';
import { planZip } from '../services/zip.js';

export const filesRouter = Router();
const closed = (res, message = 'The link has expired, or belongs to a different order. If you bought this book, find your order to get a fresh link.', status = 403) => res.status(status).page('pages/message', { title: 'That download is not open', message, action: ['Find my order', '/track'], noindex: true });

// The email link. It moves into a cookie at once, so the address bar, history
// and any page it leads to never hold it.
filesRouter.get('/d/:token', async (req, res) => {
  const found = await openLink(req.params.token); if (!found) return closed(res, 'This link has expired. Find your order with its number and your email address, and we will send you a new one.', 410);
  writeCookie(res, 'order', { t: req.params.token }, 86400 * 3); return res.redirect(303, '/order/complete');
});
async function grant(req, res, book_id, kind) {
  const viewer = res.locals.viewer, row = viewer && (await getLibrary(viewer)).find((r) => r.book.id === book_id && r[kind === 'audio' ? 'has_audio' : 'has_ebook']); if (row) return { who: viewer, order_id: row.order_id, owner: true };
  const found = await openLink(readCookie(req, 'order')?.t), line = found?.order.lines.find((l) => l.book.id === book_id && l[kind === 'audio' ? 'has_audio' : 'has_ebook']);
  return line ? { who: { id: found.order.user_id, email: found.order.email || 'guest', role: 'customer' }, order_id: found.order.id, link: found.link } : null;
}
/** Counts one download of each file against the link. Carrying on with an
 *  interrupted one is free, and so are a browser's one-byte questions. */
async function countUse(link, ids, range) {
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range || '') || [], limit = Number(settingOf(store.groups, 'link_uses')), rows = db('link_uses').where({ link_id: link.id }).whereIn('file_id', ids);
  if (Number(from) > 0) return (await rows.clone().where('uses', '>', 0)).length === ids.length;
  if (from === '0' && to && Number(to) <= 1) return true;
  return db.transaction(async (trx) => {
    for (const file_id of ids) await trx('link_uses').insert({ link_id: link.id, file_id, uses: 0 }).onConflict(['link_id', 'file_id']).ignore();
    const free = await trx('link_uses').where({ link_id: link.id }).whereIn('file_id', ids).where('uses', '<', limit).update({ uses: trx.raw('uses + 1') });
    if (free < ids.length) { const e = new Error('used up'); e.usedUp = true; throw e; } return true;
  }).catch((e) => { if (e.usedUp) return false; throw e; });
}
const plain = (s) => s.replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').slice(0, 100).replace(/^[ .]+|[ .]+$/g, '') || 'file';
const extension = (f) => f.file_key.split('.').pop();
async function open(req, res, next, files, counted) {
  if (storageProblem || !files.length) return next();
  const access = await grant(req, res, files[0].book_id, files[0].kind === 'audio' ? 'audio' : 'ebook'); if (!access) { closed(res); return null; }
  // A PDF is made ready before its use is counted, so waiting costs nothing.
  if (files.length === 1 && files[0].kind === 'pdf') { access.copy = await copyFor(access.order_id, files[0]); if (!access.copy) { res.status(202).set('Refresh', '5').page('pages/message', { title: 'Preparing your copy', message: 'We are putting your name on it, which happens once and takes a minute at most. This page checks again by itself, and your book opens when it is ready.', noindex: true }); return null; } }
  if (counted && req.method === 'GET') {
    const range = req.get('range'); if (access.link && !(await countUse(access.link, files.map((f) => f.id), range))) { closed(res, 'This link has been used as many times as it allows. Find your order to get a fresh one.', 429); return null; }
    if (!/^bytes=[1-9]/.test(range || '')) await audit(req, 'Downloaded', files.length > 1 ? `${store.books.find((b) => b.id === files[0].book_id).title}, all chapters` : files[0].title, { who: access.who });
  }
  res.set('Cache-Control', 'private, no-store'); return access;
}
const gone = (next) => (err) => { if (err && err.code !== 'ECONNABORTED') next(err.status === 404 || err.code === 'ENOENT' ? undefined : err); };
const one = (req) => store.bookFiles.filter((f) => String(f.id) === req.params.id);

if (db) {
  filesRouter.get('/files/all/:id', async (req, res, next) => {
    const files = store.bookFiles.filter((f) => String(f.book_id) === req.params.id && f.kind === 'audio' && f.crc32 !== null); if (!(await open(req, res, next, files, true))) return;
    const zip = planZip(files.map((f, i) => ({ name: `${String(i + 1).padStart(2, '0')} ${plain(f.title)}.${extension(f)}`, size: f.size_bytes, crc32: f.crc32, path: locate('private', f.file_key) })));
    const range = req.range(zip.size), part = Array.isArray(range) && range.type === 'bytes' && range.length === 1 ? range[0] : null;
    res.attachment(`${plain(store.books.find((b) => b.id === files[0].book_id).title)}.zip`).set({ 'Accept-Ranges': 'bytes', 'Content-Length': part ? part.end - part.start + 1 : zip.size });
    if (range === -1) { res.removeHeader('Content-Length'); res.status(416).set('Content-Range', `bytes */${zip.size}`).end(); return; }
    if (part) res.status(206).set('Content-Range', `bytes ${part.start}-${part.end}/${zip.size}`);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = zip.read(part?.start, part?.end); stream.on('error', (e) => { console.error('ZIP:', e.code || e.message); res.destroy(); }); res.on('close', () => stream.destroy()); stream.pipe(res);
  });
  filesRouter.get('/files/:id', async (req, res, next) => {
    const [f] = one(req), got = await open(req, res, next, f ? [f] : [], true); if (!got) return;
    const book = store.books.find((b) => b.id === f.book_id); res.type(f.mime).attachment(`${plain(f.kind === 'audio' ? `${book.title} - ${f.title}` : book.title)}.${extension(f)}`).type(f.mime);
    res.sendFile(locate('private', got.copy?.file_key || f.file_key), { cacheControl: false, lastModified: false }, gone(next)); // answers Range, so it can resume
  });
  // What the reader opens. Reading here does not use up a download.
  filesRouter.get('/files/:id/read', async (req, res, next) => {
    const [f] = one(req); if (!f || f.kind === 'audio') return next(); const got = await open(req, res, next, [f], false); if (!got) return undefined;
    res.type(f.mime).set('Content-Disposition', 'inline'); return res.sendFile(locate('private', got.copy?.file_key || f.file_key), { cacheControl: false, lastModified: false }, gone(next));
  });
  filesRouter.get('/files/:id/play', async (req, res, next) => {
    const [f] = one(req); if (!f || f.kind !== 'audio') return next(); if (!(await open(req, res, next, [f], false))) return undefined;
    res.type(f.mime); return res.sendFile(locate('private', f.file_key), { cacheControl: false, lastModified: false }, gone(next));
  });
}

// The reader: an EPUB opens in the page, a PDF in the browser's own viewer.
filesRouter.get('/read/:id', async (req, res, next) => {
  const id = Number(req.params.id) || 0;
  if (!db) { const [book] = await getBooksByIds([id]), row = book && res.locals.viewer && (await getLibrary(res.locals.viewer)).find((r) => r.book.id === id && r.has_ebook); return row ? res.page('pages/read', { layout: 'reader', title: book.title, noindex: true, book, src: '', spot: '', saves: false, back: '/account/library' }) : next(); }
  const files = store.bookFiles.filter((f) => f.book_id === id && f.kind !== 'audio'), epub = files.find((f) => f.kind === 'epub'), row = store.books.find((b) => b.id === id); if (!row || !files.length) return next();
  const access = await grant(req, res, id, 'ebook'); if (!access) return closed(res);
  if (!epub) return res.redirect(303, `/files/${files[0].id}/read`);
  res.set('Cache-Control', 'private, no-store'); return res.page('pages/read', { layout: 'reader', title: row.title, noindex: true, book: hydrate(row, { hidden: true }), src: `/files/${epub.id}/read`, spot: access.owner ? await spotOf(res.locals.viewer, id, 'ebook') : '', saves: Boolean(access.owner), back: access.owner ? '/account/library' : '/order/complete' });
});
if (db) filesRouter.post('/progress/:id', form, async (req, res) => {
  const viewer = res.locals.viewer, id = Number(req.params.id) || 0, p = Progress.safeParse(req.body); if (!viewer) return res.sendStatus(401);
  if (!p.success) return res.sendStatus(422); if (!(await ownsBook(viewer, id, p.data.kind === 'audiobook' ? 'audio' : 'ebook'))) return res.sendStatus(403);
  await saveProgress(viewer, id, p.data); return res.sendStatus(204);
});
