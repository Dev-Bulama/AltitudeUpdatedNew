// Turns a stored email (subject, preview, plain blocks) into HTML that mail
// apps understand: tables, inline styles, system fonts. Merge tags may carry
// a fallback: {{first_name|there}}. Unknown tags are reported, never printed.
export const MERGE_TAGS = { first_name: 'First name', book_title: 'Book bought', order_number: 'Order number', recommended_books: 'Recommended books', new_books: 'New books', related_entry: 'Journal entry button', download_link: 'Download button', order_link: 'Order link', review_link: 'Review link', coupon_code: 'Coupon code', coupon_note: 'Coupon sentence', unsubscribe_link: 'Unsubscribe link', store_name: 'Shop name' };
/** Extra tags that only make sense in one of the emails about orders. */
export const TEXT_TAGS = { reminder: { cart_books: 'Books in the cart', order_items: 'Items as a list', cart_link: 'Link back to the cart' }, order: { order_items: 'Items', order_total: 'Total', order_notes: 'Notes about this order' }, links: {}, status: { update_title: 'What changed', update_text: 'What it means', tracking: 'Courier and tracking' }, refund: { refund_amount: 'Amount', refund_note: 'Note on downloads' }, gift: { gift_from: 'Who sent it', gift_to: 'Who it is for', gift_message: 'Their message', code: 'Code' }, code: { gift_from: 'Who bought it', code: 'Code' }, quote: { organisation: 'Organisation', order_items: 'Items', order_total: 'Total', quote_note: 'Your note', pay_link: 'Payment link' }, subscribe: { confirm_link: 'Confirm link' }, audit: { result_title: 'Altitude Type', result_enemy: 'Their enemy', result_intro: 'Explanation', result_plan: 'Name of the plan', result_mission: 'Mission', result_rule: 'Rule', result_days: 'The seven days', result_proof: 'Proof', result_link: 'Result link', join_note: 'Note about letters', confirm_link: 'Confirm link' }, resource: { resource_title: 'Resource', resource_link: 'Download link', join_note: 'Note about letters', confirm_link: 'Confirm link' } };
const COMMON = ['first_name', 'order_number', 'order_link', 'download_link', 'store_name', 'book_title'];
/** The tags one email can use. Letters and sequences get the general set. */
export const tagsFor = (kind) => (kind ? { ...Object.fromEntries((kind === 'subscribe' ? ['store_name'] : kind === 'reminder' ? ['store_name', 'first_name'] : ['audit', 'resource'].includes(kind) ? ['store_name', 'first_name'] : COMMON.filter((t) => t !== 'download_link' || ['order', 'links'].includes(kind)).filter((t) => t !== 'book_title' || ['gift', 'code'].includes(kind))).map((t) => [t, MERGE_TAGS[t]])), ...TEXT_TAGS[kind] } : MERGE_TAGS);
/** Why someone got a reminder: they never ticked a box for it. */
export const REMINDER_WHY = 'You got this because you started an order with us.';
const BLOCKS = new Set(['recommended_books', 'new_books', 'related_entry', 'download_link', 'cart_books']);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TAG = /\{\{\s*([\w]+)\s*(?:\|([^{}]*))?\}\}/g;

export function checkTemplate(text, tags = MERGE_TAGS) {
  const problems = [];
  for (const [, name] of text.matchAll(TAG)) if (!Object.hasOwn(tags, name)) problems.push(`There is no tag called {{${name}}}.`);
  if (/\{\{|\}\}/.test(text.replace(TAG, ''))) problems.push('A tag is missing its opening or closing brackets.');
  return [...new Set(problems)];
}
const fill = (text, data, asHtml) => text.replace(TAG, (_, name, fallback) => { const known = data[name], v = known || fallback?.trim() || ''; return known && asHtml && !BLOCKS.has(name) ? esc(v) : v; } /* a fallback is escaped with its paragraph */);
const button = (url, label) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="background:#221804;border-radius:4px"><a href="${esc(url)}" style="display:inline-block;padding:15px 26px;color:#fbf3db;font-weight:bold;text-decoration:none">${esc(label)}</a></td></tr></table>`;
const books = (list) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr>${list.map((b) => `<td width="${Math.floor(100 / list.length)}%" valign="top" style="padding-right:14px"><a href="${esc(b.url)}" style="color:#221804;text-decoration:none"><img src="${esc(b.image)}" width="150" alt="" style="width:100%;max-width:150px;height:auto;display:block"><strong style="display:block;margin-top:10px">${esc(b.title)}</strong><span style="color:#675636">${esc(b.price)}</span></a></td>`).join('')}</tr></table>`;

