// The Altitude Audit and the free downloads.
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { readCookie, writeCookie } from '../lib/cookies.js';
import { fieldErrors, form } from '../lib/forms.js';
import { newToken } from '../lib/secrets.js';
import * as growth from '../services/growth.js';
import { canSend } from '../services/mail.js';
import { allow } from '../services/limits.js';
import { queueEmail, sendSoon } from '../services/outbox.js';

export const growthRouter = Router();
const Person = z.object({ name: z.string().trim().max(80).default(''), email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter an email address like name@example.com.')), join: z.string().optional().transform((v) => v === '1') });
const values = (b) => ({ name: typeof b.name === 'string' ? b.name.slice(0, 80) : '', email: typeof b.email === 'string' ? b.email.slice(0, 254) : '', join: b.join === '1' });
const YEAR = 365 * 86400;
const busy = 'That is a lot in one hour. Wait a while and try again.';

const testPage = (res, data = {}) => res.page('pages/audit-test', { title: 'Take the Altitude Audit', description: 'Honest answers, about five minutes, and a free 7-day prescription.', test: growth.auditTest(), total: growth.countQuestions(), answers: {}, values: values({}), errors: {}, ...data });
growthRouter.get('/audit/test', (req, res) => testPage(res));
growthRouter.post('/audit/test', form, async (req, res) => {
  const b = req.body, { answers, missing } = growth.readAnswers(b), person = Person.extend({ name: z.string().trim().min(1, 'Enter your first name.').max(80) }).safeParse(b), errors = person.success ? {} : fieldErrors(person.error);
  if (missing) errors[missing] = 'Answer every question, so the result means something.';
  if (!Object.keys(errors).length && !(await allow(`audit:${req.ip}`, 30, 60) && await allow(`audit:${person.data.email}`, 6, 1440))) errors.email = busy;
  if (Object.keys(errors).length) return testPage(res.status(422), { answers, values: values(b), errors });
  const { scores, type } = growth.scoreAnswers(answers), { email, name, join } = person.data;
  if (db) {
    await growth.saveLead({ source: 'audit', email, name, item: type.title, scores: Object.fromEntries(scores.map((s) => [s.key, s.percent])), wants_letters: join });
    await queueEmail('audit', { key: `audit:${newToken().slice(0, 32)}`, to: email, data: { origin: res.locals.origin, name, key: type.key, join } }); sendSoon();
  }
  writeCookie(res, 'audit', { k: type.key, n: name, s: scores.map((s) => [s.key, s.percent]), j: join ? 1 : 0 }, 30 * 86400); writeCookie(res, 'free', { ok: 1 }, YEAR);
  return res.redirect(303, `/audit/results/${growth.typeSlug(type)}`);
});
growthRouter.get('/audit/results/:type', async (req, res, next) => {
  const result = await growth.getResult(req.params.type); if (!result) return next();
  const c = readCookie(req, 'audit'), mine = c?.k === result.key && Array.isArray(c.s) ? { name: String(c.n || ''), join: Boolean(c.j), scores: growth.auditTest().types.map((t) => ({ name: t.name, percent: Math.max(0, Math.min(100, Number(c.s.find(([k]) => k === t.key)?.[1]) || 0)), is_top: t.key === result.key })) } : null;
  return res.page('pages/audit-result', { title: `Your Altitude Type: ${result.title}`, description: `${result.enemy} See what is really happening, and a 7-day prescription to correct it.`, noindex: true, result, mine });
});

const open = (req) => readCookie(req, 'free')?.ok === 1;
const resourcePage = (req, res, r, data = {}) => {
  // The pop-up asks for only the form. Same address, so caches must keep them apart.
  const common = { is_open: open(req), mailed: canSend(), values: values({}), errors: {} }; res.vary('X-Fragment');
  if (req.get('x-fragment')) return res.set('Cache-Control', 'private, no-store').fragment('partials/free-popup', { ...common, r, popup: common.is_open ? 'again' : 'first', start: common.is_open, ...data });
  return res.page('pages/free-resource', { title: `${r.title}, free`, description: r.body.slice(0, 155), ogImage: r.image ? `${r.image}-800.webp` : undefined, resource: r, others: growth.listResources().filter((x) => x.slug !== r.slug).slice(0, 4), ...common, start: req.query.ready === '1' && open(req), ...data });
};
growthRouter.get('/free-resources/:slug', async (req, res, next) => {
  const r = growth.getResource(req.params.slug); if (!r) return next();
  // The link from the email: it opens the downloads here, then leaves the address bar.
  if (req.query.k) { if (await growth.knowsLead(req.query.k)) writeCookie(res, 'free', { ok: 1 }, YEAR); return res.redirect(303, `${r.url}?ready=1`); }
  return resourcePage(req, res, r);
});
growthRouter.post('/free-resources/:slug', form, async (req, res, next) => {
  const r = growth.getResource(req.params.slug); if (!r) return next();
  const person = Person.safeParse(req.body), errors = person.success ? {} : fieldErrors(person.error);
  if (person.success && !(await allow(`free:${req.ip}`, 30, 60) && await allow(`free:${person.data.email}`, 10, 1440))) errors.email = busy;
  if (Object.keys(errors).length) return resourcePage(req, res.status(422), r, { values: values(req.body), errors });
  if (db) {
    const { email, name, join } = person.data, k = await growth.saveLead({ source: 'resource', email, name, item: r.title, wants_letters: join });
    await queueEmail('resource', { key: `free:${k.slice(0, 32)}`, to: email, data: { origin: res.locals.origin, name, title: r.title, slug: r.slug, k, join } }); sendSoon();
  }
  writeCookie(res, 'free', { ok: 1 }, YEAR); if (req.get('x-fragment')) return resourcePage(req, res, r, { is_open: true, start: true, popup: 'first' });
  return res.redirect(303, `${r.url}?ready=1`);
});
growthRouter.get('/free-resources/:slug/file', async (req, res, next) => {
  const r = growth.getResource(req.params.slug); if (!r) return next(); if (!open(req)) return res.redirect(303, r.url);
  await growth.countResource(req, r); return growth.sendResource(req, res, r, next);
});
