// npm run screenshots [-- batch [page ...]]
// Captures every page of a batch at 390, 768 and 1440px, builds a gallery, and
// checks six widths for sideways scrolling, clipped text and console errors.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { pack } from '../src/lib/cookies.js';

// Example baskets and orders for the 1C pages, set as cookies.
const mixed = { i: [[13, 'physical', 1], [2, 'ebook', 1], [5, 'complete', 1]], c: '', g: null }, digital = { i: [[13, 'ebook', 1], [2, 'audiobook', 1]], c: 'WELCOME10', g: null };
const person = { name: 'Demo Reader', email: 'reader@example.com', recipient: 'Demo Reader', phone: '0800 000 0000', country: 'NG', state: 'Lagos', city: 'Ikeja', lga: 'Ikeja', address: '1 Example Street', landmark: 'Opposite the demo library', note: '' };
const order = (cart, s, p, extra = {}) => ({ n: 'AW-P20417', s, at: new Date().toISOString(), cart, d: person, m: cart === mixed ? 'lagos-standard' : '', p, t: cart === mixed ? 3800000 : 1440000, charge: p === 'paypal' ? { currency: 'USD', amount_minor: cart === mixed ? 2534 : 960 } : { currency: 'NGN', amount_minor: cart === mixed ? 3800000 : 1440000 }, ...extra });
const fill = (values) => async (page) => { for (const [k, v] of Object.entries(values)) await page.locator(`[name=${k}]`).fill(v); };

