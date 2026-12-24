// Web versions of brand/logo.png (cropped and resized only, never redrawn),
// demo author portraits and the social sharing image.
import fs from 'node:fs/promises';
import { fontCss, launch, root, toWebp } from './lib.js';

const logo = await fs.readFile(`${root}/brand/logo.png`, 'base64');
const browser = await launch(), page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const all = { x: 38, y: 74, w: 426, h: 316 }, mark = { x: 154, y: 74, w: 192, h: 143 }, words = { x: 38, y: 240, w: 426, h: 150 };
await toWebp(page, Buffer.from(logo, 'base64'), [
  { file: 'brand/logo-stacked.webp', w: 426, crop: all }, { file: 'brand/mark.webp', w: 192, crop: mark }, { file: 'brand/wordmark.webp', w: 426, crop: words },
], 0.92);

const skin = ['#5b3417', '#6f4320', '#4a2a12', '#7b4b26'];
const people = [
  { slug: 'ireoluwa-fashgrey', bg: '#c9962b', cloth: '#2b1a05', s: 0, hair: `<path d="M245 330 C230 190 330 130 405 140 C500 150 560 220 552 330 C540 260 480 236 400 238 C320 238 262 268 245 330Z" fill="#1b1006"/>`, extra: '<path d="M300 372 h76 v36 a38 30 0 0 1 -76 0Z M424 372 h76 v36 a38 30 0 0 1 -76 0Z M376 384 h48" fill="none" stroke="#1b1006" stroke-width="8"/>' },
  { slug: 'halima-sadaukwen', bg: '#1f4d4f', cloth: '#b04a22', s: 1, hair: '<path d="M210 560 C170 300 270 130 400 130 C530 130 630 300 590 560 C560 640 520 660 500 650 C560 480 540 270 400 262 C260 270 240 480 300 650 C270 660 235 630 210 560Z" fill="#dca825"/>', extra: '<path d="M250 250 C330 190 470 190 550 250" fill="none" stroke="#b9861c" stroke-width="10"/>' },
  { slug: 'tamuno-ekwerigha', bg: '#8c5a24', cloth: '#efe2c2', s: 2, hair: '<path d="M250 300 C250 170 330 130 400 130 C480 130 552 176 550 300 L520 262 H280Z" fill="#14181b"/><path d="M262 430 C270 560 340 612 400 612 C460 612 530 560 538 430 C520 500 470 505 400 498 C330 505 280 500 262 430Z" fill="#14181b"/>', extra: '' },
  { slug: 'obiora-nwakandu', bg: '#3d6b52', cloth: '#d9a520', s: 3, hair: '<path d="M170 270 C230 236 570 236 630 270 C600 300 200 300 170 270Z" fill="#7a4d1c"/><path d="M268 262 C270 130 330 110 400 116 C470 110 530 130 532 262Z" fill="#94622a"/><path d="M267 236 H533 V262 H267Z" fill="#2b1a05"/>', extra: '' },
];
for (const p of people) {
  await page.setViewportSize({ width: 800, height: 1000 });
  await page.setContent(`<style>*{margin:0}</style><svg width="800" height="1000" viewBox="0 0 800 1000"><defs><linearGradient id="l" x1="0" x2="1"><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset=".5" stop-color="#000" stop-opacity=".2"/></linearGradient><radialGradient id="g" cx=".3" cy=".25"><stop offset="0" stop-color="#fff3c9" stop-opacity=".5"/><stop offset="1" stop-color="#fff3c9" stop-opacity="0"/></radialGradient></defs>
  <rect width="800" height="1000" fill="${p.bg}"/><rect width="800" height="1000" fill="url(#g)"/><g transform="translate(-60 40) scale(1.15)"><path d="M70 1000 C80 780 230 720 330 700 H470 C570 720 720 780 730 1000Z" fill="${p.cloth}"/><path d="M400 700 H470 C570 720 720 780 730 1000 H400Z" opacity=".18"/>
  <path d="M335 560 H465 V700 C465 750 335 750 335 700Z" fill="${skin[p.s]}"/><path d="M335 610 C370 660 440 660 465 600 V680 C440 700 370 700 335 680Z" opacity=".25"/>
  <path d="M262 380 C262 260 320 210 400 210 C480 210 538 260 538 380 C538 520 470 610 400 610 C330 610 262 520 262 380Z" fill="${skin[p.s]}"/><path d="M400 210 C480 210 538 260 538 380 C538 520 470 610 400 610Z" fill="url(#l)" opacity=".7"/>
  <path d="M400 390 C392 430 380 455 384 468 C392 478 410 478 416 468" fill="none" stroke="#1b1006" stroke-width="7" stroke-linecap="round" opacity=".55"/><path d="M316 392 q22 14 44 0 M440 392 q22 14 44 0" fill="none" stroke="#1b1006" stroke-width="9" stroke-linecap="round"/><path d="M304 352 q32 -22 62 -4 M434 348 q32 -18 62 4" fill="none" stroke="#1b1006" stroke-width="9" stroke-linecap="round"/>
  ${p.hair}<path d="M362 530 q38 26 76 0" fill="none" stroke="${p.slug.startsWith('tam') ? '#c98d6a' : '#1b1006'}" stroke-width="9" stroke-linecap="round"/>${p.extra}</g></svg>`);
  await toWebp(page, await page.screenshot(), [{ file: `authors/${p.slug}-800.webp`, w: 800 }, { file: `authors/${p.slug}-400.webp`, w: 400 }]);
}

const uri = async (f, t = 'webp') => `data:image/${t};base64,${await fs.readFile(`${root}/public/img/${f}`, 'base64')}`;
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<style>${await fontCss()}*{margin:0}body{width:1200px;height:630px;background:#171107 url(${await uri('scenes/room-1920.webp')}) center/cover;position:relative;overflow:hidden}</style><img src="${await uri('scenes/poster-salt-roads-north-1000.webp')}" style="position:absolute;right:20px;top:-10px;width:650px"><img src="data:image/png;base64,${logo}" style="position:absolute;left:20px;top:45px;width:540px">`);
await fs.writeFile(`${root}/public/img/brand/og.jpg`, await page.screenshot({ type: 'jpeg', quality: 84 }));
for (const [size, name] of [[32, 'favicon-32.png'], [180, 'apple-touch-icon.png'], [512, 'icon-512.png']]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}body{background:#171107;display:grid;place-items:center;height:100vh}</style><img src="${await uri('brand/mark.webp')}" style="width:${size < 64 ? 88 : 68}%">`);
  await fs.writeFile(`${root}/public/img/brand/${name}`, await page.screenshot());
}
await browser.close();
