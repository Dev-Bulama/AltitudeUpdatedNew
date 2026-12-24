// Links inside emails, and the address the hosting cron job calls.
import express, { Router } from 'express';
import { config } from '../lib/config.js';
import { same } from '../lib/secrets.js';
import { db } from '../db/connection.js';
import { runCron } from '../services/cron.js';
import { confirmJoin, countClick, knowsToken, unsubscribe } from '../services/sequences.js';

export const emailRouter = Router();
if (db) {
  emailRouter.all('/cron/run', async (req, res) => {
    res.set('Cache-Control', 'no-store'); if (!['GET', 'POST'].includes(req.method)) return res.status(405).end();
    if (!config.cronSecret) return res.status(503).json({ ok: false, message: 'Set CRON_SECRET first, with 20 characters or more.' });
    if (!same(req.get('x-cron-secret') || '', config.cronSecret)) return res.status(403).json({ ok: false });
    return res.json({ ok: true, ...await runCron(res.locals.origin) });
  });
  emailRouter.get('/c/:token', async (req, res) => {
    const to = typeof req.query.to === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(req.query.to) ? req.query.to : '/';
    if (req.method === 'GET') await countClick(req.params.token).catch(() => {}); // HEAD is a mail scanner, not a person
    return res.redirect(302, to);
  });
  const page = (res, data) => res.page('pages/unsubscribe', { title: 'Email preferences', noindex: true, done: false, action: res.locals.path, ...data });
  const old = (res) => res.status(410).page('pages/message', { title: 'This link has expired', message: 'It may be from an old email. Sign in to choose which emails you get, or write to us and we will take you off the list.', action: ['Email preferences', '/account/emails'], noindex: true });
  // Opening the link only asks: mail scanners open links too.
  emailRouter.get('/u/:token', async (req, res) => (await knowsToken(req.params.token) ? page(res) : old(res)));
  // Mail apps post here themselves for one-click unsubscribe, so there is no
  // form token to check. The link is the proof.
  emailRouter.post('/u/:token', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => (await unsubscribe(req, req.params.token) ? page(res, { done: true }) : old(res)));
  emailRouter.get('/join/:token', async (req, res) => (await knowsToken(req.params.token) ? res.page('pages/join', { title: 'Confirm your email address', noindex: true }) : old(res)));
  emailRouter.post('/join/:token', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => (await confirmJoin(req, req.params.token) ? res.page('pages/message', { title: 'You are on the list', message: 'The next letter will come to you. Every one has a link to stop them.', action: ['Browse the shop', '/shop'], noindex: true }) : old(res)));
}
