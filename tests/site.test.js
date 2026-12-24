import fs from 'node:fs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { readManifest, sourceHash } from '../scripts/build.js';
import { app } from '../src/app.js';
import { bookFormats, books, authors } from '../src/data/demo/catalogue.js';
import { journalEntries, pages } from '../src/data/demo/content.js';
import { money } from '../src/lib/format.js';
import { getBooksByIds, searchBooks } from '../src/services/catalogue.js';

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
    for (const u of links) expect((await request(app).get(u)).status, u).toBe(200);
  });
  it('returns a branded 404 and a health check', async () => {
    const res = await request(app).get('/no-such-page');
    expect(res.status).toBe(404); expect(res.text).toContain('not on our shelves');
    expect((await request(app).get('/health')).body).toEqual({ status: 'ok' });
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
    const post = (email, h = {}) => request(app).post('/newsletter').set({ Accept: 'application/json', ...h }).type('form').send({ email });
    expect((await post('reader@example.com')).status).toBe(200);
    expect((await post('nope')).status).toBe(422);
    expect((await post('reader@example.com', { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  });
});

describe('demo data', () => {
  it('meets the brief and is marked as demo', () => {
    expect(books.length).toBeGreaterThanOrEqual(12); expect(authors.length).toBeGreaterThanOrEqual(4); expect(journalEntries.length).toBeGreaterThanOrEqual(6);
    for (const row of [...books, ...authors, ...journalEntries]) expect(row.is_demo).toBe(true);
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
  for (const [name, t] of Object.entries(themes)) it(name, () => {
    for (const fg of ['ink', 'muted', 'accent-text', 'success', 'warning', 'danger']) for (const bg of ['bg', 'raised', 'sunken']) expect(ratio(t[fg], t[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t['btn-ink'], t.btn), 'button').toBeGreaterThanOrEqual(4.5);
    for (const bg of ['bg', 'raised']) expect(ratio(t.control, t[bg]), `control on ${bg}`).toBeGreaterThanOrEqual(3);
  });
});

it('has committed assets that match the sources (run npm run build)', () => { expect(readManifest()?.source).toBe(sourceHash()); });
