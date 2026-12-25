// DEMO DATA. Journal entries, menus, settings and page-builder JSON.
import { pages as site } from '../site-content.js';
import { journalBodies, journalTags } from './journal-bodies.js';

const j = (id, slug, kind, title, author_id, book_id, published_at, reading_minutes, excerpt, cover, access = 'public') =>
  ({ id, slug, kind, title, author_id, book_id, published_at, reading_minutes, excerpt, cover, access, body: journalBodies[id], tags: journalTags[id], status: 'published', is_demo: true });

export const journalEntries = [
  j(1, 'the-hill-behind-the-clinic', 'Behind the scenes', 'The hill behind the clinic', 1, 1, '2026-12-14', 7,
    'The first practice in the book began as a way to get through the walk to work. Here is the hill, the walk, and the page that nearly got cut.', 'journal-1'),
  j(2, 'how-to-read-a-ledger', 'Reading guide', 'How to read a ledger that lies', 2, 2, '2026-12-08', 5,
    'Six questions for book clubs reading Salt Roads North, starting with the missing camel.', 'journal-2'),
  j(3, 'nine-lamps-nine-rooms', 'Author note', 'Nine lamps, nine rooms', 2, 3, '2026-12-02', 6,
    'I drew the floor plan before I wrote a sentence. Then I lost it, and the house got stranger.', 'journal-3'),
  j(4, 'a-field-guide-to-harmattan', 'Excerpt', 'A field guide to harmattan', 4, 4, '2026-11-20', 4,
    'Dust has a direction. Once you know it, the morning reads like a page.', 'journal-4'),
  j(5, 'the-meeting-we-did-not-have', 'Excerpt', 'The meeting we did not have', 3, 5, '2026-11-05', 3,
    'A printing firm, a broken guillotine, and the best decision nobody made.', 'journal-5'),
  j(6, 'low-water-notes', 'Behind the scenes', 'Low water: notes from the reservoir', 2, 7, '2026-10-22', 8,
    'Photographs, tide tables and a deleted chapter, for readers who own the book.', 'journal-6', 'buyers'),
];

export const settings = {
  store_name: 'Altitude Within',
  tagline: 'Ideas that rebuild minds, lives and societies',
  support_email: 'info@altitudewithin.com',
  currency: 'NGN',
  locale: 'en-NG',
  timezone: 'Africa/Lagos',
  announcement: { is_active: true, text: 'Preview store. Titles by other authors are demos.' },
};

export const menus = {
  header: [
    { label: 'Home', url: '/' }, { label: 'Books', url: '/shop' }, { label: 'Audit', url: '/audit' },
    { label: 'About Us', url: '/about' }, { label: 'Free Resources', url: '/free-resources' }, { label: 'Blog', url: '/journal' },
  ],
  button: { label: 'Get in touch', url: '/contact' },
  footer: [
    { heading: 'Read', links: [
      { label: 'All books', url: '/shop' }, { label: 'Guides and journals', url: '/categories/guides-and-journals' },
      { label: 'Free resources', url: '/free-resources' }, { label: 'Altitude Audit', url: '/audit' }, { label: 'Blog', url: '/journal' } ] },
    { heading: 'Your order', links: [
      { label: 'Track an order', url: '/track' }, { label: 'My Library', url: '/account/library' },
      { label: 'Redeem a gift', url: '/redeem' }, { label: 'Bulk orders', url: '/bulk-orders' },
      { label: 'Delivery', url: '/policies/delivery' }, { label: 'Refund policy', url: '/policies/refunds' } ] },
    { heading: 'Altitude Within', links: [
      { label: 'About us', url: '/about' }, { label: 'Partnership', url: '/partnership' },
      { label: 'Contact us', url: '/contact' }, { label: 'Privacy policy', url: '/policies/privacy' },
      { label: 'Terms and conditions', url: '/policies/terms' } ] },
  ],
};

// One row of `pages`, edited in the page builder.
export const pages = [site[0]];
