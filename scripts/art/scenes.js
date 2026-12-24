// Renders hero posters, still lifes and the bookshop backdrop from the same 3D
// book used on the site. Usage: node scripts/art/scenes.js [name ...]
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { launch, root, toWebp } from './lib.js';
import { listBooksForArt } from './scene-data.js';

const { outputFiles } = await build({ entryPoints: [path.join(root, 'scripts/art/scene-client.js')], bundle: true, format: 'iife', write: false });
const js = outputFiles[0].text, only = process.argv.slice(2);
const font = await fs.readFile(path.join(root, 'src/fonts/newsreader-display-latin.woff2'), 'base64');
const data = listBooksForArt();

const jobs = [
  ...[1, 2, 3, 7, 13].map((id) => ({ name: 'poster', args: [id], w: 1000, h: 1000, out: (b) => [{ file: `scenes/poster-${b}-1000.webp`, w: 1000 }, { file: `scenes/poster-${b}-600.webp`, w: 600 }] })),
  { name: 'complete', args: [13], w: 1500, h: 1100, out: () => [{ file: 'scenes/complete-1200.webp', w: 1200 }, { file: 'scenes/complete-640.webp', w: 640 }] },
  ...['physical', 'ebook', 'audiobook'].map((k) => ({ name: 'format', args: [k], w: 900, h: 700, out: () => [{ file: `scenes/format-${k}-640.webp`, w: 640 }] })),
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ name: 'still', args: [n], w: 1400, h: 1000, out: () => [{ file: `scenes/journal-${n}-1200.webp`, w: 1200 }, { file: `scenes/journal-${n}-480.webp`, w: 480 }] })),
  { name: 'room', args: [], w: 1920, h: 1000, out: () => [{ file: 'scenes/room-1920.webp', w: 1920 }, { file: 'scenes/room-900.webp', w: 900, h: 1000, crop: { x: 900, y: 0, w: 900, h: 1000 } }] },
].filter((j) => !only.length || only.includes(j.name));

const browser = await launch();
let next = 0;
await Promise.all([0, 1, 2].map(async () => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('scene error', e.message)); page.on('console', (m) => m.type() === 'error' && console.error(m.text()));
  await page.route('http://art.local/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/') return route.fulfill({ contentType: 'text/html', body: `<style>@font-face{font-family:'Newsreader';font-weight:400 600;src:url(data:font/woff2;base64,${font})}</style><body><script>${js.replaceAll('</script', '<\\/script')}</script>` });
    return route.fulfill({ path: path.join(root, 'public', p) });
  });
  await page.goto('http://art.local/');
  while (next < jobs.length) {
    const job = jobs[next++];
    const url = await page.evaluate(async ([job, data]) => { await document.fonts.load('500 40px "Newsreader"'); return window.scenes[job.name](data, job.w, job.h, ...job.args); }, [{ name: job.name, w: job.w, h: job.h, args: job.args }, data]);
    await toWebp(page, url, job.out(job.name === 'poster' ? data.find((b) => b.id === job.args[0]).slug : null), 0.84);
  }
}));
await browser.close();
