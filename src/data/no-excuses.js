import { bookFormats as siteFormats, mainBook } from './site-content.js';

// REAL TITLE, not demo data. The wording is from the printed jacket and the
// owner's own site. details_pending: stock, page count, size and
// publication date are not known yet. The site leaves
// unknown facts out instead of guessing. Remove the flag once they are filled in.
const about = [
  'Duke Ofotare writes from earned ground. He did not arrive at discipline, clarity, and responsibility through theory, comfort, or borrowed language, but through pressure, survival, hard self-confrontation, and the refusal to remain trapped inside the conditions that tried to define him.',
  'That is what gives his work its edge: He speaks from the kind of knowledge that costs. He is not interested in decorating pain, flattering weakness, or feeding people emotional language they can hide behind.',
];
const more = [
  'His work speaks to both the individual and the wider culture. It confronts the beliefs, excuses, inherited patterns, and habits of surrender that keep people weak, keep leaders unserious, and keep communities trapped in cycles they should have outgrown long ago.',
  'At the center of his work is a deep concern for Africa, not only as a place of beauty, history, and possibility, but as a continent burdened by misguided faith, weak leadership, inherited distortion, and habits of waiting that have cost too much.',
];

export const dukeOfotare = {
  id: 5, slug: 'duke-ofotare', name: 'Duke Ofotare', is_demo: false, role: 'Author of No Excuses. No Miracles.', portrait: 'duke-ofotare', is_photo: true,
  short_bio: about[0], biography: [...about, ...more], quote: null,
  statement: 'Truth that exposes, discipline that rebuilds, and the kind of seriousness that can actually alter a life.',
  website: 'https://dukeofotare.com/',
  feature_image: { src: '/img/scenes/no-excuses-no-miracles-stack', alt: 'Three hardback copies of No Excuses. No Miracles. on a yellow background, one standing on the other two' },
};

/** The description this title started with, so an update can tell if staff changed it. */
export const JACKET = '<p>This is a book about the beliefs, excuses, inherited patterns, and habits of surrender that keep people weak, keep leaders unserious, and keep communities trapped in cycles they should have outgrown long ago.</p><p>It speaks to both the individual and the wider culture. It challenges falsehoods, defends what is necessary, and calls people back to responsibility, structure, and stronger standards of thought and action.</p>';

export const noExcuses = {
  id: 13, slug: 'no-excuses-no-miracles', title: 'No Excuses. No Miracles.', subtitle: 'A manifesto against mental slavery and continental decay',
  hook: 'Work that does not comfort illusion, but confronts it.',
  authors: [5], category_id: 5, cover_color: '#33291f', status: 'published', language: 'English', is_demo: false, is_featured: true, details_pending: true, supplied_cover: true,
  published_at: '2026-12-20', // only used for ordering while details are pending
  series_id: null, sample: null, tags: [], related: [101, 102, 103], toc: [], who_for: mainBook.who_for, faq: mainBook.faq,
  closing: { heading: 'No miracle has come to build the life you keep postponing.', body: 'No prophecy is coming to build the systems Africa keeps neglecting. No emotional performance is coming to replace discipline, structure, responsibility, or the hard work of rebuilding what weakness has already damaged.\n\nIf you are done protecting excuses, this book is for you. If you are ready to confront the lies, habits, and inherited patterns that keep people and nations weak, this book is for you. If you are done waiting for rescue and ready to build with greater seriousness, this book is for you.' },
  inside: { text: '“The goal is not to change your mind; the goal is to rebuild the machinery by which your mind changes.”\n— Duke Ofotare\n\nTurn the page!' },
  description: JACKET + mainBook.description_more,
};

const row = (id, type, naira, more = {}) => ({ id, book_id: 13, type, price_kobo: naira * 100, sale_price_kobo: null, is_active: true, sku: `AW-013-${type.slice(0, 2).toUpperCase()}`, ...more });
// The owner sells print and ebook today. Audio and the Complete Edition wait
// in admin, switched off, with example prices.
const PRICE = siteFormats[0].price_kobo / 100;
export const noExcusesFormats = [
  row(901, 'physical', PRICE, { binding: 'Paperback', stock: 50, pages: null, weight_g: null, dimensions: null, isbn: '978-1-0698138-0-0' }),
  row(902, 'ebook', PRICE, { files: ['PDF'], pages: null, file_size_kb: null }),
  row(903, 'audiobook', 9500, { is_active: false, duration_minutes: null, narrator: null, chapter_count: null, sample_url: null }),
  row(904, 'complete', 25000, { is_active: false }),
];
