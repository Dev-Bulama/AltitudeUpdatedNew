import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const file = path.resolve(import.meta.dirname, '../../public/build/manifest.json');
let cached;
const manifest = () => {
  if (cached && config.isProduction) return cached;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { cached = { files: {} }; }
  return cached;
};
/** asset('app.css') -> '/build/app-3F2A.css' */
export const asset = (name) => `/build/${manifest().files[name] || name}`;
