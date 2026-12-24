// "Download all" without building anything. Audio does not shrink, so files go
// in as they are. Their sizes and checksums are known from the upload, so the
// whole layout can be worked out first, and any part of it sent on request.
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';

const FLAGS = 0x0800, DAY = 0x5c21; // names are UTF-8; a fixed date keeps every byte the same each time
export const MAX_ZIP = 4 * 1024 ** 3 - 1024 * 1024;
/** files: [{ name, size, crc32, path }]. Returns { size, read(start, end) }. */
export function planZip(files) {
  const parts = [], central = []; let at = 0;
  const add = (part) => { parts.push({ ...part, start: at }); at += part.size; };
  for (const f of files) {
    const name = Buffer.from(f.name), head = Buffer.alloc(30), entry = Buffer.alloc(46), offset = at;
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(FLAGS, 6); head.writeUInt16LE(DAY, 12); head.writeUInt32LE(f.crc32, 14); head.writeUInt32LE(f.size, 18); head.writeUInt32LE(f.size, 22); head.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 28); entry.writeUInt32LE(offset, 42);
    const h = Buffer.concat([head, name]); add({ data: h, size: h.length }); add({ path: f.path, size: f.size }); central.push(entry, name);
  }
  const list = Buffer.concat(central), end = Buffer.alloc(22), from = at;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(from, 16);
  const tail = Buffer.concat([list, end]); add({ data: tail, size: tail.length });
  async function* bytes(start, last) {
    for (const p of parts) {
      const a = Math.max(start, p.start) - p.start, b = Math.min(last, p.start + p.size - 1) - p.start; if (a > b) continue;
      if (p.data) yield p.data.subarray(a, b + 1); else yield* createReadStream(p.path, { start: a, end: b });
    }
  }
  return { size: at, read: (start = 0, last = at - 1) => Readable.from(bytes(start, last), { objectMode: false }) };
}
