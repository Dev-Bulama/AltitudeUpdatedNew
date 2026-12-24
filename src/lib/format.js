const nf = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('en-NG', { minimumFractionDigits: 2 });
/** Integer kobo to a display string: 1250000 -> ₦12,500 */
export const money = (kobo) => `₦${(kobo % 100 ? nf2 : nf).format(kobo / 100)}`;

const df = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
export const date = (value) => df.format(new Date(value));

/** 1984 -> 1.9 MB */
export const fileSize = (kb) => `${(kb / 1024).toFixed(1)} MB`;

export const duration = (minutes) => `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
