// DEMO DATA. Journal entries, menus, settings and page-builder JSON.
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
  tagline: 'Books in print, ebook and audio',
  currency: 'NGN',
  locale: 'en-NG',
  timezone: 'Africa/Lagos',
  announcement: { is_active: true, text: 'Preview store. Prices are examples, and other titles are demos.' },
};

export const menus = {
  header: [
    { label: 'Shop', url: '/shop' },
    { label: 'Collections', url: '/collections' },
    { label: 'Authors', url: '/authors' },
    { label: 'Journal', url: '/journal' },
    { label: 'Bulk orders', url: '/bulk-orders' },
  ],
  footer: [
    { heading: 'Read', links: [
      { label: 'All books', url: '/shop' }, { label: 'Ebooks', url: '/shop?format=ebook' },
      { label: 'Audiobooks', url: '/shop?format=audiobook' }, { label: 'Complete Editions', url: '/shop?format=complete' },
      { label: 'Journal', url: '/journal' } ] },
    { heading: 'Your order', links: [
      { label: 'Track an order', url: '/track' }, { label: 'My Library', url: '/account/library' },
      { label: 'Redeem a gift', url: '/redeem' }, { label: 'Bulk and institutional', url: '/bulk-orders' },
      { label: 'Delivery', url: '/policies/delivery' }, { label: 'Refunds', url: '/policies/refunds' } ] },
    { heading: 'Altitude Within', links: [
      { label: 'About', url: '/about' }, { label: 'Our authors', url: '/authors' },
      { label: 'Contact and FAQ', url: '/contact' }, { label: 'Privacy', url: '/policies/privacy' },
      { label: 'Terms', url: '/policies/terms' } ] },
  ],
};

// One row of `pages`. The page builder (1E / Phase 3) edits `sections`.
export const pages = [
  {
    id: 1, slug: 'home', title: 'Home', status: 'published',
    seo: { title: 'Altitude Within: books in print, ebook and audio', description: 'A bookshop for unhurried readers. Buy each title in print, as an ebook, as an audiobook, or as a Complete Edition with all three.' },
    sections: [
      { id: 'hero', type: 'book_hero_3d', is_hidden: false, props: { book_ids: [13, 2, 3, 7] } },
      { id: 'new', type: 'new_arrivals', is_hidden: false, props: { heading: 'New on the shelf', limit: 6 } },
      { id: 'formats', type: 'browse_formats', is_hidden: false, props: { heading: 'Hold it, load it, or hear it' } },
      { id: 'best', type: 'bestsellers', is_hidden: false, props: { heading: 'What people are buying', limit: 5 } },
      { id: 'collections', type: 'collections', is_hidden: false, props: { heading: 'Shelves for a mood', collection_ids: [1, 2, 3] } },
      { id: 'complete', type: 'complete_edition', is_hidden: false, props: { heading: 'One book, all three ways', book_id: 13, body: 'The Complete Edition puts the printed book in the post, the ebook on your phone and the audiobook in your ears. You pay once, for less than the three cost apart.' } },
      { id: 'author', type: 'featured_author', is_hidden: false, props: { author_id: 5 } },
      { id: 'journal', type: 'journal_latest', is_hidden: false, props: { heading: 'From the journal', limit: 4 } },
      { id: 'reviews', type: 'reviews', is_hidden: false, props: { heading: 'Readers, in their own words', review_ids: [4, 1, 2, 3] } },
      { id: 'newsletter', type: 'newsletter', is_hidden: false, props: { heading: 'One letter a month', body: 'New books, one good excerpt, and nothing you have to act on by Friday.' } },
    ],
  },
];
