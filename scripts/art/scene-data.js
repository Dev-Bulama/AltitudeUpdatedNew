import { books, authors, bookFormats } from '../../src/data/demo/catalogue.js';
export const listBooksForArt = () => books.map((b) => ({
  id: b.id, slug: b.slug, title: b.title, hook: b.hook, color: b.cover_color, sample: b.sample,
  author: authors.find((a) => a.id === b.authors[0]).name,
  pages: bookFormats.find((f) => f.book_id === b.id && f.type === 'physical').pages,
  front: `/img/covers/${b.slug}-800.webp`, back: `/img/covers/${b.slug}-back.webp`, spine: `/img/covers/${b.slug}-spine.webp`, foil: `/img/covers/${b.slug}-foil.webp`,
}));
