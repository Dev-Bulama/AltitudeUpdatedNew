// Emails about orders. A row is written with the change it reports, then sent
// straight after. What cannot be sent stays, to be tried again.
import { db, json, sqlDate } from '../db/connection.js';
import { digest, newToken } from '../lib/secrets.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { money } from '../lib/format.js';
import { canSend, sendNow } from './mail.js';

/** A new way into one order. Only a fingerprint of the token is stored. */
export async function newLink(order_id, purpose, hours = Number(settingOf(store.groups, 'link_hours')), trx = db) {
  const token = newToken(); await trx('order_links').insert({ id: digest(token), order_id, purpose, expires_at: sqlDate(Date.now() + hours * 3600_000), created_at: sqlDate() }); return token;
}
const TEXT = {
  order: (o, d) => ({ subject: 'Your order {{order_number}} is confirmed', preview: d.digital ? 'Your downloads and receipt are inside.' : 'Your receipt is inside.', body: `# Thank you, {{first_name|reader}}\n\nYour payment went through. Here is what you ordered:\n\n${d.items}\n\nTotal: ${money(o.total_kobo)}\n\n${d.digital ? '{{download_link}}\n\nThe button works for a limited time. You can ask for a new one from Track an order whenever you like.\n\n' : ''}${d.codes ? 'You also have codes to share. They are on the same page as your downloads.\n\n' : ''}${o.delivery ? 'We will email you when your parcel leaves us.\n\n' : ''}[See your order]({{order_link}})` }),
  links: () => ({ subject: 'New links for order {{order_number}}', preview: 'Everything digital in your order.', body: '# Your downloads\n\nHere is a new link to everything digital in order {{order_number}}.\n\n{{download_link}}\n\nIf you did not ask for this, you can ignore it.' }),
  status: (o, d) => ({ subject: `Order {{order_number}}: ${d.label.toLowerCase()}`, preview: d.label, body: `# ${d.label}\n\n${d.text}\n\n${d.tracking ? `${d.courier || 'Courier'}, tracking number ${d.tracking}\n\n` : ''}[See your order]({{order_link}})` }),
  refund: (o, d) => ({ subject: 'Your refund for order {{order_number}}', preview: 'The money is on its way back.', body: `# We have refunded ${money(d.amount_kobo)}\n\nIt goes back to the way you paid. Banks can take several working days to show it.\n\n${d.full ? 'The digital copies from this order are now closed.\n\n' : ''}[See your order]({{order_link}})` }),
  gift: (o, d) => ({ subject: d.from ? `${d.from} sent you a book` : 'Someone sent you a book', preview: d.title, body: `# ${d.to ? `${d.to}, a` : 'A'} book for you\n\n${d.msg ? `“${d.msg}”\n\n` : ''}${d.from ? `${d.from} chose` : 'Your gift is'} ${d.title} (${d.label}).\n\nYour code: ${d.code}\n\n[Open your book](/redeem?code=${d.code})` }),
  code: (o, d) => ({ subject: `Your copy of ${d.title}`, preview: 'Your code is inside.', body: `# ${d.name ? `${d.name}, your` : 'Your'} copy is ready\n\n${d.from || 'Someone'} got you ${d.title} (${d.label}).\n\nYour code: ${d.code}\n\n[Open your book](/redeem?code=${d.code})` }),
  quote: (o, d) => ({ subject: 'Your price from {{store_name}}', preview: 'With a link to pay.', body: `# Your price is ready\n\nHello {{first_name|there}}. For ${d.organisation}:\n\n${d.items}\n\nTotal: ${money(o.total_kobo)}${d.note ? `\n\n${d.note}` : ''}\n\n[See it and pay]({{pay_link}})\n\nThe link works for 30 days.` }),
};
/** Writes an email once: a second with the same key changes nothing. */
export const queueEmail = async (kind, { key, to, order_id = null, data = {}, send_at = new Date() }, trx = db) => trx('email_queue').insert({ dedupe_key: key, kind, to_address: to, order_id, data: JSON.stringify(data), send_at: sqlDate(send_at), created_at: sqlDate() }).onConflict('dedupe_key').ignore();

async function deliver(row) {
  // Names and messages come from customers: keep each on one line, so none can
  // add a button or a merge tag to our email.
  const data = Object.fromEntries(Object.entries(json(row.data, {})).map(([k, v]) => [k, typeof v === 'string' && k !== 'items' ? v.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim() : v])), order = row.order_id && await db('orders').where({ id: row.order_id }).first(), origin = data.origin; if (order) order.delivery = json(order.delivery);
  // Whatever is true now counts: a refunded gift must not go out tomorrow.
  if (['gift', 'code'].includes(row.kind) && !(await db('codes').where({ code: data.code, order_id: row.order_id }).whereNull('used_at').first())) return 'skipped';
  const values = { order_number: order?.number, first_name: (order?.name || '').split(' ')[0], order_link: `${origin}/track`, store_name: settingOf(store.groups, 'store_name') || 'Altitude Within' };
  if (['order', 'links'].includes(row.kind) && (data.digital || row.kind === 'links')) values.download_url = `${origin}/d/${await newLink(row.order_id, 'email')}`;
  if (row.kind === 'quote') values.pay_link = `${origin}/pay/${await newLink(row.order_id, 'pay', 24 * 30)}`;
  return (await sendNow(row.to_address, TEXT[row.kind](order, data), values, { origin })) ? 'sent' : 'failed';
}
export const MAX_TRIES = 5;
/** Sends what is due. Safe to run from several places at once: each row is
 *  claimed before it is sent. */
export async function sendDue(limit = 10) {
  if (!db || !canSend()) return 0;
  // A row left "sending" by a stopped process is picked up again.
  await db('email_queue').where({ status: 'sending' }).where('send_at', '<', sqlDate(Date.now() - 15 * 60_000)).update({ status: 'waiting' });
  let n = 0;
  for (const { id } of await db('email_queue').where({ status: 'waiting' }).where('send_at', '<=', sqlDate()).orderBy('id').limit(limit).select('id')) {
    if (!(await db('email_queue').where({ id, status: 'waiting' }).update({ status: 'sending', send_at: sqlDate(), attempts: db.raw('attempts + 1') }))) continue;
    const row = await db('email_queue').where({ id }).first(); let result = 'failed', last_error = null;
    try { result = await deliver(row); if (result === 'failed') last_error = 'The mail server did not take it.'; } catch (err) { last_error = String(err.message).slice(0, 200); console.error('Email', id, 'failed:', err.code || err.message); }
    if (result === 'failed') await db('email_queue').where({ id }).update({ last_error, status: row.attempts >= MAX_TRIES ? 'failed' : 'waiting', send_at: sqlDate(Date.now() + 5 * 60_000 * 2 ** (row.attempts - 1)) });
    else { await db('email_queue').where({ id }).update({ status: result, sent_at: sqlDate(), last_error: null }); n += 1; }
  }
  return n;
}
/** Sends after the current answer has gone out, so nobody waits for it. */
export const sendSoon = () => { sendDue().catch((e) => console.error('Sending emails:', e.code || e.message)); };
