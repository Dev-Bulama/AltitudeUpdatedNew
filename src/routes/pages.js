import { Router } from 'express';
import { face } from '../services/media.js';
import { z } from 'zod';
import { fieldErrors, form } from '../lib/forms.js';
import { newToken } from '../lib/secrets.js';
import { settingOf } from '../lib/settings.js';
import { store } from '../lib/store.js';
import { db } from '../db/connection.js';
import { allow } from '../services/limits.js';
import { queueEmail, sendSoon } from '../services/outbox.js';
import { getAuthorBySlug, listAuthors } from '../services/catalogue.js';
import { getPage, listEntries } from '../services/content.js';

export const pagesRouter = Router();
const show = async (req, res, next, data = {}) => {
  const page = await getPage(req.path.replace(/^\/|\/$/g, ''));
  if (!page || page.slug === 'home') return next();
  const faq = page.sections.find((s) => s.type === 'faq');
  return res.page('pages/page', { page, title: page.seo.title, description: page.seo.description, values: {}, errors: {}, sent: false, jsonLd: faq ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.props.items.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })) } : null, ...data });
};
/** Where messages go: the reply address, the public one, or the owner. */
const inbox = async () => settingOf(store.groups, 'reply_to') || settingOf(store.groups, 'support_email') || (await db('users').where({ role: 'super_admin', status: 'active' }).orderBy('id').first('email'))?.email || '';
const Message = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(80), email: z.string().trim().max(254).pipe(z.email('Enter an email address like name@example.com.')),
  message: z.string().trim().min(10, 'Tell us a little more, so we can help.').max(2000), order: z.string().trim().max(20).default(''),
});
pagesRouter.post('/contact', form, async (req, res, next) => {
  const values = Object.fromEntries(['name', 'email', 'order', 'message'].map((k) => [k, typeof req.body[k] === 'string' ? req.body[k].slice(0, 2000) : '']));
  const parsed = Message.safeParse(values), errors = parsed.success ? {} : fieldErrors(parsed.error);
  if (parsed.success && db) {
    if (!(await allow(`contact:${req.ip}`, 5, 60))) errors.message = 'That is several messages in one hour. Wait a while and try again.';
    else { const m = parsed.data; await queueEmail('contact', { key: `contact:${newToken().slice(0, 32)}`, to: await inbox(), data: { origin: res.locals.origin, name: m.name, from: m.email.toLowerCase(), order: m.order, message: m.message } }); sendSoon(); }
  }
  const sent = !Object.keys(errors).length; if (!sent) res.status(422);
  return show(req, res, next, { values, errors, sent, focusForm: true });
});

pagesRouter.get('/authors', async (req, res) => res.page('pages/authors', { title: 'Our authors', description: 'The people behind the books, and what each of them writes about.', authors: await listAuthors() }));
pagesRouter.get('/authors/:slug', async (req, res, next) => {
  const author = await getAuthorBySlug(req.params.slug);
  if (!author) return next();
  const { origin } = res.locals, photo = `${face(author)}-400.webp`;
  return res.page('pages/author', { title: author.name, description: author.short_bio, author, entries: await listEntries({ author_id: author.id }), ogImage: photo, jsonLd: { '@context': 'https://schema.org', '@type': 'Person', name: author.name, description: author.short_bio, url: origin + author.url, image: origin + photo } });
});
pagesRouter.get('/policies', (req, res) => res.redirect(302, '/policies/privacy'));
// Any page made in the page builder. Must be the last route.
pagesRouter.get('/*path', show);
