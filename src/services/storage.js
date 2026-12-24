// Where uploaded files live: outside the app, so a new deploy cannot erase them.
//   public/   pictures, videos and samples anyone may see
//   private/  ebooks and audiobooks, only ever sent after a permission check
//   parts/    uploads that have not finished. Always on this machine's disk
// With STORAGE_DRIVER=s3 the first two are in a bucket. Nothing else in the app
// knows which. The bucket stays private: every file still passes through here.
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config } from '../lib/config.js';
import { s3 } from '../lib/s3.js';

const cloudWanted = config.storageDriver === 's3', cloud = cloudWanted && config.s3 ? s3(config.s3) : null;
const app = path.resolve(import.meta.dirname, '../..'), root = config.storagePath ? path.resolve(config.storagePath) : cloud ? path.join(os.tmpdir(), 'altitude-within') : '';
const inside = root && (root === app || root.startsWith(app + path.sep));
export const storageProblem = cloudWanted && !cloud ? 'STORAGE_DRIVER is s3, so S3_ENDPOINT (starting https://), S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY are all needed.'
  : !root ? 'Add STORAGE_PATH in the hosting settings to switch uploads on.'
    : (config.storagePath && !path.isAbsolute(config.storagePath)) || inside ? 'STORAGE_PATH must be a full path outside the app folder, or files would vanish at the next update.' : '';

const NAME = /^[\w-]+(\.\w{1,5})?$/;
/** A name inside one of the three folders. Anything else is a mistake in our code. */
function check(area, name) { if (storageProblem || !['public', 'private', 'parts'].includes(area) || !NAME.test(name)) throw new Error('No such file place'); return `${area}/${name}`; }
const away = (area) => cloud && area !== 'parts', onDisk = (area, name) => path.join(root, check(area, name));
const missing = () => Object.assign(new Error('That file is not in storage'), { code: 'ENOENT', status: 404 });
async function fetched(area, name, options) { const r = await cloud.get(check(area, name), options); if (r.status === 404) { await r.body?.cancel(); throw missing(); } return r; }

/** The disk path of an unfinished upload, with its folder made. */
export const partPath = async (name) => { const file = onDisk('parts', name); await fs.mkdir(path.dirname(file), { recursive: true }); return file; };
export async function save(area, name, data) {
  if (away(area)) return cloud.put(check(area, name), data);
  const file = onDisk(area, name); await fs.mkdir(path.dirname(file), { recursive: true }); return fs.writeFile(file, data);
}
/** Moves a finished upload to where it will live. */
export async function keepPart(part, area, name) {
  const from = onDisk('parts', part);
  if (away(area)) { await cloud.putFile(check(area, name), from); await fs.rm(from, { force: true }); return; }
  const to = onDisk(area, name); await fs.mkdir(path.dirname(to), { recursive: true }); await fs.rename(from, to);
}
export const remove = async (area, name) => { if (away(area)) await cloud.remove(check(area, name)); else await fs.rm(onDisk(area, name), { force: true }); };
export async function sizeOf(area, name) {
  if (!away(area)) return fs.stat(onDisk(area, name)).then((s) => s.size, () => 0);
  const r = await cloud.get(check(area, name), { method: 'HEAD' }); return r.status === 200 ? Number(r.headers.get('content-length')) : 0;
}
export const readAll = async (area, name) => (away(area) ? Buffer.from(await (await fetched(area, name)).arrayBuffer()) : fs.readFile(onDisk(area, name)));
/** Bytes start to end, both included. */
export async function* readPart(area, name, start, end) {
  if (end < start) return;
  if (!away(area)) { yield* createReadStream(onDisk(area, name), { start, end }); return; }
  const stop = new AbortController(); try { yield* Readable.fromWeb((await fetched(area, name, { headers: { range: `bytes=${start}-${end}` }, signal: stop.signal })).body); } finally { stop.abort(); }
}
export async function firstBytes(area, name, n = 64) { const f = await fs.open(onDisk(area, name)); try { const b = Buffer.alloc(n); await f.read(b, 0, n, 0); return b; } finally { await f.close(); } }

/** Answers a request with a file. Handles Range, so downloads resume and audio can be searched through. */
export async function send(req, res, area, name, next, options = { cacheControl: false, lastModified: false }) {
  if (!away(area)) { res.sendFile(onDisk(area, name), options, (err) => { if (err && !res.headersSent && err.code !== 'ECONNABORTED') next(err.status === 404 || err.code === 'ENOENT' ? undefined : err); }); return; }
  const stop = new AbortController(); res.on('close', () => stop.abort());
  try {
    const headers = {}; for (const h of ['range', 'if-range', 'if-none-match']) if (req.get(h)) headers[h] = req.get(h);
    const r = await fetched(area, name, { method: req.method === 'HEAD' ? 'HEAD' : 'GET', headers, signal: stop.signal });
    res.status(r.status).set('Accept-Ranges', 'bytes'); for (const h of ['content-length', 'content-range', 'etag']) if (r.headers.get(h) && !(r.status >= 300 && h === 'content-length')) res.set(h, r.headers.get(h));
    if (options.maxAge) res.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (req.method === 'HEAD' || r.status >= 300) { await r.body?.cancel(); res.end(); return; }
    Readable.fromWeb(r.body).on('error', (err) => { if (!stop.signal.aborted) console.error('Storage:', err.message); res.destroy(); }).pipe(res);
  } catch (err) { if (stop.signal.aborted) return; if (res.headersSent) res.destroy(); else next(err.code === 'ENOENT' ? undefined : err); }
}
