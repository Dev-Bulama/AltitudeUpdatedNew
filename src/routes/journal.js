import { Router } from 'express';
import { getBooksByIds } from '../services/catalogue.js';
import { getEntry, listEntries, listTags } from '../services/content.js';

export const journal = Router();

journal.get('/journal', async (req, res) => {
  const tags = await listTags(), tag = tags.includes(req.query.tag) ? req.query.tag : null;
  await res.page('pages/journal', {
    title: tag ? `Journal: ${tag}` : 'Journal', description: 'Behind the scenes, author notes, excerpts and reading guides from the people who write our books.',
    noindex: Boolean(tag), tags, tag, entries: await listEntries({ tag }),
  });
});

journal.get('/journal/:slug', async (req, res, next) => {
  const entry = await getEntry(req.params.slug);
  if (!entry) return next();
  const [[book], all] = await Promise.all([getBooksByIds([entry.book_id]), listEntries()]);
  const { origin } = res.locals, image = `/img/scenes/${entry.cover}-1200.webp`;
  return res.page('pages/entry', {
    title: entry.title, description: entry.excerpt, ogImage: image, entry, book, more: all.filter((e) => e.id !== entry.id).slice(0, 3),
    jsonLd: { '@context': 'https://schema.org', '@type': 'Article', headline: entry.title, description: entry.excerpt, image: origin + image, datePublished: entry.published_at, author: { '@type': 'Person', name: entry.author.name }, isAccessibleForFree: entry.access === 'public', about: { '@type': 'Book', name: book.title } },
  });
});
