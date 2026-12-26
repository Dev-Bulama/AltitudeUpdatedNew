// The pages a new shop starts with. All but Delivery are the owner's own, from
// ../site-content.js. Delivery is a draft from the brief's rules: the owner
// must check it before launch.
import { pages } from '../site-content.js';

const page = (id, slug, title, description, sections, more = {}) => ({ id, slug, title, status: 'published', seo: { title, description }, sections: sections.map(([type, props], i) => ({ id: `s${i + 1}`, type, is_hidden: false, props })), ...more });
const policy = (id, slug, title, description, intro, html) => page(id, `policies/${slug}`, title, description, [['page_header', { heading: title, body: intro }], ['rich_text', { html }]], { is_draft_policy: true });

export const sitePages = [
  ...pages.slice(1),
  policy(7, 'delivery', 'Delivery', 'Where we deliver, what it costs and how to follow a parcel.', 'Where we deliver, what it costs and how to follow a parcel.', `<h2>Where we deliver</h2><p>We post printed books across Africa and to many countries beyond it. Every country we deliver to is listed at the end of this page. If yours is not there, <a href="/contact">write to us</a> before you order.</p><p>Ebooks need no delivery. They are ready as soon as you pay, wherever you are.</p><h2>What it costs</h2><p>The price depends on where you are, how heavy the parcel is and how fast you want it. For international orders you can choose tracked airmail or a faster international courier. Checkout shows each choice with its price and expected dates before you pay.</p><h2>Import tax and customs</h2><p>When a parcel crosses a border, the country it arrives in may charge import tax or customs fees. These are not part of our price. They are paid by the person receiving the parcel. Customs checks can also add to the delivery time.</p><h2>Free delivery</h2><p>Larger orders sent within Nigeria get free standard delivery. Your cart tells you how close you are. For every other country, the price is the one shown at checkout.</p><h2>Following your parcel</h2><p>Use your order number and email on the <a href="/track">tracking page</a>.</p><h2>Many copies at once</h2><p>For a school, team, program or event in any country, <a href="/partnership">tell us what you need</a> and we will send you a price.</p>`),
];
