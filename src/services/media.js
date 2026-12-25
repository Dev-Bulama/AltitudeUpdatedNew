// Pictures and files staff add. Pictures arrive already resized by the
// browser, so the server never has to decode one.
import crypto from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import zlib from 'node:zlib';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { db, sqlDate } from '../db/connection.js';
import { refresh, store } from '../lib/store.js';
import { audit } from './audit.js';
import * as storage from './storage.js';

export const IMAGE_WIDTHS = [200, 400, 480, 640, 800, 1200];
export const NO_IMAGE = '/img/authors/none';
/** The start of a picture's address; templates add the width. */
export const pic = (cover) => (!cover ? '/img/scenes/journal-1' : cover.startsWith('/') ? cover : `/img/scenes/${cover}`);
export const face = (author) => (!author?.portrait ? NO_IMAGE : author.portrait.startsWith('/') ? author.portrait : `/img/authors/${author.portrait}`);
export const FOCUS = { center: 'Centre', top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' };
export const crop = (base) => { const m = store.media.find((x) => base === `/media/${x.media_key}`); return m && m.focus !== 'center' ? `object-position:${m.focus}` : ''; };

const newKey = () => crypto.randomBytes(16).toString('hex');
const text = (b, from, to) => b.toString('latin1', from, to);
/** What a file really is, from its first bytes. A name or a browser can lie. */
export function sniff(b) {
  if (text(b, 0, 4) === 'RIFF' && text(b, 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp', group: 'image' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg', group: 'image' };
  if (text(b, 0, 5) === '%PDF-') return { ext: 'pdf', mime: 'application/pdf', group: 'ebook' };
  if (text(b, 0, 2) === 'PK' && text(b, 30, 58) === 'mimetypeapplication/epub+zip') return { ext: 'epub', mime: 'application/epub+zip', group: 'ebook' };
  if (text(b, 4, 8) === 'ftyp') return /^M4[AB]/.test(text(b, 8, 12)) ? { ext: 'm4a', mime: 'audio/mp4', group: 'audio' } : { ext: 'mp4', mime: 'video/mp4', group: 'video' };
  if (text(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return { ext: 'mp3', mime: 'audio/mpeg', group: 'audio' };
  return null;
}

/** One picture in every width, sent as a single body. `sizes` is [[width, bytes]]. */
export async function addImage(req, { name, width, height, sizes }, body) {
  if (storage.storageProblem) return { problem: storage.storageProblem };
  if (sizes.map(([w]) => w).join() !== IMAGE_WIDTHS.join() || sizes.reduce((n, [, b]) => n + b, 0) !== body.length) return { problem: 'That picture did not arrive whole. Try again.' };
  const parts = []; let at = 0; for (const [w, bytes] of sizes) { parts.push([w, body.subarray(at, at + bytes)]); at += bytes; }
  const kinds = parts.map(([, b]) => sniff(b)); if (kinds.some((k) => k?.group !== 'image' || k.mime !== kinds[0].mime)) return { problem: 'That file is not a picture we can use.' };
  const media_key = newKey(); for (const [w, b] of parts) await storage.save('public', `${media_key}-${w}.webp`, b);
  await db('media').insert({ media_key, kind: 'image', name, ext: 'webp', mime: kinds[0].mime, size_bytes: body.length, width, height });
  await audit(req, 'Uploaded a picture', name); await refresh(); return { base: `/media/${media_key}` };
}

// Large files come in pieces of about 5 MB, so none meets the host's 120
// second limit, and a broken connection carries on from where it stopped.
const MB = 1024 * 1024;
export const PURPOSES = { ebook: { group: 'ebook', max: 300 * MB }, audio: { group: 'audio', max: 700 * MB }, sample: { group: 'audio', max: 20 * MB }, video: { group: 'video', max: 500 * MB }, resource: { group: 'ebook', max: 50 * MB } };
export const MAX_PIECE = 6 * MB;
const clean = async () => { for (const u of await db('uploads').where('created_at', '<', sqlDate(Date.now() - 2 * 86400_000)).limit(20)) { await storage.remove('parts', u.id); await db('uploads').where({ id: u.id }).del(); } };
export async function startUpload(user, { name, size, purpose, book_id = null }) {
  if (storage.storageProblem) return { problem: storage.storageProblem };
  if (size > PURPOSES[purpose].max) return { problem: `That file is over ${PURPOSES[purpose].max / MB} MB.` };
  await clean(); const same = { user_id: user.id, name, purpose, size_bytes: size, book_id }, old = await db('uploads').where(same).first();
  if (old) return { id: old.id, received: await storage.sizeOf('parts', old.id) };
  const id = newKey(); await db('uploads').insert({ id, ...same, created_at: sqlDate() }); return { id, received: 0 };
}
export const findUpload = async (user, id) => (/^[a-f0-9]{32}$/.test(id) ? db('uploads').where({ id, user_id: user.id }).first() : null);
/** Adds one piece. Answers with how much has arrived, right or wrong. */
export async function addPiece(upload, offset, stream) {
  const have = await storage.sizeOf('parts', upload.id); if (offset !== have) return { received: have, again: true };
  let room = Math.min(MAX_PIECE, Number(upload.size_bytes) - have);
  const meter = new Transform({ transform(chunk, _e, done) { room -= chunk.length; done(room < 0 ? new Error('Too much data') : null, chunk); } });
  await pipeline(stream, meter, createWriteStream(await storage.partPath(upload.id), { flags: 'a' }));
  return { received: await storage.sizeOf('parts', upload.id) };
}
const checksum = async (part) => { let crc = 0; for await (const chunk of createReadStream(await storage.partPath(part))) crc = zlib.crc32(chunk, crc); return crc; };
export async function finishUpload(req, upload, { title = '', seconds = null, item = null }) {
  if (await storage.sizeOf('parts', upload.id) !== Number(upload.size_bytes)) return { problem: 'Part of that file is missing. Choose it again to carry on.' };
  const type = sniff(await storage.firstBytes('parts', upload.id)), wanted = PURPOSES[upload.purpose];
  const drop = async () => { await storage.remove('parts', upload.id); await db('uploads').where({ id: upload.id }).del(); };
  if (type?.group !== wanted.group || (upload.purpose === 'resource' && type.ext !== 'pdf')) { await drop(); return { problem: upload.purpose === 'resource' ? 'Choose a PDF.' : { ebook: 'Choose a PDF or an EPUB.', audio: 'Choose MP3 or M4A files.', video: 'Choose an MP4 video.' }[wanted.group] }; }
  // Taking the row first means two finishes at once cannot both add the file.
  if (!(await db('uploads').where({ id: upload.id }).del())) return { problem: 'That file was already added.' };
  const key = newKey(), size_bytes = upload.size_bytes, shared = ['video', 'sample'].includes(upload.purpose), file = `${key}.${type.ext}`;
  const crc32 = shared ? null : await checksum(upload.id);
  await storage.keepPart(upload.id, shared ? 'public' : 'private', file);
  if (shared) await db('media').insert({ media_key: key, kind: type.group, name: upload.name, ext: type.ext, mime: type.mime, size_bytes });
  if (upload.purpose === 'resource') {
    const old = await db('resources').where({ id: item }).first(); if (!old) { await storage.remove('private', file); return { problem: 'That resource was deleted.' }; }
    await db('resources').where({ id: item }).update({ file_key: file, size_bytes }); if (old.file_key && !old.file_key.startsWith('bundled/')) await storage.remove('private', old.file_key);
  } else if (upload.purpose === 'sample') {
    const f = await db('book_formats').where({ book_id: upload.book_id, type: 'audiobook' }).first(); if (f) await db('book_formats').where({ id: f.id }).update({ details: JSON.stringify({ ...(typeof f.details === 'string' ? JSON.parse(f.details) : f.details), sample_url: `/media/${file}` }) });
  } else if (!shared) {
    const kind = type.group === 'audio' ? 'audio' : type.ext;
    const replaced = kind === 'audio' ? [] : await db('book_files').where({ book_id: upload.book_id, kind });
    const [{ last }] = await db('book_files').where({ book_id: upload.book_id, kind }).max('position as last');
    await db('book_files').insert({ book_id: upload.book_id, kind, title: (title || upload.name.replace(/\.\w+$/, '')).slice(0, 200), position: (last ?? 0) + 1, file_key: file, mime: type.mime, size_bytes, seconds, crc32 });
    for (const old of replaced) { await db('book_files').where({ id: old.id }).del(); await storage.remove('private', old.file_key); } // a new edition takes the old one's place
  }
  await audit(req, 'Uploaded a file', upload.name, { after: { size_bytes: Number(size_bytes), for_book: upload.book_id } }); await refresh(); return { ok: true, url: shared ? `/media/${file}` : null };
}

/** Titles of everything that shows a file. */
function usedIn(key) {
  const has = (o) => JSON.stringify(o).includes(key), out = [];
  for (const [rows, name] of [[store.books, (b) => b.title], [store.authors, (a) => a.name], [store.journalEntries, (e) => e.title], [store.pages, (p) => `${p.title} page`], [store.resources, (r) => r.title], [store.bookFormats, (f) => `${store.books.find((b) => b.id === f.book_id)?.title}, sample`]]) for (const r of rows) if (has(r)) out.push(name(r));
  return out;
}
const builtIn = () => [1, 2, 3, 4, 5, 6].map((n) => `journal-${n}`).map((name) => ({ id: null, kind: 'image', name: `${name}.webp`, base: `/img/scenes/${name}`, src: `/img/scenes/${name}-480.webp`, alt: '', focus: 'center', size: '1200 x 857', used: store.journalEntries.filter((e) => e.cover === name).map((e) => e.title) }));
export const listMedia = async () => [...store.media.map((m) => ({ ...m, base: m.kind === 'image' ? `/media/${m.media_key}` : `/media/${m.media_key}.${m.ext}`, src: m.kind === 'image' ? `/media/${m.media_key}-480.webp` : null, size: m.kind === 'image' ? `${m.width} x ${m.height}` : m.size_bytes < MB ? `${Math.ceil(m.size_bytes / 1024)} KB` : `${(m.size_bytes / MB).toFixed(1)} MB`, used: usedIn(m.media_key) })), ...builtIn()];
export async function changeMedia(req, id, { action, alt, focus }) {
  const m = (await listMedia()).find((x) => x.id === id && id); if (!m) return 'That file is no longer there.';
  if (action === 'delete') {
    // A page draft or an older version may still point at it.
    const kept = await db('page_versions').where('content', 'like', `%${m.media_key}%`).first(); if (m.used.length || kept) return `${m.name} is still used${m.used.length ? ` in ${m.used.join(', ')}` : ' in a page draft or older version'}. Take it out there first.`;
    await db('media').where({ id }).del(); for (const f of m.kind === 'image' ? IMAGE_WIDTHS.map((w) => `${m.media_key}-${w}.webp`) : [`${m.media_key}.${m.ext}`]) await storage.remove('public', f);
    await audit(req, 'Deleted a file', m.name);
  } else { await db('media').where({ id }).update({ alt, focus }); await audit(req, 'Changed a picture', m.name, { before: { alt: m.alt, focus: m.focus }, after: { alt, focus } }); }
  await refresh(); return null;
}
export { storageProblem } from './storage.js';
