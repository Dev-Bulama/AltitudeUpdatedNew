import express from 'express';
import { config } from './config.js';
import { same } from './secrets.js';

/**
 * Refuses posts another site started. Browsers say where a request came from;
 * signed-in people must also send the token our own pages put in every form.
 */
export function sameOrigin(req) {
  const site = req.get('sec-fetch-site'), origin = req.get('origin');
  if (site ? !['same-origin', 'none'].includes(site) : origin && config.appUrl && origin !== config.appUrl) return false;
  const token = req.res.locals.csrf; if (!token) return true;
  const given = req.get('x-csrf-token') || req.body?._csrf;
  return typeof given === 'string' && same(given, token);
}
export const form = [
  express.urlencoded({ extended: false, limit: '24kb', parameterLimit: 200 }),
  (req, res, next) => {
    req.body ??= {};
    if (sameOrigin(req)) return next();
    return res.status(403).page('pages/message', { title: 'Please try again', message: 'That form was too old, or came from somewhere else. Go back, reload the page and try once more.', noindex: true });
  },
];
/** Zod issues as { field: first message }, in the order they were found. */
export function fieldErrors(error) {
  const out = {};
  for (const { path, message } of error.issues) out[path[0]] ??= message;
  return out;
}
