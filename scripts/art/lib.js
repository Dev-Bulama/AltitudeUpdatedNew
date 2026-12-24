import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '../..');
export const FONTS = {
  Marcellus: 'marcellus-latin-400-normal', Gloock: 'gloock-latin-400-normal', 'Young Serif': 'young-serif-latin-400-normal',
  'Bebas Neue': 'bebas-neue-latin-400-normal', Italiana: 'italiana-latin-400-normal', Caprasimo: 'caprasimo-latin-400-normal',
  'DM Serif Display': 'dm-serif-display-latin-400-normal',
};
export async function fontCss() {
  let css = '';
  for (const [name, file] of Object.entries(FONTS)) {
    const d = await fs.readFile(path.join(root, 'scripts/art/fonts', `${file}.woff2`), 'base64');
    css += `@font-face{font-family:'${name}';src:url(data:font/woff2;base64,${d})}`;
  }
  for (const w of [400, 700]) {
    const d = await fs.readFile(path.join(root, `scripts/art/fonts/space-grotesk-latin-${w}-normal.woff2`), 'base64');
    css += `@font-face{font-family:'Space Grotesk';font-weight:${w};src:url(data:font/woff2;base64,${d})}`;
  }
  return css;
}
export const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

// PNG buffer or data URL in, resized WebP files out. No native image package.
export async function toWebp(page, png, outputs, quality = 0.86) {
  const src = typeof png === 'string' ? png : `data:image/png;base64,${png.toString('base64')}`;
  const res = await page.evaluate(async ({ src, outputs, quality }) => {
    const img = new Image(); img.src = src; await img.decode();
    return outputs.map(({ w, h, crop }) => {
      const s = crop || { x: 0, y: 0, w: img.width, h: img.height };
      const c = document.createElement('canvas'); c.width = w; c.height = h || Math.round((w * s.h) / s.w);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(img, s.x, s.y, s.w, s.h, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', quality).split(',')[1];
    });
  }, { src, outputs, quality });
  await Promise.all(outputs.map((o, i) => fs.writeFile(path.join(root, 'public/img', o.file), Buffer.from(res[i], 'base64'))));
}
