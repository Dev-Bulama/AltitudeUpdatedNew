// Passwords, one-time links, stored keys and sign-in codes. Node's own crypto.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';

const scrypt = promisify(crypto.scrypt), COST = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export const newToken = () => crypto.randomBytes(32).toString('base64url');
/** Only this is stored, so a copied database opens no session and no link. */
export const digest = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
export const same = (a, b) => { const x = Buffer.from(digest(a)), y = Buffer.from(digest(b)); return crypto.timingSafeEqual(x, y); };

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16), key = await scrypt(password.normalize('NFKC'), salt, 32, COST);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
const NOBODY = `scrypt$${COST.N}$${COST.r}$${COST.p}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`;
/** Takes as long for an unknown account, so timing says nothing. */
export async function checkPassword(password, stored) {
  const [, N, r, p, salt, key] = (stored || NOBODY).split('$'), want = Buffer.from(key, 'base64');
  const got = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: COST.maxmem });
  return crypto.timingSafeEqual(got, want) && Boolean(stored);
}

const vault = () => { if (!config.encryptionKey) throw new Error('ENCRYPTION_KEY is not set.'); return crypto.createHash('sha256').update(config.encryptionKey).digest(); };
export const canEncrypt = Boolean(config.encryptionKey);
export function encrypt(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', vault(), iv), body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), body].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.');
}
export function decrypt(packed) {
  const [, iv, tag, body] = packed.split('.').map((x) => Buffer.from(x, 'base64url')), d = crypto.createDecipheriv('aes-256-gcm', vault(), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

// Authenticator-app codes (RFC 6238): six digits, thirty seconds, SHA-1.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => [...crypto.randomBytes(32)].map((b) => ALPHABET[b % 32]).join('');
const base32 = (s) => { let bits = ''; for (const c of s) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); };
export function totpAt(secret, step) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32(secret)).update(counter).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
export const totpStep = (now = Date.now()) => Math.floor(now / 30000);
/** The matching time step, or null. A step already used is refused. */
export function checkTotp(secret, code, lastStep = 0, now = Date.now()) {
  const clean = String(code).replace(/\s/g, ''); if (!/^\d{6}$/.test(clean)) return null;
  for (const step of [totpStep(now), totpStep(now) - 1, totpStep(now) + 1]) if (step > Number(lastStep || 0) && same(totpAt(secret, step), clean)) return step;
  return null;
}
export const newRecoveryCodes = () => Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex').replace(/(.{5})/, '$1-'));
