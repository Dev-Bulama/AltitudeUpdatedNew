// REAL TITLE, not demo data. All wording is taken from the printed jacket.
// details_pending: prices and stock are placeholders, and page count, size,
// ISBN, narrator and publication date are not known yet. The site leaves
// unknown facts out instead of guessing. Remove the flag once they are filled in.
const about = [
  'Duke Ofotare writes from earned ground. He did not arrive at discipline, clarity, and responsibility through theory, comfort, or borrowed language, but through pressure, survival, hard self-confrontation, and the refusal to remain trapped inside the conditions that tried to define him.',
  'That is what gives his work its edge: He speaks from the kind of knowledge that costs. He is not interested in decorating pain, flattering weakness, or feeding people emotional language they can hide behind.',
];

export const dukeOfotare = {
  id: 5, slug: 'duke-ofotare', name: 'Duke Ofotare', is_demo: false, role: 'Author of No Excuses. No Miracles.', portrait: 'duke-ofotare', is_photo: true,
  short_bio: about[0], biography: about, quote: null,
  statement: 'Truth that exposes, discipline that rebuilds, and the kind of seriousness that can actually alter a life.',
  feature_image: { src: '/img/scenes/no-excuses-no-miracles-stack', alt: 'Three hardback copies of No Excuses. No Miracles. on a yellow background, one standing on the other two' },
};

export const noExcuses = {
  id: 13, slug: 'no-excuses-no-miracles', title: 'No Excuses. No Miracles.', subtitle: 'A manifesto against mental slavery and continental decay',
  hook: 'Work that does not comfort illusion, but confronts it.',
  authors: [5], category_id: 5, cover_color: '#33291f', status: 'published', language: 'English', is_demo: false, is_featured: true, details_pending: true, supplied_cover: true,
  published_at: '2026-12-20', // only used for ordering while details are pending
  series_id: null, sample: null, tags: [], related: [5, 1, 10], toc: [], who_for: [],
  inside: { heading: 'About the author', paragraphs: about },
  description: '<p>This is a book about the beliefs, excuses, inherited patterns, and habits of surrender that keep people weak, keep leaders unserious, and keep communities trapped in cycles they should have outgrown long ago.</p><p>It speaks to both the individual and the wider culture. It challenges falsehoods, defends what is necessary, and calls people back to responsibility, structure, and stronger standards of thought and action.</p>',
};

const row = (id, type, naira, more = {}) => ({ id, book_id: 13, type, price_kobo: naira * 100, sale_price_kobo: null, is_active: true, sku: `AW-013-${type.slice(0, 2).toUpperCase()}`, ...more });
export const noExcusesFormats = [
  row(901, 'physical', 15000, { binding: 'Hardcover', stock: 50, pages: null, weight_g: null, dimensions: null, isbn: null }),
  row(902, 'ebook', 6500, { files: ['PDF', 'EPUB'], pages: null, file_size_kb: null }),
  row(903, 'audiobook', 9500, { duration_minutes: null, narrator: null, chapter_count: null, sample_url: null }),
  row(904, 'complete', 25000),
];
