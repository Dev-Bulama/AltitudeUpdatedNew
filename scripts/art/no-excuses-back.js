// The back cover of No Excuses. No Miracles. for the web: the owner's text as
// they sent it, on a 6 by 9 inch page with their margins, sizes and fonts, in
// light ink on the stone of the jacket. Do not reword it.
// Run by hand: node scripts/art/no-excuses-back.js
import fs from 'node:fs/promises';
import { barcodeSvg } from '../../src/lib/isbn.js';
import { launch, root, toWebp } from './lib.js';

const uri = async (file, type) => `data:${type};base64,${await fs.readFile(`${root}/${file}`, 'base64')}`, font = (f) => uri(`scripts/art/fonts/${f}.woff2`, 'font/woff2');
const ISBN = '978-1-0698138-0-0', body = [
  'Africa was not only bled dry by colonizers, betrayed by corrupt leaders, and crippled by broken systems; she was also systematically hollowed out by some of the doctrines she was taught to believe, the failures she was trained to excuse, and the stagnation she learned to call holy.',
  'For generations, we were indoctrinated into a culture of waiting: Waiting for prophecy, deliverance, “divine timing,” and miracles that were never meant to do the work that discipline, planning, courage, and structure were designed to do. We committed the ultimate crime: Spiritualizing problems that required blueprints. We blamed demons, destiny, and delay for the wreckage we made, while our minds, standards, leadership, and institutions collapsed in broad daylight.',
  '<b><i>No Excuses. No Miracles.</i> is a brutal confrontation of the lies.</b>',
  'This is not a book; it is a surgical strike against the mental surrender that has crippled a continent. It tears through the religious conditioning, the pathetic excuses, and the culture of performative prayer that keeps us begging for rescue while our future is looted before our own eyes. It doesn’t flatter the reader; it doesn’t comfort the continent. It exposes exactly how we’ve traded our brains for prophecies and our sovereignty for a seat in a waiting room with no exit.',
  'But the blade doesn’t stop there; it turns inward, carving through your personal weakness, emotional instability, and the habits that make you a participant in your own solitary mental confinement. Africa’s crisis is not only public but also personal.',
  'This is not a motivational book; it is a manifesto—a scalpel disguised as paper and ink, a mirror with no mercy, and a call to stop lying, stop waiting, stop performing, and start building.',
  'Read this book if you are ready to face one truth: No miracle is coming to build the life, mind, discipline, or nation that responsibility was always meant to build.',
];
const browser = await launch(), page = await browser.newPage({ viewport: { width: 576, height: 864 }, deviceScaleFactor: 1200 / 576 });
await page.setContent(`<style>
@font-face{font-family:M;font-weight:100 900;src:url(${await font('montserrat-latin-variable')})}@font-face{font-family:M;font-style:italic;font-weight:100 900;src:url(${await font('montserrat-latin-variable-italic')})}@font-face{font-family:B;src:url(${await font('bebas-neue-latin-400-normal')})}
*{margin:0;box-sizing:border-box}body{width:576px;height:864px;position:relative;color:#ece4d8;font:10.5pt/13pt M;padding:23pt 29pt;background:url(${await uri('brand/books/no-excuses-no-miracles/back-stone.webp', 'image/webp')}) 0 0/100% 100%}
h1{font:24pt/26pt B;margin-bottom:8pt}p{margin-bottom:5.5pt}.c{font:15.5pt/17pt B;margin-bottom:2.5pt}img{display:block;height:50pt;margin-top:9pt}.w{font-size:9pt;line-height:11pt;margin:3pt 0}.i{font-size:7.5pt;line-height:10pt;margin:0}svg{position:absolute;left:260pt;bottom:20pt;display:block}
</style><h1>THE WORLD DOES NOT OWE YOU A MIRACLE.</h1>${body.map((p) => `<p>${p}</p>`).join('')}<p class="c">If you want comfort, put it down.</p><p class="c">If you want the uncomfortable truth, open it.</p><img src="${await uri('public/img/brand/logo-stacked.webp', 'image/webp')}"><p class="w">altitudewithin.com</p><p class="i">ISBN ${ISBN} (Paperback)</p>${barcodeSvg(ISBN)}`);
await page.evaluate(async () => { await document.fonts.ready; });
await toWebp(page, await page.screenshot(), [{ file: 'covers/no-excuses-no-miracles-back.webp', w: 1200 }], 0.86);
await browser.close();
