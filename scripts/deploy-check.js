// Rehearses a hosting deploy in a clean folder: production install only, build
// without compilers, then start the way a host does. Run before every push.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-deploy-'));
const run = (cmd, args) => execFileSync(cmd, args, { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const ok = (label) => console.log(`ok  ${label}`);
let failed = false;
try {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter((f) => f && fs.existsSync(path.join(root, f)));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(root, f), path.join(dir, f)); }
  run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund']); ok('npm ci --omit=dev');
  const native = execFileSync('find', ['node_modules', '-name', '*.node', '-o', '-name', 'binding.gyp'], { cwd: dir, encoding: 'utf8' }).trim();
  if (native) throw new Error(`Native code in production packages:\n${native}`); ok('no native packages in production');
  if (!run('npm', ['run', 'build']).includes('up to date')) throw new Error('Committed assets are stale. Run npm run build.'); ok('npm run build needs no compiler');

  const ways = { 'node server.js': [path.join(dir, 'server.js')], 'require() from a CommonJS launcher': ['-e', `require(${JSON.stringify(path.join(dir, 'server.js'))})`] };
  let port = 4310;
  for (const [label, args] of Object.entries(ways)) {
    port += 1;
    const child = spawn(process.execPath, args, { cwd: os.tmpdir(), env: { PATH: process.env.PATH, NODE_ENV: 'production', PORT: String(port) }, stdio: 'inherit' });
    try {
      let up = false;
      for (let i = 0; i < 50 && !up; i += 1) { await new Promise((r) => { setTimeout(r, 100); }); up = await fetch(`http://localhost:${port}/health`).then((r) => r.ok, () => false); }
      if (!up) throw new Error(`${label}: did not answer`);
      for (const [url, status] of [['/', 200], ['/styleguide', 200], ['/shop', 200], ['/cart', 200], ['/track', 200], ['/missing', 404]]) { const r = await fetch(`http://localhost:${port}${url}`); if (r.status !== status) throw new Error(`${label}: ${url} gave ${r.status}`); }
      const loads = await Promise.all(Array.from({ length: 200 }, () => fetch(`http://localhost:${port}/`).then((r) => r.status)));
      if (loads.some((s) => s !== 200)) throw new Error(`${label}: failed under 200 requests at once`);
      ok(`${label}: pages answer, 200 requests at once all succeed`);
    } finally { child.kill('SIGTERM'); }
  }
} catch (err) { failed = true; console.error(`FAILED  ${err.message}`); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
