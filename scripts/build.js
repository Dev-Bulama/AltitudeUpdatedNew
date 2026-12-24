// Compiles CSS and browser JavaScript into public/build with hashed names.
// The result is committed. When sources have not changed since the last build
// this exits at once, so a host never needs a compiler (or devDependencies).
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'public/build'), manifestFile = path.join(out, 'manifest.json');
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

export function sourceHash() {
  const h = crypto.createHash('sha256');
  for (const f of ['src/client', 'src/styles', 'src/fonts', 'views'].flatMap(walk).sort()) {
    const raw = fs.readFileSync(path.join(root, f));
    // Ignore CRLF differences from Windows checkouts.
    h.update(f).update(/\.woff2$/.test(f) ? raw : raw.toString('utf8').replace(/\r\n/g, '\n'));
  }
  return h.digest('hex');
}
export function readManifest() {
  try {
    const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    return Object.values(m.files).every((f) => fs.existsSync(path.join(out, f))) ? m : null;
  } catch { return null; }
}

async function compile() {
  const { build } = await import('esbuild');
  const tmp = fs.mkdtempSync(path.join(root, 'public/.build-'));
  try {
    const files = {};
    const save = (name, data) => { const [base, ext] = name.split(/\.(?=[^.]+$)/); const file = `${base}-${crypto.createHash('sha256').update(data).digest('hex').slice(0, 10)}.${ext}`; fs.writeFileSync(path.join(tmp, file), data); files[name] = file; return file; };
    let css = fs.readFileSync(path.join(root, 'src/styles/fonts.css'), 'utf8');
    for (const f of fs.readdirSync(path.join(root, 'src/fonts'))) css = css.replaceAll(`url(${f})`, `url(${save(f, fs.readFileSync(path.join(root, 'src/fonts', f)))})`);
    const cssOut = path.join(tmp, '_app.css'), cli = path.join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs');
    await promisify(execFile)(process.execPath, [cli, '-i', path.join(root, 'src/styles/app.css'), '-o', cssOut, '--minify'], { cwd: root, timeout: 90000 });
    save('app.css', css.replace(/\s*\n\s*/g, '') + fs.readFileSync(cssOut, 'utf8')); fs.rmSync(cssOut);
    const js = await build({ entryPoints: { main: path.join(root, 'src/client/main.js') }, bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2022', outdir: tmp, entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]', metafile: true, legalComments: 'none' });
    for (const [file, info] of Object.entries(js.metafile.outputs)) if (info.entryPoint?.endsWith('main.js')) files['main.js'] = path.basename(file);
    fs.writeFileSync(path.join(tmp, 'manifest.json'), `${JSON.stringify({ source: sourceHash(), files }, null, 2)}\n`);
    fs.rmSync(out, { recursive: true, force: true }); fs.renameSync(tmp, out); fs.chmodSync(out, 0o755);
  } catch (err) { fs.rmSync(tmp, { recursive: true, force: true }); throw err; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const current = readManifest();
  if (current?.source === sourceHash()) console.log('Assets are up to date.');
  else {
    compile().then(() => console.log('Assets compiled.')).catch((err) => {
      if (!current) { console.error(err); process.exit(1); }
      console.warn(`Could not recompile (${err.message.split('\n')[0]}). Using the committed assets.`);
    });
  }
}
