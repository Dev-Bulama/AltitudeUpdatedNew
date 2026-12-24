// DEMO DATA for the admin screens: people, activity, emails, scripts.
import { DEFAULT_SEQUENCE } from '../emails.js';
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

const figures = [[214, 88, 3, 0], [187, 61, 4, 6450000], [150, 39, 1, 0], [121, 30, 2, 3875000], [96, 22, 1, 2250000]];
export const sequences = [{ id: 1, name: DEFAULT_SEQUENCE.name, trigger: 'any', is_active: true, steps: DEFAULT_SEQUENCE.steps.map((s, i) => ({ id: i + 2, hour: '09:00', is_active: true, coupon_code: '', topic: 'recommendations', ...s, ...Object.fromEntries(['sent', 'clicked', 'left', 'revenue_kobo'].map((k, n) => [k, figures[i][n]])), failed: 0 })) }];
export const emailQueue = [
  { id: 1, to: 'reader@example.com', step: 'Books that go with it', send_at: '2026-12-24T18:00:00Z', status: 'waiting', attempts: 0 },
  { id: 2, to: 'school@example.com', step: 'Review request', send_at: '2026-12-25T08:00:00Z', status: 'waiting', attempts: 0 },
  { id: 3, to: 'buyer@example.com', step: 'Order confirmation and downloads', send_at: '2026-12-22T10:58:00Z', status: 'failed', attempts: 5 },
];
export const quotes = [{ id: 1, organisation: 'Demo School Office', contact: 'Demo contact', copies: 180, total_kobo: 216000000, status: 'New', created_at: '2026-12-23' }, { id: 2, organisation: 'Demo Reading Circle', contact: 'Demo contact', copies: 110, total_kobo: 39600000, status: 'Invoice sent', created_at: '2026-12-14' }];
export const scripts = [{ id: 1, name: 'Example chatbot', position: 'body', is_active: false, is_test: true, include: '/, /shop*', exclude: '/checkout*', device: 'all', delay_seconds: 5, domains: 'chat.example.com', code: '<!-- Paste the code your chatbot company gives you -->', versions: [{ at: '2026-12-20T12:00:00Z', by: 'owner@example.com' }, { at: '2026-12-18T09:30:00Z', by: 'owner@example.com' }] }];
