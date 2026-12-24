// DEMO DATA. One invented reader, shown by "Look round the demo account".
export const demoUser = { id: 1, name: 'Demo Reader', email: 'reader@example.com', role: 'customer', joined_at: '2026-10-02', has_two_factor: false };
export const demoAddresses = [
  { id: 1, label: 'Home', recipient: 'Demo Reader', phone: '0800 000 0000', address: '1 Example Street', landmark: 'Opposite the demo library', city: 'Port Harcourt', lga: 'Obio-Akpor', state: 'Rivers', country: 'NG', is_default: true },
  { id: 2, label: 'Office', recipient: 'Demo Reader, front desk', phone: '0800 000 0001', address: '20 Sample Close', landmark: '', city: 'Ikeja', lga: 'Ikeja', state: 'Lagos', country: 'NG', is_default: false },
];
export const demoWishlist = [{ book_id: 13, format: 'complete' }, { book_id: 3, format: 'physical' }, { book_id: 9, format: 'physical' }];
// percent is reading or listening position, saved per format in Phase 6.
export const demoProgress = [{ book_id: 2, type: 'ebook', percent: 38, at: 'Chapter 5' }, { book_id: 7, type: 'ebook', percent: 100, at: 'Finished' }, { book_id: 5, type: 'audiobook', percent: 12, at: 'Chapter 1, 8 minutes in' }];
export const demoNotes = [
  { id: 1, book_id: 7, kind: 'Note', created_at: '2026-12-18', body: 'The ferry scene is the whole book in two pages. Read it again when the rains come.' },
  { id: 2, book_id: 2, kind: 'Passage', created_at: '2026-12-16', body: 'A note I made about the first ledger, to find again before book club.' },
];
export const demoSessions = [{ id: 1, device: 'Chrome on Android', place: 'Lagos, Nigeria', last_seen_at: '2026-12-24T09:10:00Z', is_current: true }, { id: 2, device: 'Safari on Mac', place: 'Port Harcourt, Nigeria', last_seen_at: '2026-12-20T18:42:00Z', is_current: false }];
export const demoPreferences = { recommendations: true, new_books: true, journal: false };
