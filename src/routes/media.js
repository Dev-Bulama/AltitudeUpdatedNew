// Files anyone may see. Names never change meaning, so browsers keep them.
import { Router } from 'express';
import { store } from '../lib/store.js';
import { locate, storageProblem } from '../services/storage.js';

export const mediaRouter = Router();
mediaRouter.get('/media/:file', (req, res, next) => {
  const [, key, width, ext] = /^([a-f0-9]{32})(?:-(\d{3,4}))?\.(\w{2,5})$/.exec(req.params.file) || [], m = key && store.media.find((x) => x.media_key === key);
  if (!m || storageProblem || m.ext !== ext || (m.kind === 'image') !== Boolean(width)) return next();
  res.type(m.mime).set({ 'Cross-Origin-Resource-Policy': 'cross-origin' });
  // sendFile answers Range requests, which seeking in audio and video needs.
  return res.sendFile(locate('public', req.params.file), { maxAge: '1y', immutable: true, cacheControl: true }, (err) => { if (err && !res.headersSent) next(err.status === 404 ? undefined : err); });
});
