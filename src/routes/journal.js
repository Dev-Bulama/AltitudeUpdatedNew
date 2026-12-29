import { Router } from 'express';
import { pic } from '../services/media.js';
import { getBooksByIds } from '../services/catalogue.js';
import { ownsBook } from '../services/account.js';
import { getEntry, listEntries, listTags } from '../services/content.js';

export const journal = Router();

// The blog used to live at /journal. Links to it still arrive.
journal.get(['/journal', '/journal/:slug'], (req, res) => res.redirect(301, req.originalUrl.replace(/^\/journal/i, '/blog')));

journal.get('/blog', async (req, res) => {
  const tags = await listTags(), tag = tags.includes(req.query.tag) ? req.query.tag : null;
  await res.page('pages/journal', {
    title: tag ? `Blog: ${tag}` : 'Blog', description: 'Ideas and articles on independent thinking, personal responsibility, and disciplined action.',
    noindex: Boolean(tag), tags, tag, entries: await listEntries({ tag }),
  });
});

journal.get('/blog/:slug', async (req, res, next) => {
  const about = (await listEntries()).find((e) => e.slug === req.params.slug);
  const entry = about && await getEntry(about.slug, { owns: await ownsBook(res.locals.viewer, about.book_id) });
  if (!entry) return next();
  const [[book], all] = await Promise.all([getBooksByIds([entry.book_id]), listEntries()]);
  const { origin } = res.locals, image = `${pic(entry.cover)}-1200.webp`;
  return res.page('pages/entry', {
    title: entry.title, description: entry.excerpt, ogImage: image, entry, book, more: all.filter((e) => e.id !== entry.id).slice(0, 3),
    jsonLd: { '@context': 'https://schema.org', '@type': 'Article', headline: entry.title, description: entry.excerpt, image: origin + image, datePublished: entry.published_at, author: { '@type': 'Person', name: entry.author.name }, isAccessibleForFree: entry.access === 'public', about: { '@type': 'Book', name: book.title } },
  });
});
