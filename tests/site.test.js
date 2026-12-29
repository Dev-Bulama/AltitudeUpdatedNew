import fs from 'node:fs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { readManifest, sourceHash } from '../scripts/build.js';
import { app } from '../src/app.js';
import { bookFormats, books, authors } from '../src/data/demo/catalogue.js';
import { journalEntries, pages } from '../src/data/demo/content.js';
import { getEntry } from '../src/services/content.js';
import { money } from '../src/lib/format.js';
import { getBook, getBooksByIds, listBooks, searchBooks } from '../src/services/catalogue.js';

const onSale = books.filter((b) => b.status === 'published');
describe('pages', () => {
  it('renders the home page with every visible section', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    for (const s of pages[0].sections) expect(res.text).toContain(`id="${s.id}"`);
    expect(res.text.match(/<h1/g)).toHaveLength(1);
  });
  it('serves every image and asset the home page refers to', async () => {
    const { text } = await request(app).get('/');
    const urls = new Set([...text.matchAll(/(?:src|href)="(\/(?:img|build)\/[^"]+)"/g)].map((m) => m[1]));
    for (const m of text.matchAll(/srcset="([^"]+)"/g)) m[1].split(',').forEach((u) => urls.add(u.trim().split(' ')[0]));
    for (const m of text.matchAll(/&#34;(\/img\/[^&]+\.webp)&#34;/g)) urls.add(m[1]);
    expect(urls.size).toBeGreaterThan(40);
    for (const u of urls) expect(fs.existsSync(`public${u}`), u).toBe(true);
  });
  it('gives no dead ends from the menus', async () => {
    const { text } = await request(app).get('/');
    const links = new Set([...text.matchAll(/href="(\/[^"#]*)"/g)].map((m) => m[1]).filter((u) => !/^\/(img|build)/.test(u)));
    for (const u of links) expect((await request(app).get(u)).status, u).toBeLessThan(400);
  });
  it('returns a branded 404 and a health check', async () => {
    const res = await request(app).get('/no-such-page');
    expect(res.status).toBe(404); expect(res.text).toContain('not on our shelves');
    expect((await request(app).get('/health')).body).toEqual({ status: 'ok', database: 'not set up' });
  });
  it('survives malformed URLs', async () => {
    expect((await request(app).get('/%E0%A4%A')).status).toBeLessThan(500);
    expect((await request(app).get('/img/%E0%A4%A')).status).toBeLessThan(500);
  });
  it('remembers the theme and sends a strict policy', async () => {
    const res = await request(app).get('/').set('Cookie', 'theme=dark');
    expect(res.text).toContain('data-theme="dark"');
    expect(res.headers['content-security-policy']).toMatch(/script-src 'self' 'sha256-[^']+';/);
  });
});

describe('search and newsletter', () => {
  it('finds books by title and author, and escapes the query', async () => {
    expect((await searchBooks('river halima')).map((b) => b.slug)).toEqual(['what-the-river-lent-us']);
    const res = await request(app).get('/search/suggest').query({ q: '<script>x' });
    expect(res.text).not.toContain('<script>');
  });
  it('checks the email address and the origin', async () => {
    const post = (email, h = {}) => request(app).post('/newsletter').set({ Accept: 'application/json', ...h }).type('form').send({ email, agree: '1' });
    expect((await post('reader@example.com')).status).toBe(200);
    expect((await post('nope')).status).toBe(422);
    expect((await post('reader@example.com', { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  });
});

describe('demo data', () => {
  it('meets the brief and is marked as demo', () => {
    expect(books.length).toBeGreaterThanOrEqual(12); expect(authors.length).toBeGreaterThanOrEqual(4); expect(journalEntries.length).toBeGreaterThanOrEqual(6);
    for (const row of [...books, ...authors, ...journalEntries]) expect(row.is_demo, row.slug).toBe(!(['no-excuses-no-miracles', 'duke-ofotare'].includes(row.slug) || row.id > 100));
  });
  it('keeps money as whole kobo and shows the exact bundle saving', async () => {
    for (const f of bookFormats) expect(Number.isInteger(f.price_kobo)).toBe(true);
    const [river] = await getBooksByIds([7]);
    expect(river.formats.find((f) => f.type === 'complete').saving_kobo).toBe(550000);
    expect(money(1250000)).toBe('₦12,500');
  });
  it('never makes a Complete Edition dearer than its parts', async () => {
    for (const b of await getBooksByIds(books.map((x) => x.id))) for (const f of b.formats) if (f.type === 'complete') expect(f.saving_kobo).toBeGreaterThan(0);
  });
});

describe('colour contrast (WCAG AA)', () => {
  const css = fs.readFileSync('src/styles/tokens.css', 'utf8');
  const themes = Object.fromEntries([...css.matchAll(/^([^{}\n]+) \{([^}]+)\}/gm)].map((m) => [m[1].trim(), Object.fromEntries([...m[2].matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((v) => [v[1], v[2]]))]));
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const mix = (a, b, p) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('')}`;
  it('holds on the tint taken from every cover', () => {
    for (const [name, t] of Object.entries(themes).filter(([n]) => n !== '.goldfield')) for (const b of books) {
      const top = mix(mix(b.cover_color, '#ddb332', 0.45), t.bg, 0.24);
      for (const fg of [t.ink, mix(t.ink, t.bg, 0.82), t['accent-text']]) expect(ratio(fg, top), `${b.title}, ${name}, ${fg}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const b of books) expect(ratio('#f7efdc', mix(b.cover_color, '#171107', 0.58)), `collection header, ${b.title}`).toBeGreaterThanOrEqual(3);
  });
  for (const [name, t] of Object.entries(themes)) it(name, () => {
    for (const fg of ['ink', 'muted', 'accent-text', 'success', 'warning', 'danger']) for (const bg of ['bg', 'raised', 'sunken']) expect(ratio(t[fg], t[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t['btn-ink'], t.btn), 'button').toBeGreaterThanOrEqual(4.5);
    for (const bg of ['bg', 'raised']) expect(ratio(t.control, t[bg]), `control on ${bg}`).toBeGreaterThanOrEqual(3);
  });
});

describe('shop', () => {
  it('filters by format and price together, using that format’s price', async () => {
    const { items } = await listBooks({ format: ['ebook'], max: 400000 });
    expect(items.length).toBeGreaterThan(0);
    for (const b of items) { const e = b.formats.find((f) => f.type === 'ebook'); expect(b.list_price_kobo).toBe(e.current_price_kobo); expect(e.current_price_kobo).toBeLessThanOrEqual(400000); }
  });
  it('hides sold-out print when asked, and pages without gaps or repeats', async () => {
    expect((await listBooks({ format: ['physical'], available: true })).items.some((b) => b.id === 9)).toBe(false);
    const first = await listBooks({ sort: 'title' }), rest = await listBooks({ sort: 'title', page: 2 });
    expect(new Set([...first.items, ...rest.items].map((b) => b.id)).size).toBe(onSale.length);
  });
  it('sorts by price in both directions', async () => {
    const prices = async (sort) => (await listBooks({ sort })).items.map((b) => b.list_price_kobo);
    const low = await prices('price-low'), high = await prices('price-high');
    expect(low).toEqual([...low].sort((a, b) => a - b)); expect(high).toEqual([...high].sort((a, b) => b - a));
  });
  it('keeps filters in links and ignores nonsense', async () => {
    const res = await request(app).get('/shop?format=ebook&sort=title');
    expect(res.text).toMatch(/href="\/shop\?format=ebook&#38;sort=title&#38;page=2"|href="\/shop\?format=ebook&amp;sort=title&amp;page=2"/);
    for (const q of ['format=bad', 'min=abc&max=-4', 'page=-1', 'page=99999', 'sort[]=x', 'q[a]=b', 'rating=9', 'category=__proto__', 'format=constructor']) expect((await request(app).get(`/shop?${q}`)).status, q).toBe(200);
  });
  it('404s for unknown slugs', async () => {
    for (const u of ['/books/x', '/books/x/blog', '/categories/x', '/collections/x', '/blog/x']) expect((await request(app).get(u)).status, u).toBe(404);
  });
});

describe('book pages', () => {
  it('render for every title with one h1 and valid structured data', async () => {
    for (const b of onSale) {
      const { status, text } = await request(app).get(`/books/${b.slug}`);
      expect(status, b.slug).toBe(200); expect(text.match(/<h1/g)).toHaveLength(1);
      const ld = JSON.parse(text.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/)[1]);
      expect(JSON.stringify(ld)).toContain('"priceCurrency":"NGN"'); expect(JSON.stringify(ld)).not.toContain('aggregateRating');
    }
  });
  it('open on the format in the link', async () => {
    const { text } = await request(app).get('/books/salt-roads-north?format=audiobook');
    expect(text).toMatch(/value="audiobook" checked/);
  });
  it('put the admin’s related books first and never the book itself', async () => {
    for (const b of onSale) { const { related } = await getBook(b.slug); expect(related.slice(0, b.related.length).map((r) => r.id)).toEqual(b.related); expect(related).toHaveLength(6); expect(related.some((r) => r.id === b.id)).toBe(false); }
  });
  it('link only to pages that exist', async () => {
    const seen = new Set();
    for (const page of ['/shop', '/collections', '/books/the-quiet-ascent', '/blog', '/blog/low-water-notes']) {
      for (const m of (await request(app).get(page)).text.matchAll(/href="(\/[^"#]*)"/g)) seen.add(m[1].replace(/&(amp|#38);/g, '&'));
    }
    for (const u of seen) if (!/^\/(img|build)/.test(u)) expect((await request(app).get(u)).status, u).toBeLessThan(400);
  });
});

describe('the featured title', () => {
  it('leads the hero and the shop, and shows no invented facts', async () => {
    expect((await request(app).get('/')).text.match(/hero-title">([^<]+)/)[1]).toBe('No Excuses. No Miracles.');
    expect((await listBooks()).items[0].slug).toBe('no-excuses-no-miracles');
    const { text } = await request(app).get('/books/no-excuses-no-miracles');
    expect(text.replace(/ data-book="[^"]*"/, '')).not.toMatch(/null|undefined|NaN|>Published<|0 min/);
  });
});

describe('blog', () => {
  it('lists every public page once in the sitemap, and only pages that open', async () => {
    const r = await request(app).get('/sitemap.xml'), all = [...r.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname); expect(r.headers['content-type']).toMatch(/xml/); expect(new Set(all).size).toBe(all.length);
    for (const u of ['/', '/shop', '/contact', '/audit', '/policies/delivery', '/books/no-excuses-no-miracles', '/authors/duke-ofotare', '/categories/mind-and-society']) expect(all).toContain(u); expect(all.join(' ')).not.toMatch(/(^| )\/(admin|account|cart|checkout|styleguide|home)/);
    for (const u of all) { const p = await request(app).get(u); expect(p.status, u).toBe(200); expect(p.text, u).not.toContain('name="robots"'); expect(new URL(/rel="canonical" href="([^"]+)"/.exec(p.text)[1]).pathname, u).toBe(u); }
    const robots = (await request(app).get('/robots.txt')).text; expect(robots).toMatch(/Disallow: \/admin\n/); expect(robots).toMatch(/Sitemap: http[^\n]+\/sitemap\.xml\n/); for (const u of all) for (const [, no] of robots.matchAll(/Disallow: (\S+)/g)) expect(u.startsWith(no), u).toBe(false);
    const old = await request(app).get('/wp-sitemap.xml'); expect([old.status, old.headers.location]).toEqual([301, '/sitemap.xml']);
  }, 30000);
  it('sends old journal addresses to the blog', async () => {
    for (const [from, to] of [['/journal', '/blog'], ['/journal?tag=family', '/blog?tag=family'], ['/journal/low-water-notes', '/blog/low-water-notes'], ['/books/no-excuses-no-miracles/journal', '/books/no-excuses-no-miracles/blog'], ['/news', '/blog']]) { const r = await request(app).get(from); expect([r.status, r.headers.location], from).toEqual([301, to]); }
    const { text } = await request(app).get('/'); expect(text).toContain('href="/blog"'); expect(text).not.toContain('href="/journal"');
  });
  it('turns marked words into links and nothing else', async () => {
    const { linked } = await import('../src/lib/format.js'); expect(linked('See [FAQ](#s3) & <b>')).toMatch(/^See <a class="[^"]+" href="#s3">FAQ<\/a> &#38; &#60;b&#62;$/);
    for (const bad of ['[x](javascript:alert(1))', '[x](//evil.test)', '[x](/a"onclick=1)']) expect(linked(bad).replace(/href="[^"]*"/, '')).not.toMatch(/href|"onclick/);
  });
  it('never sends a buyers-only body to a stranger', async () => {
    const locked = await getEntry('low-water-notes');
    expect(locked).toMatchObject({ is_locked: true, body: null });
    const { text } = await request(app).get('/blog/low-water-notes');
    expect(text).toContain('for readers of the book'); expect(text).not.toContain(journalEntries.find((e) => e.id === 6).body);
    expect((await getEntry('low-water-notes', { owns: true })).body).toBeTruthy();
  });
});

it('streams part of an audio sample', async () => {
  const res = await request(app).get('/audio/demo-sample.mp3').set('Range', 'bytes=100-199');
  expect(res.status).toBe(206); expect(res.headers['content-length']).toBe('100');
});

it('has committed assets that match the sources (run npm run build)', () => { expect(readManifest()?.source).toBe(sourceHash()); });
