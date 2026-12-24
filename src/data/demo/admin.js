// DEMO DATA for the admin screens: people, activity, emails, scripts.
import { demoUser } from './account.js';

export const staff = [
  { id: 101, name: 'Demo Owner', email: 'owner@example.com', role: 'super_admin', has_two_factor: true, last_seen_at: '2026-12-24T08:55:00Z', status: 'active' },
  { id: 102, name: 'Demo Admin', email: 'admin@example.com', role: 'admin', has_two_factor: true, last_seen_at: '2026-12-23T16:20:00Z', status: 'active' },
  { id: 103, name: 'Demo Manager', email: 'manager@example.com', role: 'manager', has_two_factor: false, last_seen_at: '2026-12-24T07:41:00Z', status: 'active' },
  { id: 104, name: 'Demo Support', email: 'support@example.com', role: 'support', has_two_factor: false, last_seen_at: null, status: 'invited' },
];
export const customers = [
  { ...demoUser, status: 'active', orders: 3, spent_kobo: 6100000, accepts_marketing: true },
  { id: 2, name: 'Sample Buyer', email: 'buyer@example.com', role: 'customer', joined_at: '2026-11-12', status: 'active', orders: 1, spent_kobo: 1450000, accepts_marketing: false },
  { id: 3, name: 'Demo School Office', email: 'school@example.com', role: 'customer', joined_at: '2026-11-28', status: 'active', orders: 2, spent_kobo: 28400000, accepts_marketing: true },
  { id: 4, name: 'Closed Example', email: 'closed@example.com', role: 'customer', joined_at: '2026-10-05', status: 'closed', orders: 0, spent_kobo: 0, accepts_marketing: false },
];
export const dailySales = [182000, 96500, 241000, 158000, 305500, 412000, 268000, 133500, 197000, 224500, 176000, 389000, 451500, 312000].map((naira, i) => ({ date: `2026-12-${String(11 + i).padStart(2, '0')}`, total_kobo: naira * 100, orders: Math.round(naira / 14500) }));
export const formatSales = [{ type: 'physical', copies: 118 }, { type: 'ebook', copies: 96 }, { type: 'audiobook', copies: 41 }, { type: 'complete', copies: 37 }];

let n = 0;
const log = (created_at, actor, role, action, item, before = null, after = null, more = {}) => ({ id: n += 1, created_at, actor, role, action, item, before, after, ip: '203.0.113.24', device: 'Chrome on Android', ...more });
export const auditLogs = [
  log('2026-12-24T08:55:00Z', 'owner@example.com', 'super_admin', 'Signed in', 'Account'),
  log('2026-12-24T07:52:00Z', 'manager@example.com', 'manager', 'Changed price', 'Salt Roads North, ebook', { price: '₦5,500' }, { price: '₦6,000' }, { ip: '198.51.100.7', device: 'Safari on Mac' }),
  log('2026-12-24T07:44:00Z', 'manager@example.com', 'manager', 'Changed stock', 'What the River Lent Us, hardcover', { stock: 6 }, { stock: 4 }, { ip: '198.51.100.7', device: 'Safari on Mac' }),
  log('2026-12-23T21:10:00Z', 'reader@example.com', 'customer', 'Downloaded', 'Salt Roads North, EPUB'),
  log('2026-12-23T16:24:00Z', 'admin@example.com', 'admin', 'Published page', 'About', { status: 'draft' }, { status: 'published' }, { device: 'Edge on Windows' }),
  log('2026-12-22T11:05:00Z', 'buyer@example.com', 'customer', 'Sign-in failed', 'Account', null, null, { ip: '192.0.2.61' }),
  log('2026-12-22T11:04:00Z', 'buyer@example.com', 'customer', 'Sign-in failed', 'Account', null, null, { ip: '192.0.2.61' }),
  log('2026-12-22T11:03:00Z', 'buyer@example.com', 'customer', 'Sign-in failed', 'Account', null, null, { ip: '192.0.2.61' }),
  log('2026-12-17T08:05:00Z', 'support@example.com', 'support', 'Updated delivery', 'AW-10241', { status: 'packed' }, { status: 'shipped' }),
  log('2026-12-15T09:12:00Z', 'reader@example.com', 'customer', 'Bought', 'AW-10241'),
];

