// Book numbers and their barcodes. A book's barcode is an EAN-13: the thirteen
// digits of its ISBN, so any scanner that reads it answers with the ISBN.
import { GLYPHS } from '../data/barcode-glyphs.js';

export const digits = (isbn) => String(isbn || '').replaceAll('-', '');
const checkDigit = (twelve) => (10 - ([...twelve].reduce((n, d, i) => n + d * (i % 2 ? 3 : 1), 0) % 10)) % 10;

/** What someone typed, as { isbn } with their hyphens kept, or { problem }.
 *  The older ten-digit kind becomes its thirteen-digit form. */
export function readIsbn(typed) {
  const text = String(typed ?? '').trim().replace(/^ISBN(?:-1[03](?!\d))?[:\s]*/i, '').replace(/[\s\u2010-\u2015\u2212-]+/g, '-').replace(/^-|-$/g, '').toUpperCase(), plain = digits(text);
  if (!plain) return { problem: 'Enter the ISBN.' };
  if (/^\d{9}[\dX]$/.test(plain)) {
    if ([...plain].reduce((n, d, i) => n + (d === 'X' ? 10 : Number(d)) * (10 - i), 0) % 11) return { problem: 'One digit of that ISBN is wrong: the last one does not match the others.' };
    const body = text.slice(0, -1), dash = text.includes('-') ? '-' : ''; return { isbn: `978${dash}${body}${checkDigit(`978${digits(body)}`)}` };
  }
  if (!/^\d{13}$/.test(plain)) return { problem: 'An ISBN has 13 digits, such as 978-0-306-40615-7. Older ones have 10.' };
  if (!/^97[89]/.test(plain)) return { problem: 'An ISBN starts with 978 or 979.' };
  if (checkDigit(plain.slice(0, 12)) !== Number(plain[12])) return { problem: 'One digit of that ISBN is wrong: the last one does not match the others.' };
  return { isbn: text };
}
/** The format a book's ISBN belongs to: print first, then whatever it sells. */
export const isbnFormat = (formats) => { const order = ['physical', 'ebook', 'audiobook', 'complete'], sorted = [...formats].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type)); return sorted.find((f) => f.is_active) || sorted[0] || null; };

const LEFT = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const RIGHT = LEFT.map((c) => c.replace(/./g, (b) => 1 - b)), MIRROR = RIGHT.map((c) => [...c].reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
/** The 95 stripes, 1 for ink. */
export function stripes(isbn) {
  const d = [...digits(isbn)].map(Number), parity = PARITY[d[0]];
  return `101${d.slice(1, 7).map((n, i) => (parity[i] === 'L' ? LEFT : MIRROR)[n]).join('')}01010${d.slice(7).map((n) => RIGHT[n]).join('')}101`;
}

// Sizes in stripes of 0.33 mm, the standard. 11 and 7 are the white margins a
// scanner needs on each side.
const WIDE = 113, TALL = 91, TOP = 13, BAR = 66;
/** Black on white, as shapes only. At actual size, or `scale` pixels a stripe. */
export function barcodeSvg(isbn, { scale = 0 } = {}) {
  const code = stripes(isbn), n = (v) => Number(v.toFixed(3)), num = digits(isbn);
  let bars = '';
  for (let i = 0; i < 95; i += 1) if (code[i] === '1') { let w = 1; while (code[i + w] === '1') w += 1; const guard = i < 3 || i > 91 || (i > 44 && i < 50); bars += `M${11 + i} ${TOP}h${w}v${BAR + (guard ? 5 : 0)}h-${w}z`; i += w - 1; }
  const width = (text, size) => [...text].reduce((t, c) => t + GLYPHS[c][0], 0) * size / 100;
  const write = (text, middle, y, size) => { let x = middle - width(text, size) / 2; return [...text].map((c) => { const [w, shape] = GLYPHS[c], at = `<path transform="translate(${n(x)} ${y}) scale(${n(size / 100)})" d="${shape}"/>`; x += w * size / 100; return shape ? at : ''; }).join(''); };
  const title = `ISBN ${isbn}`, below = TOP + BAR + 9, size = Math.min(8.5, 95 / width(title, 1));
  const body = write(title, 58.5, 9, size) + write(num[0], 5.5, below, 9.5) + [...num.slice(1)].map((d, i) => write(d, 11 + (i < 6 ? 3 : 8) + i * 7 + 3.5, below, 9.5)).join('');
  const [w, h] = scale ? [WIDE * scale, TALL * scale] : [`${n(WIDE * 0.33)}mm`, `${n(TALL * 0.33)}mm`];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${WIDE} ${TALL}"><title>ISBN ${isbn}</title><path fill="#fff" d="M0 0h${WIDE}v${TALL}H0z"/><path shape-rendering="crispEdges" d="${bars}"/>${body}</svg>`;
}