/** data: plain values, plus `books` and `fresh` [{title,url,image,price}],
 *  `entry` {title,url} and `download_url`. A paragraph that is only tags is
 *  left out when they are all empty. */
export function renderEmail({ subject, preview = '', body }, data, { origin = '', isMarketing = true } = {}) {
  const values = { store_name: 'Altitude Within', ...data, recommended_books: data.books?.length ? books(data.books) : '', cart_books: data.cart?.length ? books(data.cart) : '', download_link: data.download_url ? button(data.download_url, 'Open your downloads') : '', new_books: data.fresh?.length ? books(data.fresh) : '', related_entry: data.entry ? button(data.entry.url, `Read: ${data.entry.title}`) : '' };
  const kept = body.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p && (p.replace(TAG, '').trim() || [...p.matchAll(TAG)].some(([, name, fallback]) => values[name] || fallback?.trim())))
    // A button whose link stands for nothing this time is left out too.
    .filter((p) => { const [, only] = /^\[[^\]]+\]\(\{\{\s*(\w+)\s*\}\}\)$/.exec(p) || []; return !only || values[only]; });
  const html = kept.map((p) => {
    const only = /^\{\{\s*(\w+)\s*\}\}$/.exec(p); if (only && BLOCKS.has(only[1])) return values[only[1]];
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p); if (link) { const url = fill(link[2], values, false); return /^(https?:\/\/|\/)/.test(url) ? button(url.startsWith('/') ? origin + url : url, fill(link[1], values, false)) : ''; }
    if (p.startsWith('# ')) return `<h1 style="margin:0 0 18px;font:500 30px/1.15 Georgia,serif;color:#221804">${fill(esc(p.slice(2)), values, true)}</h1>`;
    return `<p style="margin:0 0 18px">${fill(esc(p), values, true).replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
  const list = (l) => (l || []).map((b) => `${b.title}: ${b.url}`).join('\n'), text = fill(kept.join('\n\n').replace(/^# /gm, '').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, l, u) => `${l}: ${u.startsWith('/') ? origin + u : u}`), { ...values, recommended_books: list(data.books), cart_books: list(data.cart), new_books: list(data.fresh), related_entry: data.entry ? `${data.entry.title}: ${data.entry.url}` : '', download_link: data.download_url || '' }, false);
  return {
    subject: fill(subject, values, false).replace(/[\r\n]+/g, ' ').trim(), text: `${text}\n\n${isMarketing ? `Stop these emails: ${values.unsubscribe_link || ''}` : ''}`.trim(),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(fill(subject, values, false))}</title></head><body style="margin:0;background:#f3eee0;color:#221804;font:16px/1.6 Arial,sans-serif"><div style="display:none;max-height:0;overflow:hidden">${esc(fill(preview, values, false))}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fbfaf6"><tr><td style="background:#171107;padding:22px 28px"><img src="${esc(origin)}/img/brand/wordmark.png" width="150" alt="Altitude Within" style="display:block;height:auto;color:#ddb332"></td></tr><tr><td style="padding:32px 28px 14px">${html}</td></tr><tr><td style="padding:18px 28px 28px;border-top:1px solid #e3dbc6;color:#675636;font-size:14px">${isMarketing ? `${esc(data.why || 'You agreed to emails about books.')} <a href="${esc(values.unsubscribe_link || '#')}" style="color:#7d5006">Stop them here</a>.` : 'We sent this because of something you did on our site.'}</td></tr></table></td></tr></table></body></html>`,
  };
}
