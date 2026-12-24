// Where uploaded files live: outside the app, so a new deploy cannot erase them.
//   public/   pictures, videos and samples anyone may see
//   private/  ebooks and audiobooks, only ever sent after a permission check
//   parts/    uploads that have not finished
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../lib/config.js';

const app = path.resolve(import.meta.dirname, '../..'), root = config.storagePath && path.resolve(config.storagePath);
const inside = root && (root === app || root.startsWith(app + path.sep));
export const storageProblem = !root ? 'Add STORAGE_PATH in the hosting settings to switch uploads on.'
  : !path.isAbsolute(config.storagePath) || inside ? 'STORAGE_PATH must be a full path outside the app folder, or files would vanish at the next update.' : '';

const NAME = /^[\w-]+(\.\w{1,5})?$/;
/** A path inside one of the three folders. Anything else is a mistake in our code. */
export function locate(area, name) {
  if (storageProblem || !['public', 'private', 'parts'].includes(area) || !NAME.test(name)) throw new Error('No such file place');
  return path.join(root, area, name);
}
export const place = async (area, name) => { const file = locate(area, name); await fs.mkdir(path.dirname(file), { recursive: true }); return file; };
export const save = async (area, name, data) => fs.writeFile(await place(area, name), data);
export const move = async (from, to) => fs.rename(locate(...from), await place(...to));
export const remove = async (area, name) => fs.rm(locate(area, name), { force: true });
export const sizeOf = async (area, name) => fs.stat(locate(area, name)).then((s) => s.size, () => 0);
export async function firstBytes(area, name, n = 64) { const f = await fs.open(locate(area, name)); try { const b = Buffer.alloc(n); await f.read(b, 0, n, 0); return b; } finally { await f.close(); } }
