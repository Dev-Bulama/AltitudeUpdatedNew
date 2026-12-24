// Draws the demo covers, spines, backs and foil masks. Output is committed,
// so this only runs when the demo art changes: npm run art
import { launch, fontCss, toWebp, root } from './lib.js';
import { books, authors, bookFormats } from '../../src/data/demo/catalogue.js';
import fs from 'node:fs/promises';

const G = '#e3bb3f', range = (n) => [...Array(n).keys()];
const circle = (cx, cy, r, a) => `<circle cx="${cx}" cy="${cy}" r="${r}" ${a}/>`;
const wave = (y, amp, len, ph, h = 1200) => {
  let d = `M0 ${y + Math.sin(ph) * amp}`;
  for (let x = 20; x <= 800; x += 20) d += ` L${x} ${(y + Math.sin(x / len + ph) * amp + Math.sin(x / len * 2.3 + ph * 2) * amp * 0.35).toFixed(1)}`;
  return h ? `${d} L800 ${h} L0 ${h} Z` : d;
};

// Each entry: bg, ink (type colour), font, art (SVG), title and author CSS.
const A = {
  1: { bg: '#2b1a05', ink: G, font: 'Marcellus', foilType: 1, back: '#2b1a05',
    title: 'top:92px;left:60px;right:60px;text-align:center;font-size:104px;line-height:1.02;text-transform:uppercase;letter-spacing:.02em',
    author: 'bottom:64px;left:0;right:0;text-align:center;font-size:32px;letter-spacing:.12em;text-transform:uppercase',
    art: () => `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d1103"/><stop offset=".55" stop-color="#6b430c"/><stop offset=".72" stop-color="#c98a24"/></linearGradient></defs>
      <rect width="800" height="1200" fill="url(#s)"/>${circle(400, 500, 104, `fill="${G}" class="foil"`)}
      ${[['M0 800 L150 690 L260 760 L400 560 L540 740 L660 650 L800 780 V1200 H0Z', '#8a5a14'], ['M0 900 L120 810 L250 880 L420 700 L560 860 L700 770 L800 850 V1200 H0Z', '#5e3a0b'], ['M0 1000 L180 880 L300 960 L470 820 L640 980 L800 890 V1200 H0Z', '#3a2307'], ['M0 1090 L200 990 L390 1060 L560 960 L800 1070 V1200 H0Z', '#1f1203']].map(([d, f]) => `<path d="${d}" fill="${f}"/>`).join('')}
      <path d="M400 560 L420 640 L392 690 L436 760 L402 830 L470 905 L420 985 L505 1040" fill="none" stroke="${G}" stroke-width="5" class="foil-line"/>` },
  2: { bg: '#b04a22', ink: '#fbe6c8', font: 'Gloock', back: '#7d2f14',
    title: 'top:70px;left:58px;font-size:150px;line-height:.92;width:600px',
    author: 'top:548px;left:64px;font-size:34px',
    art: () => `<rect width="800" height="1200" fill="#bd5226"/>${circle(590, 640, 190, 'fill="#efb257"')}
      <path d="${wave(720, 60, 190, 0.6)}" fill="#8f3817"/><path d="${wave(840, 70, 230, 2.4)}" fill="#6b270f"/>
      ${range(9).map((i) => `<path d="${wave(870 + i * 34, 66 - i * 4, 230 + i * 8, 2.4 + i * 0.07, 0)}" fill="none" stroke="#8f3817" stroke-width="3" opacity="${1 - i * 0.09}"/>`).join('')}
      ${range(41).map((i) => { if (i === 27) return ''; const x = 24 + i * 18.8, y = 720 + Math.sin(x / 190 + 0.6) * 60 + Math.sin(x / 190 * 2.3 + 1.2) * 21 - 13; return circle(x, y.toFixed(1), 6.5, `fill="${G}" class="foil"`); }).join('')}` },
  3: { bg: '#0d282e', ink: '#f1d98a', font: 'Italiana', back: '#0d282e',
    title: 'top:66px;left:60px;right:40px;font-size:112px;line-height:1',
    author: 'top:304px;left:64px;font-size:34px;letter-spacing:.04em',
    art: () => `<rect width="800" height="1200" fill="#12343b"/><path d="M90 1200 V600 L400 440 L710 600 V1200Z" fill="#091d22"/><path d="M60 614 L400 432 L740 614" fill="none" stroke="#1d4d57" stroke-width="12"/>
      <defs><radialGradient id="l"><stop offset="0" stop-color="#ffe9a6"/><stop offset=".5" stop-color="#e3a72f"/><stop offset="1" stop-color="#a8640f"/></radialGradient></defs>
      ${range(9).map((i) => { const x = 180 + (i % 3) * 165, y = 640 + Math.floor(i / 3) * 170, off = i === 5; return `<rect x="${x}" y="${y}" width="110" height="126" rx="55 " fill="${off ? '#0d282e' : 'url(#l)'}"/><rect x="${x}" y="${y + 60}" width="110" height="66" fill="${off ? '#0d282e' : 'url(#l)'}"/>
      <path d="M${x} ${y + 126} V${y + 55} a55 55 0 0 1 110 0 V${y + 126}Z M${x + 55} ${y} V${y + 126} M${x} ${y + 64} H${x + 110}" fill="none" stroke="${G}" stroke-width="4" class="foil-line"/>`; }).join('')}` },
  4: { bg: '#2f6f78', ink: '#10333a', font: 'DM Serif Display', back: '#2f6f78',
    title: 'bottom:130px;left:56px;font-size:128px;line-height:.92;width:680px',
    author: 'bottom:62px;left:62px;font-size:34px',
    art: () => `<rect width="800" height="1200" fill="#a9ccc9"/>${range(11).map((i) => `<ellipse cx="560" cy="300" rx="${70 + i * 62}" ry="${46 + i * 47}" transform="rotate(-18 560 300)" fill="none" stroke="#2f6f78" stroke-width="${i % 3 ? 3 : 8}"/>`).join('')}${circle(560, 300, 34, 'fill="#e0932c"')}
      ${range(60).map((i) => `<path d="M${(i * 137) % 800} ${500 + (i * 71) % 170} l-14 44" stroke="#2f6f78" stroke-width="5" stroke-linecap="round"/>`).join('')}<rect y="712" width="800" height="488" fill="#a9ccc9"/>` },
  5: { bg: '#dca825', ink: '#1c1404', font: 'Bebas Neue', back: '#dca825',
    title: 'bottom:128px;left:52px;font-size:190px;line-height:.84;width:720px',
    author: 'bottom:58px;left:58px;font-size:44px;letter-spacing:.03em',
    art: () => `<rect width="800" height="1200" fill="#dca825"/>${circle(400, 330, 250, 'fill="#1c1404"')}${range(60).map((i) => { const a = i * 6 * Math.PI / 180, l = i % 5 ? 14 : 38; return `<path d="M${400 + Math.sin(a) * 228} ${330 - Math.cos(a) * 228} L${400 + Math.sin(a) * (228 - l)} ${330 - Math.cos(a) * (228 - l)}" stroke="#dca825" stroke-width="${i % 5 ? 4 : 9}"/>`; }).join('')}
      <path d="M400 330 V178" stroke="#f7e6ae" stroke-width="16" stroke-linecap="round"/>${circle(400, 330, 20, 'fill="#f7e6ae"')}` },
  6: { bg: '#7c1f1a', ink: '#f6dfc3', font: 'Young Serif', back: '#7c1f1a',
    title: 'top:84px;left:60px;font-size:124px;line-height:1;width:640px',
    author: 'top:470px;left:66px;font-size:34px',
    art: () => `<rect width="800" height="1200" fill="#7c1f1a"/>${range(9).map((i) => { const x = 92 + i * 77, lit = i === 6; return `<rect x="${x - 8}" y="${lit ? 770 : 800 + (i % 3) * 16}" width="16" height="500" fill="#dcb68a"/>${lit ? '' : `<ellipse cx="${x}" cy="${800 + (i % 3) * 16}" rx="17" ry="27" fill="#2c0906"/>`}`; }).join('')}
      <path d="M554 800 C480 740 520 660 556 580 C590 660 640 720 554 800Z" fill="#e9a02e"/><path d="M555 792 C516 750 536 706 556 664 C576 706 596 748 555 792Z" fill="#fff0c0"/>` },
  7: { bg: '#1f4d3a', ink: '#f0e7c9', font: 'Gloock', back: '#163b2c',
    title: 'top:66px;left:58px;font-size:122px;line-height:.96;width:640px',
    author: 'top:434px;left:64px;font-size:34px',
    art: () => `<rect width="800" height="1200" fill="#1f4d3a"/><path d="M800 520 C520 560 420 640 560 720 S760 860 420 900 S60 1010 0 1200 H470 C520 1080 800 1040 800 900Z" fill="#8fb8a0"/>
      <path d="M800 560 C560 590 480 650 600 720 S790 870 460 925 S130 1040 90 1200" fill="none" stroke="${G}" stroke-width="7" class="foil-line"/><path d="M800 600 C620 620 540 660 640 725 S800 880 520 950 S230 1070 200 1200" fill="none" stroke="#d6e4d2" stroke-width="3"/>
      <path d="M232 700 V590 L262 520 L292 590 V640 H400 L420 700Z" fill="#0d261b"/><path d="M262 520 V476 M246 492 H278" stroke="#0d261b" stroke-width="8"/><path d="M190 704 H470 M220 722 H430 M250 740 H400" stroke="#8fb8a0" stroke-width="5"/>` },
  8: { bg: '#e6dcc4', ink: '#2a2416', font: 'Marcellus', back: '#e6dcc4',
    title: 'top:80px;left:66px;font-size:104px;line-height:1.04;width:660px',
    author: 'bottom:56px;left:68px;font-size:32px;letter-spacing:.04em',
    art: () => `<rect width="800" height="1200" fill="#e6dcc4"/>${range(14).map((i) => `<path d="M0 ${560 + i * 40} H800" stroke="#b9a87c" stroke-width="2"/>`).join('')}<path d="M560 540 V1090 M680 540 V1090" stroke="#a5381f" stroke-width="3"/>
      ${range(12).map((r) => range(3 + (r * 7) % 9).map((k) => `<path d="${k % 5 === 4 ? `M${70 + (k - 4) * 26 - 8} ${592 + r * 40} L${70 + k * 26} ${570 + r * 40}` : `M${74 + k * 26} ${567 + r * 40} v26`}" stroke="#2a2416" stroke-width="5" stroke-linecap="round"/>`).join('')).join('')}${circle(620, 780, 44, 'fill="#dca825"')}` },
  9: { bg: '#c9793a', ink: '#3a1a08', font: 'Caprasimo', back: '#c9793a',
    title: 'top:62px;left:54px;font-size:120px;line-height:.98;width:660px',
    author: 'bottom:56px;left:60px;font-size:36px',
    art: () => `<rect width="800" height="1200" fill="#dd9250"/>${range(24).map((i) => { const x = (i % 4) * 200, y = Math.floor(i / 4) * 200, k = (i + Math.floor(i / 4)) % 2; return `<rect x="${x}" y="${y}" width="200" height="200" fill="${k ? '#e7a463' : '#d6873f'}"/><path d="M${x} ${y} h200 v200Z" fill="#fff" opacity="${k ? 0.1 : 0.03}"/>`; }).join('')}
      <path d="M60 1040 C200 900 120 760 300 740 S420 900 560 840 S640 660 760 600" fill="none" stroke="#3a1a08" stroke-width="9" stroke-dasharray="26 18"/><path d="M0 700 C180 640 260 1000 460 980 S700 1100 800 1000" fill="none" stroke="#2f6f78" stroke-width="16"/>${circle(60, 1040, 18, 'fill="#3a1a08"')}<path d="M730 570 l60 60 M790 570 l-60 60" stroke="#8c1f12" stroke-width="14"/>` },
  10: { bg: '#b9562a', ink: '#2c1006', font: 'DM Serif Display', back: '#b9562a',
    title: 'top:64px;left:56px;font-size:132px;line-height:.94;width:700px',
    author: 'bottom:52px;left:60px;font-size:34px;color:#fbe3b8',
    art: () => `<rect width="800" height="1200" fill="#f3cf86"/>${['#f0bb62', '#eaa347', '#e08a38', '#d0702f', '#b9562a', '#963f22', '#6f2c1b', '#471a12'].map((c, i) => `<rect y="${600 + i * (30 + i * 9)}" width="800" height="700" fill="${c}"/>`).join('')}<path d="M190 688 a210 210 0 0 1 420 0Z" fill="#fff3cf"/>` },
  11: { bg: '#3b2c4f', ink: '#f2e3c6', font: 'Young Serif', back: '#3b2c4f',
    title: 'top:66px;left:58px;font-size:100px;line-height:1.02;width:690px',
    author: 'bottom:52px;left:62px;font-size:34px',
    art: () => `<rect width="800" height="1200" fill="#3b2c4f"/><g transform="translate(400 740) scale(.94)">${range(12).map((i) => `<g transform="rotate(${i * 30})"><rect x="-42" y="-332" width="84" height="74" rx="14" fill="${i === 4 ? '#e3bb3f' : '#8a6fa8'}"/><rect x="-42" y="-346" width="84" height="16" rx="8" fill="${i === 4 ? '#f2e3c6' : '#c4add9'}"/></g>`).join('')}<circle r="236" fill="#c98d52"/><circle r="214" fill="none" stroke="#a86f38" stroke-width="3"/><circle r="150" fill="none" stroke="#a86f38" stroke-width="2"/><circle r="66" fill="#23182f"/><circle r="20" fill="#8a6fa8"/><path d="M60 -20 L108 -46" stroke="#23182f" stroke-width="22" stroke-linecap="round"/></g>` },
  12: { bg: '#14182b', ink: '#f4e3b2', font: 'Bebas Neue', back: '#14182b',
    title: 'top:62px;left:54px;font-size:186px;line-height:.85;width:700px',
    author: 'bottom:54px;left:58px;font-size:42px;letter-spacing:.03em',
    art: () => `<rect width="800" height="1200" fill="#14182b"/>${range(40).map((i) => circle((i * 211) % 800, 560 + (i * 97) % 200, i % 4 ? 2 : 4, 'fill="#8088ab"')).join('')}<g transform="rotate(-9 400 900)"><rect x="-120" y="790" width="1100" height="190" fill="#2a3152"/><rect x="-120" y="790" width="1100" height="14" fill="#dca825"/>
      ${range(12).map((i) => `<rect x="${-62 + i * 78}" y="828" width="56" height="78" rx="6" fill="${i === 8 ? '#0c0f1d' : '#f2c04b'}"/>${i === 8 ? '' : `<circle cx="${-34 + i * 78 + (i % 3) * 5 - 5}" cy="872" r="12" fill="#5c3a0a"/><path d="M${-54 + i * 78 + (i % 3) * 5 - 1} 906 a18 22 0 0 1 36 0Z" fill="#5c3a0a"/>`}`).join('')}<rect x="-120" y="996" width="1100" height="6" fill="#59608a"/></g><path d="${wave(1080, 16, 140, 1)}" fill="#0a0c17"/>` },
};

