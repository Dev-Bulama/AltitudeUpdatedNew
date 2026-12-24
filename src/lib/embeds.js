// Which pasted scripts belong on a page, and the smallest change to the
// Content Security Policy that lets them run there and nowhere else.
import crypto from 'node:crypto';

// Accounts, passwords and pages whose address or content is a private key.
// No setting can put outside code on these.
const NEVER = ['/admin', '/account', '/sign-in', '/sign-out', '/register', '/verify-email', '/forgot-password', '/reset-password', '/setup', '/two-step', '/pay', '/order', '/orders', '/track', '/redeem', '/d', '/u', '/c', '/join', '/read', '/files', '/checkout/return', '/checkout/pay'];
/** An address as we compare it: Express ignores case and a last slash. */
const tidy = (path) => { let p; try { p = decodeURIComponent(path); } catch { return null; } return p.toLowerCase().replace(/\/+/g, '/').replace(/(.)\/$/, '$1'); };
export const patterns = (text) => text.split(/[\s,]+/).filter(Boolean);
const fits = (path, text) => patterns(text).some((p) => (p.endsWith('*') ? path.startsWith(p.slice(0, -1).toLowerCase()) : path === tidy(p)));
export function scriptsFor(scripts, address, isStaff) {
  const path = tidy(address); if (path === null || NEVER.some((n) => path === n || path.startsWith(`${n}/`))) return [];
  return scripts.filter((s) => s.is_active && (!s.is_test || isStaff) && fits(path, s.include) && !fits(path, s.exclude));
}

/** The words inside each inline <script>, exactly as the browser will see them. */
export const inlineScripts = (code) => [...code.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(([, attrs, text]) => !/\ssrc\s*=/i.test(attrs) && text.trim()).map(([, , text]) => text);
export const DOMAIN = /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
/** Adds the script's own domains, and a fingerprint of each inline part. */
export function widen(policy, scripts) {
  const hosts = [...new Set(scripts.flatMap((s) => patterns(s.domains)))].filter((d) => DOMAIN.test(d)), https = hosts.map((h) => `https://${h}`), sockets = hosts.map((h) => `wss://${h}`);
  const marks = scripts.flatMap((s) => inlineScripts(s.code)).map((t) => `'sha256-${crypto.createHash('sha256').update(t).digest('base64')}'`);
  // Chat boxes write their own <style>. That is allowed on these pages only.
  const add = { 'script-src': [...https, ...marks], 'style-src': [...https, "'unsafe-inline'"], 'img-src': https, 'font-src': [...https, 'data:'], 'media-src': https, 'connect-src': [...https, ...sockets], 'form-action': https, 'frame-src': ["'self'", ...https] };
  const parts = Object.fromEntries(policy.split(';').map((p) => p.trim()).filter(Boolean).map((p) => { const [name, ...rest] = p.split(/\s+/); return [name, rest]; }));
  for (const [name, more] of Object.entries(add)) parts[name] = [...new Set([...(parts[name] || []), ...more])];
  return Object.entries(parts).map(([name, rest]) => [name, ...rest].join(' ')).join(';');
}
