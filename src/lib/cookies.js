import zlib from 'node:zlib';
import { config } from './config.js';

const secureFor = (res) => config.appUrl.startsWith('https://') || Boolean(res.req?.secure);
const LIMIT = 3900; // browsers silently drop larger cookies

/** Reads a packed JSON cookie. Anything damaged or oversized reads as null. */
export function readCookie(req, name) {
  const raw = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  if (!raw) return null;
  try { return JSON.parse(zlib.inflateRawSync(Buffer.from(raw.slice(name.length + 1), 'base64url'), { maxOutputLength: 16384 })); } catch { return null; }
}
export const pack = (value) => zlib.deflateRawSync(JSON.stringify(value)).toString('base64url');
/** Returns false when the value is too big to keep. */
export function writeCookie(res, name, value, maxAgeSeconds) {
  const packed = pack(value);
  if (packed.length > LIMIT) return false;
  res.cookie(name, packed, { httpOnly: true, sameSite: 'lax', secure: secureFor(res), path: '/', maxAge: maxAgeSeconds * 1000 });
  return true;
}
// The session cookie holds a random token and nothing else.
export const readSessionToken = (req) => /(?:^|;\s*)sid=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1] || '';
export const writeSessionToken = (res, token) => res.cookie('sid', token, { httpOnly: true, sameSite: 'lax', secure: secureFor(res), path: '/', maxAge: 30 * 86400_000 });
export const clearCookie = (res, name) => res.clearCookie(name, { httpOnly: true, sameSite: 'lax', secure: secureFor(res), path: '/' });
