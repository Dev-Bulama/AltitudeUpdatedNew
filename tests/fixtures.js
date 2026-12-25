// Small real files made on the spot: a two-chapter EPUB and a PDF.
import zlib from 'node:zlib';
import { PDFDocument, StandardFonts } from 'pdf-lib';

function zip(files) {
  const parts = [], index = []; let at = 0;
  for (const [name, body] of files) {
    const data = Buffer.from(body), n = Buffer.from(name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(zlib.crc32(data), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(zlib.crc32(data), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, data); index.push(c, n); at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
const page = (title, inside) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title><style>p{color:red}</style></head><body><h1 id="top">${title}</h1>${inside}</body></html>`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4ofbwPwAGwQLdDtVk4wAAAABJRU5ErkJggg==', 'base64');
export const makeEpub = () => zip([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
  ['OPS/book.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="b" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/><item id="p" href="art/dot.png" media-type="image/png"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'],
  ['OPS/nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="text/one.xhtml">First steps</a></li><li><a href="text/two%20b.xhtml#mid">Second wind</a></li></ol></nav></body></html>'],
  ['OPS/text/one.xhtml', page('First steps', `<p>A test page with <em>stress</em> and <a href="two%20b.xhtml#mid">a link on</a>.</p><p><img src="../art/dot.png" alt="A dot"/><img src="https://evil.example/x.png" alt="outside"/></p><script>window.hacked = 1</script><p onclick="window.hacked = 1"><a href="javascript:window.hacked=1">Trick</a></p>${'<p>Filler for the first chapter, so that it is long enough to scroll through on any screen.</p>'.repeat(60)}`)],
  ['OPS/text/two b.xhtml', page('Second wind', `<p>Start of two.</p>${'<p>More filler.</p>'.repeat(20)}<p id="mid">The middle of two.</p>${'<p>Closing filler for the second chapter.</p>'.repeat(60)}`)],
  ['OPS/art/dot.png', PNG],
]);
export async function makePdf(pages = 3) { const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); for (let i = 0; i < pages; i += 1) d.addPage([420, 595]).drawText(`Page ${i + 1} of a test book`, { x: 40, y: 540, size: 14, font: f }); return Buffer.from(await d.save()); }

/** Fixed prices and stock for the main book, so tests do not follow the shop's real ones. */
export async function examplePrices(db = null) {
  const { store, refresh } = await import('../src/lib/store.js'), prices = { physical: 1500000, ebook: 650000, audiobook: 950000, complete: 2500000 };
  if (db) { for (const [type, price_kobo] of Object.entries(prices)) await db('book_formats').where({ book_id: 13, type }).update({ price_kobo, is_active: true }); return refresh(); }
  for (const f of store.bookFormats) if (f.book_id === 13) Object.assign(f, { price_kobo: prices[f.type], is_active: true });
}
