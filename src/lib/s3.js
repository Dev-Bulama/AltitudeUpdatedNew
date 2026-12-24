// The few S3 calls the shop needs, signed by hand. Works with any company that
// offers S3-compatible storage. No package: theirs is larger than this app.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';

const sha = (v) => crypto.createHash('sha256').update(v).digest('hex'), mac = (k, v) => crypto.createHmac('sha256', k).update(v).digest();
const code = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const PART = 16 * 1024 * 1024;

/** AWS Signature Version 4. Returns the headers to send. */
export function sign({ method, url, headers = {}, body = '', region, key, secret, now = new Date() }) {
  const at = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = at.slice(0, 8), hash = sha(body), scope = `${day}/${region}/s3/aws4_request`;
  const all = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host: url.host, 'x-amz-content-sha256': hash, 'x-amz-date': at }, names = Object.keys(all).sort();
  const query = [...url.searchParams].map(([k, v]) => `${code(k)}=${code(v)}`).sort().join('&');
  const request = [method, url.pathname, query, ...names.map((n) => `${n}:${all[n]}`), '', names.join(';'), hash].join('\n');
  const signing = [day, region, 's3', 'aws4_request'].reduce(mac, `AWS4${secret}`), signature = mac(signing, ['AWS4-HMAC-SHA256', at, scope, sha(request)].join('\n')).toString('hex');
  const { host, ...send } = all; // fetch sets the host itself
  return { ...send, authorization: `AWS4-HMAC-SHA256 Credential=${key}/${scope},SignedHeaders=${names.join(';')},Signature=${signature}` };
}

export function s3({ endpoint, region, bucket, key, secret }) {
  async function call(method, name, { query = {}, headers = {}, body, ok = [200], signal } = {}) {
    const url = new URL(`${endpoint}/${bucket}/${name.split('/').map(code).join('/')}`); for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    for (let go = 1; ; go += 1) {
      const res = await fetch(url, { method, body, headers: sign({ method, url, headers, body, region, key, secret }), signal: signal || AbortSignal.timeout(100_000) }).catch((err) => { if (go > 2 || signal?.aborted) throw err; return null; });
      if (res && ok.includes(res.status)) return res;
      if (res) { const said = (await res.text().catch(() => '')).match(/<Code>(\w+)/)?.[1] || ''; if (res.status < 500 || go > 2) throw Object.assign(new Error(`Storage answered ${res.status} ${said}`), { status: res.status, code: said }); }
      await new Promise((r) => { setTimeout(r, 300 * go); });
    }
  }
  const put = (name, body) => call('PUT', name, { body }).then((r) => r.body?.cancel());
  return {
    put,
    /** Sends a file from disk in pieces, so memory stays low whatever its size. */
    async putFile(name, file) {
      const handle = await fs.open(file);
      try {
        const { size } = await handle.stat(), piece = async (at) => { const b = Buffer.alloc(Math.min(PART, size - at)); let n = 0; while (n < b.length) { const { bytesRead } = await handle.read(b, n, b.length - n, at + n); if (!bytesRead) throw new Error('The file is shorter than it was'); n += bytesRead; } return b; };
        if (size <= PART) { await put(name, await piece(0)); return; }
        const id = (await (await call('POST', name, { query: { uploads: '' }, body: '' })).text()).match(/<UploadId>([^<]+)/)?.[1]; if (!id) throw new Error('Storage did not start the upload');
        try {
          const tags = Array(Math.ceil(size / PART)); let next = 0;
          await Promise.all([1, 2, 3].map(async () => { while (next < tags.length) { const i = next; next += 1; const r = await call('PUT', name, { query: { partNumber: i + 1, uploadId: id }, body: await piece(i * PART) }); await r.body?.cancel(); tags[i] = r.headers.get('etag'); } }));
          const said = await (await call('POST', name, { query: { uploadId: id }, body: `<CompleteMultipartUpload>${tags.map((t, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${t}</ETag></Part>`).join('')}</CompleteMultipartUpload>` })).text();
          if (!said.includes('CompleteMultipartUploadResult')) throw new Error('Storage did not finish the upload'); // S3 can answer 200 with an error inside
        } catch (err) { await call('DELETE', name, { query: { uploadId: id }, ok: [204, 200, 404] }).catch(() => {}); throw err; }
      } finally { await handle.close(); }
    },
    get: (name, { headers, signal, method = 'GET' } = {}) => call(method, name, { headers, signal, ok: [200, 206, 304, 404, 412, 416] }),
    remove: (name) => call('DELETE', name, { ok: [200, 204, 404] }),
  };
}