const BATCHES = { '1A': [
  { name: 'home', url: '/?scene=force', dark: true, hero: true, scale: { 390: 1.3, 768: 1.5 } }, { name: 'styleguide', url: '/styleguide', dark: true },
  { name: 'not-found', url: '/no-such-page', status: 404 },
], 'featured': [
  { name: 'home', url: '/?scene=force', dark: false, hero: true, scale: { 390: 1.3, 768: 1.5 } }, { name: 'book', url: '/books/no-excuses-no-miracles' }, { name: 'shop', url: '/shop' }, { name: 'category', url: '/categories/mind-and-society' },
  { name: 'book-3d', url: '/books/no-excuses-no-miracles?scene=force', viewport: true, act: async (page) => { await page.click('[data-show-view="3d"]'); await page.waitForSelector('.stage.is-live', { timeout: 45000 }); await page.waitForTimeout(2500); } },
], '1B': [
  { name: 'shop', url: '/shop', dark: true },
  { name: 'shop-filters', url: '/shop?format=ebook&category=fiction', act: async (page, width) => { if (width < 1000) { await page.click('[data-open=filters]'); await page.waitForTimeout(500); } }, viewport: true },
  { name: 'shop-list', url: '/shop?view=list&sort=price-low' }, { name: 'shop-empty', url: '/shop?q=submarine' },
  { name: 'category', url: '/categories/fiction' }, { name: 'collections', url: '/collections' }, { name: 'collection', url: '/collections/begin-again' },
  { name: 'book', url: '/books/salt-roads-north?format=complete', dark: true },
  { name: 'book-3d', url: '/books/what-the-river-lent-us?scene=force', viewport: true, act: async (page) => { await page.click('[data-show-view="3d"]'); await page.waitForSelector('.stage.is-live', { timeout: 45000 }); await page.waitForTimeout(2500); } },
  { name: 'book-sold-out', url: '/books/maps-my-mother-folded?format=physical' },
  { name: 'book-journal', url: '/books/what-the-river-lent-us/journal' }, { name: 'book-journal-empty', url: '/books/small-fires-kept/journal' },
  { name: 'journal', url: '/journal' }, { name: 'entry', url: '/journal/the-hill-behind-the-clinic' }, { name: 'entry-buyers', url: '/journal/low-water-notes' },
], '1C': [
  { name: 'cart', url: '/cart', dark: true, cookies: { cart: { ...mixed, g: { to: 'Demo Friend', msg: 'For the long train home.' } } } }, { name: 'cart-empty', url: '/cart' },
  { name: 'cart-problem', url: '/cart', cookies: { cart: { i: [[7, 'physical', 6]], c: 'HARMATTAN', g: null } } },
  { name: 'added', url: '/books/no-excuses-no-miracles', viewport: true, act: async (page) => { await page.click('[data-buy-btn]'); await page.waitForSelector('#cart-added[open]'); await page.waitForTimeout(500); } },
  { name: 'checkout-mixed', url: '/checkout', dark: true, cookies: { cart: mixed, order: order(mixed, 'pending', 'paystack') } },
  { name: 'checkout-digital-paypal', url: '/checkout', cookies: { cart: digital, order: order(digital, 'pending', 'paypal') } },
  { name: 'checkout-errors', url: '/checkout', cookies: { cart: { i: [[13, 'physical', 1]], c: '', g: null } }, status: 422, act: async (page) => { await page.click('button[value=pay]'); await page.waitForSelector('[data-errors]'); } },
  { name: 'pay-preview', url: '/checkout/pay', cookies: { order: order(digital, 'pending', 'paypal') } },
  { name: 'order-complete', url: '/order/complete', cookies: { order: order(mixed, 'paid', 'paypal') } },
  { name: 'track', url: '/track' }, { name: 'track-order', url: '/track', act: async (page) => { await fill({ number: 'AW-10241', email: 'reader@example.com' })(page); await page.click('main form button'); await page.waitForSelector('.steps'); } },
  { name: 'bulk', url: '/bulk-orders' }, { name: 'codes', url: '/bulk-orders/codes' }, { name: 'redeem', url: '/redeem' },
  { name: 'admin-payments', url: '/admin/settings/payments', dark: true },
], '1D': [
  { name: 'about', url: '/about' }, { name: 'authors', url: '/authors' }, { name: 'author', url: '/authors/duke-ofotare' }, { name: 'author-demo', url: '/authors/halima-sadaukwen' }, { name: 'contact', url: '/contact' }, { name: 'policy', url: '/policies/refunds' },
  { name: 'sign-in', url: '/sign-in' }, { name: 'register', url: '/register' }, { name: 'forgot', url: '/forgot-password' }, { name: 'reset', url: '/reset-password' }, { name: 'verify', url: '/verify-email' }, { name: 'unsubscribe', url: '/unsubscribe' },
  ...[['account', ''], ['library', '/library', true], ['orders', '/orders'], ['order', '/orders/AW-10241'], ['wishlist', '/wishlist'], ['reading-journal', '/journal'], ['addresses', '/addresses'], ['emails', '/emails'], ['security', '/security']].map(([name, u, dark]) => ({ name, url: `/account${u}`, dark, cookies: { viewer: { demo: 1 } } })),
], '1E': [
  ...[['dashboard', '', true], ['orders', '/orders'], ['order', '/orders/AW-10241'], ['customers', '/customers'], ['customer', '/customers/2'], ['books', '/books'], ['book', '/books/13'], ['journal', '/journal'], ['entry', '/journal/1'], ['pages', '/pages'], ['builder', '/pages/1', true], ['media', '/media'], ['emails', '/emails'], ['email', '/emails/3'], ['marketing', '/marketing'], ['reviews', '/reviews'], ['scripts', '/scripts'], ['users', '/users'], ['audit', '/audit'], ['settings', '/settings'], ['payments', '/settings/payments']].map(([name, u, dark]) => ({ name, url: `/admin${u}`, dark })),
  { name: 'refused', url: '/admin/audit', status: 403, cookies: { admin_role: { role: 'support' } } },
] };
const [batch = '1E', ...only] = process.argv.slice(2);
const limit = setTimeout(() => { console.error('Stopped after 100s'); process.exit(2); }, 100000);
limit.unref();
const pages = BATCHES[batch].filter((p) => !only.length || only.includes(p.name));
const root = path.resolve(import.meta.dirname, '..'), dir = path.join(root, 'screenshots', batch);
await fs.mkdir(dir, { recursive: true });

const { app } = await import('../src/app.js');
const server = app.listen(0); await new Promise((r) => { server.once('listening', r); });
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
// Chromium cannot paint a capture taller than 16384 device pixels, so long pages set `scale`.

