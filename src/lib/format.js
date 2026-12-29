const nf = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('en-NG', { minimumFractionDigits: 2 });
/** Integer kobo to a display string: 1250000 -> ₦12,500 */
export const money = (kobo) => `₦${(kobo % 100 ? nf2 : nf).format(kobo / 100)}`;

/** Smallest units to a display string: 1667, 'USD' -> US$16.67 */
export const moneyIn = (minor, currency) => (currency === 'NGN' ? money(minor) : new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(minor / 100));

const df = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
export const date = (value) => df.format(new Date(value));

const short = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
/** ['2026-12-21', '2026-12-23'] -> Mon 21 Dec to Wed 23 Dec */
export const dateRange = ([a, b]) => (a === b ? short.format(new Date(a)) : `${short.format(new Date(a))} to ${short.format(new Date(b))}`);

/** 1984 -> 1.9 MB */
export const fileSize = (kb) => `${(kb / 1024).toFixed(1)} MB`;

export const duration = (minutes) => `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;

const dt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });
export const dateTime = (value) => dt.format(new Date(value));

const regions = new Intl.DisplayNames('en', { type: 'region' });
export const countryName = (code) => { try { return regions.of(code); } catch { return code || ''; } };

export { STATUS, statusOf, toLocal } from './fields.js';
/** Which social site an address belongs to, if any. Those links open in a new tab. */
export const socialSite = (url) => /^https:\/\/(?:[\w-]+\.)?(instagram|youtube|facebook|tiktok)\.com(?:\/|$)/.exec(url)?.[1];
/** Plain text in which [words](/address) becomes a link. Everything else is escaped. */
export const linked = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\[([^\]]+)\]\(((?:\/(?!\/)|#|https:\/\/)[^\s)]*)\)/g, '<a class="font-bold underline underline-offset-4" href="$2">$1</a>');
/** A format's name inside a sentence: "paperback", but always "eBook". */
export const inline = (label) => String(label || '').toLowerCase().replace(/\bebook/g, 'eBook');
