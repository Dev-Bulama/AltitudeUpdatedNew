// Writes the buyer's name and order number in small type at the foot of every
// page. Pure JavaScript, and it pauses often so the shop keeps answering.
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

const SIZE = 7, GREY = rgb(0.42, 0.42, 0.42), HOOKED = { ɓ: 'b', Ɓ: 'B', ɗ: 'd', Ɗ: 'D', ƙ: 'k', Ƙ: 'K', ƴ: 'y', Ƴ: 'Y', ŋ: 'n', Ŋ: 'N', ǝ: 'e', Ǝ: 'E' }, ACCENTS = { '\u0301': '´', '\u0300': '`', '\u0302': 'ˆ', '\u0303': '˜', '\u0308': '¨', '\u0304': '¯' };
/** The built-in PDF fonts have no letters with dots below, which Yoruba and
 *  Igbo names need. So each letter comes with the marks to draw around it. */
export function letters(text, known) {
  const out = []; for (const cluster of text.normalize('NFD').match(/\P{M}\p{M}*/gu) || []) {
    const [first, ...marks] = [...cluster], base = HOOKED[first] || first, below = marks.includes('\u0323') || marks.includes('\u0331'), upper = marks.filter((m) => ACCENTS[m]);
    const whole = (base + upper.join('')).normalize('NFC'), fits = [...whole].length === 1 && known(whole);
    if (fits) out.push({ char: whole, above: '', below }); else if (known(base)) out.push({ char: base, above: ACCENTS[upper[0]] || '', below });
  }
  return out;
}
export async function markPdf(bytes, { name, number }) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: 200 }), font = await pdf.embedFont(StandardFonts.Helvetica), codes = new Set(font.getCharacterSet()), known = (c) => codes.has(c.codePointAt(0));
  const who = letters(name.slice(0, 80), known).some((l) => l.char.trim()) ? `Prepared for ${name.slice(0, 80)}, order ${number}` : `Order ${number}`, run = letters(who, known), widths = run.map((l) => font.widthOfTextAtSize(l.char, SIZE)), total = widths.reduce((a, b) => a + b, 0);
  let n = 0; for (const page of pdf.getPages()) {
    const b = page.getCropBox(), turn = ((page.getRotation().angle % 360) + 360) % 360, cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    // Where the foot of the page is once the viewer has turned it.
    const [x0, y0] = { 0: [cx - total / 2, b.y + 11], 90: [b.x + b.width - 11, cy - total / 2], 180: [cx + total / 2, b.y + b.height - 11], 270: [b.x + 11, cy + total / 2] }[turn] || [cx - total / 2, b.y + 11];
    const a = (turn * Math.PI) / 180, at = (dx, dy) => ({ x: x0 + dx * Math.cos(a) - dy * Math.sin(a), y: y0 + dx * Math.sin(a) + dy * Math.cos(a) }), style = { size: SIZE, font, color: GREY, rotate: degrees(turn) };
    // Runs of plain letters go in as words, so the line can be searched for.
    let dx = 0, word = '', from = 0; const flush = () => { if (word) page.drawText(word, { ...at(from, 0), ...style }); word = ''; };
    run.forEach((l, i) => { if (!word) from = dx; word += l.char; if (l.above) page.drawText(l.above, { ...at(dx + (widths[i] - font.widthOfTextAtSize(l.above, SIZE)) / 2, /\p{Lu}/u.test(l.char) ? 1.5 : 0), ...style }); if (l.below) page.drawCircle({ ...at(dx + widths[i] / 2, -1.7), size: 0.42, color: GREY }); dx += widths[i]; }); flush();
    n += 1; if (n % 25 === 0) await new Promise(setImmediate);
  }
  return pdf.save({ objectsPerTick: 200, addDefaultPage: false });
}