async function visit(p, width, theme, scale, work, options = {}) {
  const t0 = Date.now(), context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : width < 1000 ? 1024 : 900 }, deviceScaleFactor: scale, colorScheme: theme, ...options });
  await context.addCookies(Object.entries(p.cookies || {}).map(([name, value]) => ({ name, value: pack(value), url: base })));
  const page = await context.newPage(), where = `${p.name} ${width}px ${theme}`;
  const report = (m) => problems.push(`${where}: ${m}`);
  page.on('pageerror', (e) => report(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !(p.status && m.text().includes(String(p.status)))) report(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !(r.url().includes(p.url) && r.status() === p.status)) report(`${r.status()} ${r.url()}`); });
  try {
    await page.goto(base + p.url, { waitUntil: 'load' });
    await page.evaluate(async () => { await document.fonts.ready; for (const i of document.images) i.loading = 'eager'; for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => { setTimeout(r, 40); }); } scrollTo(0, 0); await Promise.race([new Promise((r) => { setTimeout(r, 15000); }), Promise.all([...document.images].filter((i) => i.checkVisibility()).map((i) => i.decode().catch(() => {})))]); });
    await work(page, report);
  } catch (e) { report(e.message.split('\n')[0]); }
  await context.close().catch(() => {});
  if (process.env.TIMING) console.log(where, work.length > 1 ? 'layout' : 'shot', Math.round((Date.now() - t0) / 100) / 10);
}
const tasks = [];
for (const p of pages) {
  for (const theme of p.dark ? ['light', 'dark'] : ['light']) for (const width of [390, 768, 1440]) {
    tasks.push(() => visit(p, width, theme, p.scale?.[width] || 2, async (page) => {
      if (p.hero) { await page.waitForSelector('.stage.is-live', { timeout: 45000 }); await page.waitForTimeout(2500); }
      if (p.act) await p.act(page, width);
      await page.screenshot({ path: path.join(dir, `${p.name}-${width}${theme === 'dark' ? '-dark' : ''}.png`), fullPage: !p.viewport });
    }));
  }
  // One load, resized through every width: layout only, so no 3D scene.
  tasks.push(() => visit({ ...p, url: p.url.replace('?scene=force', '') }, 320, 'light', 1, async (page, report) => {
    if (p.act && p.status === 422) await p.act(page, 320);
    for (const width of [320, 360, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(150);
      const bad = await page.evaluate(() => {
        const out = [], w = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > w) out.push(`scrolls sideways by ${document.documentElement.scrollWidth - w}px`);
        for (const el of document.querySelectorAll('h1,h2,h3,p,a,button,label,dt,dd,span')) {
          if (!el.checkVisibility() || el.closest('.sr-only,.shelf,dialog:not(.filters),.skip,nav[aria-label=Subjects],nav[aria-label=Topics],nav[aria-label=Account]') || el.matches('.skip')) continue;
          const r = el.getBoundingClientRect(); if (r.width && (r.right > w + 1 || r.left < -1) && !el.closest('.fan')) out.push(`off screen: ${el.textContent.trim().slice(0, 40)}`);
          if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== 'inline' && el.clientWidth && !el.querySelector('img') && !el.closest('.fan,.book,.input')) out.push(`text overflows: ${el.textContent.trim().slice(0, 40)}`);
        }
        for (const el of document.querySelectorAll('a.btn,button,.nav-link,.input,.format,.chip,.tab,.icon-btn,.check,.link')) { const r = el.getBoundingClientRect(); if (r.width && el.checkVisibility() && Math.min(r.width, r.height) < 43.5) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${el.ariaLabel || el.textContent.trim().slice(0, 30)}`); }
        return [...new Set(out)];
      });
      bad.forEach((m) => report(`at ${width}px, ${m}`));
    }
  }, { reducedMotion: 'reduce' }));
}
let next = 0; const started = Date.now();
await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, async () => { while (next < tasks.length) await tasks[next++](); }));

const shots = new Set(await fs.readdir(dir));
const row = (p, sfx, label) => `<h2>${p.name}${label}</h2><div class="r">${[390, 768, 1440].map((w) => `${p.name}-${w}${sfx}.png`).filter((f) => shots.has(f)).map((f) => `<figure><figcaption>${f}</figcaption><a href="${f}"><img loading="lazy" src="${f}"></a></figure>`).join('')}</div>`;
await fs.writeFile(path.join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Batch ${batch}</title><style>body{margin:0;padding:2rem;background:#f3eee0;color:#221804;font:16px/1.5 system-ui}.r{display:grid;grid-template-columns:390fr 768fr 1440fr;gap:1rem;align-items:start}figure{margin:0}img{width:100%;border:1px solid #b9a87c}</style><h1>Batch ${batch}</h1>${BATCHES[batch].map((p) => row(p, '', '') + (p.dark ? row(p, '-dark', ', dark') : '')).join('')}`);
await browser.close(); server.close();
console.log(`${tasks.length} checks in ${Math.round((Date.now() - started) / 1000)}s. Gallery: screenshots/${batch}/index.html`);
console.log(problems.length ? `${problems.length} problems:\n${problems.join('\n')}` : 'No sideways scrolling, clipped text, small targets or console errors.');
process.exit(problems.length ? 1 : 0);