const mark = await fs.readFile(`${root}/brand/logo.png`, 'base64');
const css = `${await fontCss()}*{box-sizing:border-box;margin:0}body{width:800px;height:1200px;overflow:hidden;position:relative}svg{position:absolute;inset:0}.t,.a{position:absolute;text-wrap:balance}
.tex{position:absolute;inset:0;background:linear-gradient(100deg,rgba(0,0,0,.22),rgba(255,255,255,.12) 2.4%,rgba(0,0,0,.14) 3.6%,transparent 6%,transparent 88%,rgba(0,0,0,.1));mix-blend-mode:multiply}
.mask,.mask .bg{background:#000!important}.mask svg *{fill:#000!important;stroke:none!important}.mask .foil{fill:#fff!important}.mask .foil-line{stroke:#fff!important;fill:none!important}.mask .t,.mask .a{color:#000!important}.mask.ft .t,.mask.ft .a{color:#fff!important}.mask .tex{display:none}`;
const html = (body, cls = '', st = '') => `<style>${css}</style><body class="${cls}" style="${st}">${body}`;

const browser = await launch();
await Promise.all([0, 1, 2, 3].map(async (lane) => {
  const page = await browser.newPage({ viewport: { width: 800, height: 1200 } });
  const shot = async (w, h, markup) => { await page.setViewportSize({ width: w, height: h }); await page.setContent(markup); await page.evaluate(() => document.fonts.ready); return page.screenshot(); };
  for (const book of books.filter((b, i) => i % 4 === lane && !b.supplied_cover)) {
    const c = A[book.id], who = authors.find((a) => a.id === book.authors[0]).name, s = `covers/${book.slug}`;
    const front = `<svg viewBox="0 0 800 1200" width="800" height="1200">${c.art()}</svg><div class="t" style="font-family:'${c.font}';color:${c.ink};${c.title}">${book.title}</div><div class="a" style="font-family:'${c.font}';color:${c.ink};${c.author}">${who}</div><div class="tex"></div>`;
    await toWebp(page, await shot(800, 1200, html(front)), [{ file: `${s}-800.webp`, w: 800 }, { file: `${s}-400.webp`, w: 400 }, { file: `${s}-200.webp`, w: 200 }]);
    await toWebp(page, await shot(800, 1200, html(front, `mask ${c.foilType ? 'ft' : ''}`)), [{ file: `${s}-foil.webp`, w: 512, h: 768 }], 0.8);
    const pages = bookFormats.find((f) => f.book_id === book.id && f.type === 'physical').pages, sw = Math.round(80 + pages * 0.22);
    const spineInk = c.ink, size = book.title.length > 20 ? 46 : 56;
    await toWebp(page, await shot(sw, 1200, html(`<div class="bg" style="position:absolute;inset:0;background:${c.back}"></div><div style="position:absolute;left:50%;top:0;height:1200px;writing-mode:vertical-rl;transform:translateX(-50%);display:flex;justify-content:space-between;align-items:center;padding:60px 0 56px;color:${spineInk};font-family:'${c.font}';white-space:nowrap"><span style="font-size:${size}px">${book.title}</span><span style="font-size:32px">${who.split(' ').at(-1)}</span></div>`, '', 'width:auto')), [{ file: `${s}-spine.webp`, w: sw }]);
    await toWebp(page, await shot(800, 1200, html(`<div style="position:absolute;inset:0;background:${c.back}"></div><div style="position:absolute;inset:110px 90px;color:${c.ink};font-family:'${c.font}'"><p style="font-size:62px;line-height:1.12;text-wrap:balance">${book.hook}</p><p style="font:400 27px/1.5 'Space Grotesk';margin-top:48px;opacity:.85">A demonstration title made for the Altitude Within preview store. The author, the story and every word on this jacket are invented.</p></div><div style="position:absolute;left:90px;bottom:96px;width:92px;height:69px;overflow:hidden;filter:${[4, 5, 8, 9].includes(book.id) ? 'brightness(.25)' : 'none'}"><img src="data:image/png;base64,${mark}" style="position:absolute;width:250px;left:-79px;top:-39px"></div>`)), [{ file: `${s}-back.webp`, w: 600 }]);
  }
}));
await browser.close();