export const sequences = [
  { id: 1, name: 'After a purchase', trigger: 'Any purchase', is_active: true, steps: [
    { id: 1, day: 0, name: 'Order confirmation and downloads', is_marketing: false, sent: 292, clicked: 241, subject: 'Your order {{order_number}} is confirmed', preview: 'Your downloads and receipt are inside.', body: '# Thank you, {{first_name|reader}}\n\nYour payment went through and {{book_title|your order}} is yours.\n\n{{download_link}}\n\nIf you ordered a printed book, we will email you when it leaves us.\n\n[See your order]({{order_link}})' },
    { id: 2, day: 2, name: 'Getting the most from the book', is_marketing: true, sent: 214, clicked: 88, subject: 'A good way into {{book_title|your book}}', preview: 'Ten quiet minutes is enough to start.', body: '# Start anywhere quiet\n\nHello {{first_name|there}}. You do not need a free weekend. Ten minutes is a fair start.\n\nThe journal has notes and reading guides to go with it.\n\n[Open the journal](/journal)' },
    { id: 3, day: 5, name: 'Books that go with it', is_marketing: true, sent: 187, clicked: 61, subject: 'Next to {{book_title|your book}} on our shelf', preview: 'Three we would put beside it.', body: '# If you liked that\n\n{{first_name|Reader}}, these sit well beside {{book_title|the book you bought}}.\n\n{{recommended_books}}' },
    { id: 4, day: 10, name: 'Review request', is_marketing: true, sent: 150, clicked: 39, subject: 'What did you make of {{book_title|it}}?', preview: 'Two honest sentences help the next reader.', body: '# Tell the next reader\n\nTwo honest sentences are plenty, {{first_name|friend}}. Good or bad.\n\n[Write a review]({{order_link}})' },
    { id: 5, day: 18, name: 'Other books in the store', is_marketing: true, sent: 121, clicked: 30, subject: 'A few more for you', preview: 'With something off, if you want it.', body: '# Still reading?\n\n{{recommended_books}}\n\nUse the code {{coupon_code|WELCOME10}} at checkout if one takes your fancy.' },
    { id: 6, day: 30, name: 'New arrivals', is_marketing: true, sent: 96, clicked: 22, subject: 'New on the shelf since you were last in', preview: 'Chosen from what you like to read.', body: '# New since your last visit\n\n{{recommended_books}}\n\n[See everything new](/shop?sort=newest)' },
  ] },
];
export const emailQueue = [
  { id: 1, to: 'reader@example.com', step: 'Books that go with it', send_at: '2026-12-24T18:00:00Z', status: 'waiting', attempts: 0 },
  { id: 2, to: 'school@example.com', step: 'Review request', send_at: '2026-12-25T08:00:00Z', status: 'waiting', attempts: 0 },
  { id: 3, to: 'buyer@example.com', step: 'Order confirmation and downloads', send_at: '2026-12-22T10:58:00Z', status: 'failed', attempts: 5 },
];
export const quotes = [{ id: 1, organisation: 'Demo School Office', contact: 'Demo contact', copies: 180, total_kobo: 216000000, status: 'New', created_at: '2026-12-23' }, { id: 2, organisation: 'Demo Reading Circle', contact: 'Demo contact', copies: 110, total_kobo: 39600000, status: 'Invoice sent', created_at: '2026-12-14' }];
export const scripts = [{ id: 1, name: 'Example chatbot', position: 'body', is_active: false, is_test: true, include: '/, /shop*', exclude: '/checkout*', device: 'all', delay_seconds: 5, domains: 'chat.example.com', code: '<!-- Paste the code your chatbot company gives you -->', versions: [{ at: '2026-12-20T12:00:00Z', by: 'owner@example.com' }, { at: '2026-12-18T09:30:00Z', by: 'owner@example.com' }] }];
