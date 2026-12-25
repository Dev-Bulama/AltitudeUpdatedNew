import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { pack } from '../src/lib/cookies.js';
import { safeNext } from '../src/routes/account.js';
import { sitePages } from '../src/data/demo/pages.js';

const demo = `viewer=${pack({ demo: 1 })}`;
const TABS = ['', '/library', '/orders', '/orders/AW-10241', '/wishlist', '/addresses', '/journal', '/emails', '/security'];

describe('account', () => {
  it('sends strangers to sign in and back again', async () => {
    for (const t of TABS) { const r = await request(app).get(`/account${t}`); expect(r.status).toBe(303); expect(r.headers.location).toBe(`/sign-in?next=${encodeURIComponent(`/account${t}`)}`); }
  });
  it('opens every tab with one heading for the demo reader', async () => {
    for (const t of TABS) { const r = await request(app).get(`/account${t}`).set('Cookie', demo); expect(r.status, t).toBe(200); expect(r.text.match(/<h1/g), t).toHaveLength(1); expect(r.headers['cache-control']).toContain('private'); }
    expect((await request(app).get('/account/orders/AW-1').set('Cookie', demo)).status).toBe(404);
  });
  it('only ever returns people to this site', () => {
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', undefined, ['/a']]) expect(safeNext(bad)).toBe('/account');
    expect(safeNext('/account/orders')).toBe('/account/orders');
  });
  it('downloads and buyers-only entries follow what the reader owns', async () => {
    const get = (u) => request(app).get(u).set('Cookie', demo);
    expect((await get('/download/salt-roads-north/epub')).status).toBe(200); expect((await get('/download/salt-roads-north/mp3')).status).toBe(403); expect((await get('/download/no-excuses-no-miracles/epub')).status).toBe(403);
    expect((await get('/journal/low-water-notes')).text).not.toContain('for readers of the book');
  });
  it('never sends a password back to the page', async () => {
    for (const u of ['/sign-in', '/register', '/reset-password']) { const r = await request(app).post(u).type('form').send({ email: 'bad', password: 'secret-words-here', again: 'secret-words-there' }); expect(r.status, u).toBe(422); expect(r.text).not.toContain('secret-words'); }
  });
});
describe('builder pages', () => {
  it('all render, and policies are marked as drafts', async () => {
    for (const p of sitePages) { const r = await request(app).get(`/${p.slug}`); expect(r.status, p.slug).toBe(200); expect(r.text.match(/<h1/g), p.slug).toHaveLength(1); expect(r.text.includes('must check this page before launch'), p.slug).toBe(p.slug === 'policies/delivery'); }
    expect((await request(app).get('/home')).status).toBe(404); expect((await request(app).get('/policies/none')).status).toBe(404);
  });
  it('checks the contact form', async () => {
    expect((await request(app).post('/contact').type('form').send({ name: 'A' })).status).toBe(422);
    expect((await request(app).post('/contact').type('form').send({ name: 'A', email: 'a@example.com', message: 'Where is my book please?' })).text).toContain('not sent or saved');
  });
  it('gives every author a page', async () => {
    const { text } = await request(app).get('/authors'); const urls = [...new Set([...text.matchAll(/href="(\/authors\/[^"]+)"/g)].map((m) => m[1]))];
    expect(urls).toHaveLength(5); for (const u of urls) expect((await request(app).get(u)).status, u).toBe(200);
  });
});

describe('reading in the preview', () => {
  it('opens a sample in the reader, and only for books on the shelf', async () => {
    const r = await request(app).get('/read/2').set('Cookie', demo); expect(r.status).toBe(200); expect(r.text).toContain('data-reader'); expect(r.text).toContain('A short sample stands in'); expect((await request(app).get('/read/2')).status).toBe(404); expect((await request(app).get('/read/4').set('Cookie', demo)).status).toBe(404);
    expect((await request(app).get('/find?feel=braver')).text).toContain('id="found"'); expect((await request(app).get('/admin/scripts')).text).toContain('Example chatbot');
  });
});
