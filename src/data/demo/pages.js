// The pages a new shop starts with. All but Delivery are the owner's own, from
// ../site-content.js. Delivery is a draft from the brief's rules: the owner
// must check it before launch.
import { pages } from '../site-content.js';

const page = (id, slug, title, description, sections, more = {}) => ({ id, slug, title, status: 'published', seo: { title, description }, sections: sections.map(([type, props], i) => ({ id: `s${i + 1}`, type, is_hidden: false, props })), ...more });
const policy = (id, slug, title, description, intro, html) => page(id, `policies/${slug}`, title, description, [['page_header', { heading: title, body: intro }], ['rich_text', { html }]], { is_draft_policy: true });

export const sitePages = [
  ...pages.slice(1),
  policy(7, 'delivery', 'Delivery', 'Where we deliver, what it costs and how to follow a parcel.', 'Where we deliver, what it costs and how to follow a parcel.', `<h2>Where we deliver</h2><p>Every state in Nigeria and the Federal Capital Territory, and a list of countries abroad.</p><h2>What it costs</h2><p>The price depends on where you are, how heavy the parcel is and how fast you want it. Checkout shows each choice with its price and expected dates before you pay.</p><h2>Free delivery</h2><p>Standard delivery in Nigeria is free on larger orders. Your cart tells you how close you are.</p><h2>Following your parcel</h2><p>Use your order number and email on the <a href="/track">tracking page</a>.</p><h2>Outside Nigeria</h2><p>Your country may charge import tax. That is paid by the person receiving the parcel.</p>`),
];
