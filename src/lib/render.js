import path from 'node:path';
import ejs from 'ejs';
import { config } from './config.js';

/** Adds res.page(view, data): renders the view, then wraps it in the layout. */
export const renderer = (views) => {
  const options = { cache: config.isProduction, views: [views] };
  const render = (file, data) => ejs.renderFile(path.join(views, `${file}.ejs`), data, options);
  return (req, res, next) => {
    res.page = async (view, data = {}) => {
      const locals = { description: '', noindex: false, title: '', scripts: [], jsonLd: null, ogImage: '/img/brand/og.jpg', ...res.locals, ...data };
      const body = await render(view, locals);
      res.type('html').send(await render(`layouts/${locals.layout || 'main'}`, { ...locals, body }));
    };
    res.fragment = async (view, data = {}) => { res.type('html').send(await render(view, { ...res.locals, ...data })); };
    next();
  };
};
