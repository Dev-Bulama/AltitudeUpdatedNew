// Files in a bucket. Uses a small stand-in for the storage company, or a real
// one when TEST_S3_ENDPOINT, _BUCKET, _KEY and _SECRET are set.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PART, sign } from '../src/lib/s3.js';

const env = process.env, real = env.TEST_S3_ENDPOINT, kept = new Map(), parts = new Map(); let server, dir, storage, app, broken = 0;
const standIn = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), name = url.pathname, chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks), q = url.searchParams, up = q.get('uploadId');
  if (broken) { broken -= 1; res.writeHead(503).end('<Code>SlowDown</Code>'); return; }
  if (!/^AWS4-HMAC-SHA256 Credential=\S+,SignedHeaders=\S+,Signature=[0-9a-f]{64}$/.test(req.headers.authorization)) { res.writeHead(403).end(); return; }
  if (req.method === 'POST' && q.has('uploads')) { parts.set('u1', []); res.end('<InitiateMultipartUploadResult><UploadId>u1</UploadId></InitiateMultipartUploadResult>'); return; }
  if (req.method === 'POST') { kept.set(name, Buffer.concat(parts.get(up))); parts.delete(up); res.end('<CompleteMultipartUploadResult/>'); return; }
  if (req.method === 'PUT') { if (up) parts.get(up)[q.get('partNumber') - 1] = body; else kept.set(name, body); res.setHeader('ETag', '"e"'); res.end(); return; }
  if (req.method === 'DELETE') { kept.delete(name); res.writeHead(204).end(); return; }
  const file = kept.get(name); if (!file) { res.writeHead(404).end('<Code>NoSuchKey</Code>'); return; }
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), a = m ? Number(m[1]) : 0, b = m?.[2] ? Math.min(Number(m[2]), file.length - 1) : file.length - 1;
  if (a >= file.length) { res.writeHead(416, { 'Content-Range': `bytes */${file.length}` }).end(); return; }
  res.writeHead(m ? 206 : 200, { ETag: '"e"', 'Content-Length': b - a + 1, ...(m && { 'Content-Range': `bytes ${a}-${b}/${file.length}` }) }); res.end(req.method === 'HEAD' ? undefined : file.subarray(a, b + 1));
});

it('signs a request exactly as Amazon documents', () => {
  // The worked example "GET Object" in the Signature Version 4 guide, with its published example keys.
  const h = sign({ method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), headers: { Range: 'bytes=0-9' }, region: 'us-east-1', key: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', now: new Date('2013-05-24T00:00:00Z') });
  expect(h.authorization).toContain('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});

describe('files in a bucket', () => {
  beforeAll(async () => {
    if (!real) await new Promise((r) => { server = standIn.listen(0, '127.0.0.1', r); });
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aw-s3-')); vi.resetModules();
    Object.assign(env, { STORAGE_DRIVER: 's3', STORAGE_PATH: dir, S3_ENDPOINT: real || `http://127.0.0.1:${server.address().port}`, S3_BUCKET: env.TEST_S3_BUCKET || 'files', S3_ACCESS_KEY: env.TEST_S3_KEY || 'k', S3_SECRET_KEY: env.TEST_S3_SECRET || 's' });
    storage = await import('../src/services/storage.js'); app = express(); app.get('/:area/:name', (req, res, next) => { res.type('txt'); return storage.send(req, res, req.params.area, req.params.name, next, req.params.area === 'public' ? { maxAge: '1y' } : undefined); });
  });
  afterAll(async () => { server?.close(); await fs.rm(dir, { recursive: true, force: true }); });

  it('keeps, sizes, reads and removes a small file', async () => {
    await storage.save('private', 'a.pdf', Buffer.from('0123456789')); expect(await storage.sizeOf('private', 'a.pdf')).toBe(10); expect(String(await storage.readAll('private', 'a.pdf'))).toBe('0123456789');
    let some = ''; for await (const c of storage.readPart('private', 'a.pdf', 3, 5)) some += c; expect(some).toBe('345');
    await storage.remove('private', 'a.pdf'); await storage.remove('private', 'a.pdf'); expect(await storage.sizeOf('private', 'a.pdf')).toBe(0); await expect(storage.readAll('private', 'a.pdf')).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('answers downloads in full, in part, and past the end', async () => {
    await storage.save('public', 'b.mp3', Buffer.from('0123456789')); const full = await request(app).get('/public/b.mp3').buffer(); expect(full.status).toBe(200); expect(full.headers['content-length']).toBe('10'); expect(full.headers['cache-control']).toContain('immutable');
    const part = await request(app).get('/public/b.mp3').set('Range', 'bytes=4-'); expect(part.status).toBe(206); expect(part.headers['content-range']).toBe('bytes 4-9/10'); expect(part.text).toBe('456789');
    expect((await request(app).get('/public/b.mp3').set('Range', 'bytes=50-')).status).toBe(416); expect((await request(app).get('/public/none.mp3')).status).toBe(404); const head = await request(app).head('/public/b.mp3'); expect(head.status).toBe(200); expect(head.headers['content-length']).toBe('10');
  });
  it('sends a large upload in pieces and puts them back in order', async () => {
    const big = Buffer.alloc(PART * 2 + 12345); for (let i = 0; i < big.length; i += 4096) big.writeUInt32LE(i, i); await fs.writeFile(await storage.partPath('up1'), big); await storage.keepPart('up1', 'private', 'big.m4b');
    expect((await storage.readAll('private', 'big.m4b')).equals(big)).toBe(true); expect(await storage.sizeOf('parts', 'up1')).toBe(0); await storage.remove('private', 'big.m4b');
  });
  it.skipIf(real)('tries again when storage is busy for a moment', async () => { broken = 1; await storage.save('public', 'c.webp', Buffer.from('x')); expect(await storage.sizeOf('public', 'c.webp')).toBe(1); });
  it('refuses names that could leave the folder', async () => { await expect(storage.save('private', '../x', 'x')).rejects.toThrow('No such file place'); });
});
