import express from 'express';

/** Refuses posts that another site started. Phase 2 adds CSRF tokens as well. */
export const sameOrigin = (req) => { const s = req.get('sec-fetch-site'); return !s || s === 'same-origin' || s === 'none'; };
export const form = [
  express.urlencoded({ extended: false, limit: '24kb', parameterLimit: 200 }),
  (req, res, next) => {
    req.body ??= {};
    if (sameOrigin(req)) return next();
    return res.status(403).page('pages/message', { title: 'Please try again', message: 'That form was sent from somewhere else. Go back to our page and try once more.', noindex: true });
  },
];
/** Zod issues as { field: first message }, in the order they were found. */
export function fieldErrors(error) {
  const out = {};
  for (const { path, message } of error.issues) out[path[0]] ??= message;
  return out;
}
