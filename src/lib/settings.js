// Shop settings: one list draws the form, checks the input and gives defaults.
import { z } from 'zod';
import { count, line } from './fields.js';

const email = z.string().trim().max(254).default('').pipe(z.union([z.literal(''), z.email('Enter an email address like name@example.com.')]));
const web = z.string().trim().max(200).default('').refine((v) => !v || /^https:\/\/[^\s<>"']+$/.test(v), 'Use a link that starts with https://');
export const CORE_SETTINGS = [
  { id: 'brand', group: 'store', label: 'Brand', fields: [
    { name: 'store_name', label: 'Shop name', max: 60, schema: line(60, 'Enter the shop name.') }, { name: 'tagline', label: 'Tagline', max: 140, schema: line(140) },
    { name: 'support_email', label: 'Email shown to customers', type: 'email', max: 254, optional: true, schema: email }, { name: 'support_phone', label: 'Phone shown to customers', type: 'tel', max: 40, optional: true, schema: line(40) }] },
  { id: 'company', group: 'company', label: 'Company and social links', fields: [
    { name: 'legal_name', label: 'Company line at the foot of every page', max: 160, initial: 'Altitude Formation Inc., carrying on business as Altitude Within', schema: line(160) }, { name: 'about', label: 'Short text at the foot of every page', max: 300, rows: 2, initial: 'To empower individuals globally with transformative tools that elevate mindset, productivity, and personal growth.', schema: line(300) },
    { name: 'consent_text', label: 'Words beside the box for joining the email list', max: 800, rows: 5, hint: 'Shown wherever people can join. The words Privacy Policy become a link.', initial: 'Yes, I would like to receive emails from Altitude Within, operated by Altitude Formation Inc., including updates, resources, book and product news, and occasional promotional messages. I understand that I may unsubscribe at any time. By submitting your information, you acknowledge that your personal information will be handled in accordance with our Privacy Policy.', schema: line(800, 'Say what people agree to.') },
    { name: 'location', label: 'Location', max: 120, optional: true, initial: 'Ontario, Canada', schema: line(120) }, { name: 'hours', label: 'Hours', max: 80, optional: true, initial: 'Monday to Friday, 9:00 to 18:00', schema: line(80) },
    { name: 'facebook', label: 'Facebook', max: 200, optional: true, initial: 'https://www.facebook.com/thealtitudecode', schema: web }, { name: 'instagram', label: 'Instagram', max: 200, optional: true, initial: 'https://www.instagram.com/altitudewithin', schema: web },
    { name: 'youtube', label: 'YouTube', max: 200, optional: true, initial: 'https://www.youtube.com/@AltitudeWithin', schema: web }, { name: 'tiktok', label: 'TikTok', max: 200, optional: true, initial: 'https://www.tiktok.com/@altitudewithin', schema: web }] },
  { id: 'tax', group: 'tax', label: 'Tax', fields: [
    { name: 'tax_rate', label: 'Rate, percent', inputmode: 'decimal', initial: '0', hint: 'Counted as part of your prices, and shown on invoices. Ask your accountant: books may be exempt.', schema: z.coerce.number('Enter a percentage, such as 7.5.').min(0, 'Enter zero or more.').max(50, 'That rate looks too high.') }, { name: 'tax_id', label: 'Tax number on invoices', optional: true, max: 40, schema: line(40) }] },
  { id: 'email', group: 'email', label: 'Email', fields: [
    { name: 'reply_to', label: 'Replies go to', type: 'email', max: 254, optional: true, hint: 'The sending mailbox is set in the hosting settings.', schema: email }, { name: 'hourly_limit', label: 'Most emails in an hour', inputmode: 'numeric', initial: 100, hint: 'Match your mailbox plan.', schema: count(5000, 'Enter a whole number up to 5000.') }] },
  { id: 'reminders', group: 'reminders', label: 'Cart reminders', fields: [
    { name: 'reminders_on', label: 'Email people who start to pay and stop', initial: 'yes', options: [['yes', 'Yes, once'], ['no', 'No']], hint: 'Never to anyone who paid, or who has turned off any of your emails.', schema: z.enum(['yes', 'no'], 'Choose yes or no.') },
    { name: 'reminder_hours', label: 'Wait this many hours first', inputmode: 'numeric', initial: 3, schema: count(48, 'Enter a whole number from 1 to 48.').refine((n) => n > 0, 'Enter a whole number from 1 to 48.') }] },
  { id: 'downloads', group: 'downloads', label: 'Downloads', fields: [
    { name: 'link_hours', label: 'Links last, hours', inputmode: 'numeric', initial: 72, schema: count(720, 'Enter up to 720 hours.') }, { name: 'link_uses', label: 'Downloads allowed per file', inputmode: 'numeric', initial: 5, schema: count(100, 'Enter up to 100.') },
    { name: 'mark_pdfs', label: 'Buyer’s name on PDFs', initial: 'yes', options: [['yes', 'Yes, small at the foot of each page'], ['no', 'No']], hint: 'With the order number. It discourages sharing.', schema: z.enum(['yes', 'no'], 'Choose yes or no.') }] },
  { id: 'upgrades', group: 'upgrades', label: 'Adding a format', fields: [{ name: 'upgrade_percent', label: 'Off the ebook or audiobook for people who bought the printed book, percent', inputmode: 'numeric', initial: 0, hint: 'They must be signed in. 0 switches it off.', schema: count(90, 'Enter a whole number up to 90.') }] },
  { id: 'audit', group: 'audit', label: 'Activity log', fields: [{ name: 'retention', label: 'Keep records for, months', inputmode: 'numeric', initial: 24, schema: count(120, 'Enter up to 120 months.') }] },
];
/** A setting's value, or its starting value when nobody has set it. */
export const settingOf = (groups, name) => { for (const g of CORE_SETTINGS) { const f = g.fields.find((x) => x.name === name); if (f) return groups[g.group]?.[name] ?? f.initial ?? ''; } return ''; };
