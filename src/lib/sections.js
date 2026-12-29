// Page-builder section types. One list drives the editor's forms, the server's
// validation and what a page may contain. `views/sections/<type>.ejs` draws it.
import { z } from 'zod';
import { cleanHtml } from './sanitize.js';

const f = (name, label, kind = 'text', more = {}) => ({ name, label, kind, ...more });
const heading = f('heading', 'Heading', 'text', { required: true }), body = f('body', 'Text', 'area');
export const SECTION_TYPES = {
  page_header: { label: 'Hero', fields: [heading, body, f('tone', 'Background', 'choice', { choices: { gold: 'Gold', night: 'Bookshelves' } })] },
  book_hero_3d: { label: '3D book hero', fields: [f('book_ids', 'Books, up to five', 'books', { max: 5 })] },
  rich_text: { label: 'Rich text', fields: [f('html', 'Text', 'rich', { required: true })] },
  image_text: { label: 'Image and text', fields: [heading, f('body', 'Text', 'rich'), f('image', 'Image', 'image'), f('alt', 'Describe the image'), f('cta', 'Link', 'link'), f('cta2', 'Second link', 'link')] },
  statement: { label: 'Statement', fields: [f('kicker', 'Small line above'), heading, f('body', 'Text. Leave an empty line between paragraphs', 'area'), f('tone', 'Background', 'choice', { choices: { plain: 'Plain', night: 'Dark' } }), f('cta', 'Button', 'link'), f('cta2', 'Second link', 'link')] },
  features: { label: 'List of points', fields: [heading, body, f('items', 'Points', 'list', { of: [f('title', 'Point', 'text', { required: true }), f('body', 'Text', 'area')] })] },
  link_list: { label: 'Big links', fields: [f('heading', 'Heading'), f('items', 'Links', 'list', { of: [f('label', 'Label', 'text', { required: true }), f('url', 'Goes to', 'url', { required: true })] })] },
  bio_page: { label: 'Link in bio', fields: [f('badge', 'Small line at the top'), f('book_id', 'Book', 'book'), f('quote', 'Words under the cover', 'area'), f('links', 'Buttons. The first is gold', 'list', { of: [f('label', 'Label', 'text', { required: true }), f('url', 'Goes to', 'url', { required: true })] }), f('stats', 'Figures', 'list', { of: [f('value', 'Figure', 'text', { required: true }), f('label', 'What it counts', 'text', { required: true })] }), f('closing', 'Last line'),
    f('about_heading', 'About: heading. Words after | are gold'), f('about', 'About: parts. Several lines become a list', 'list', { of: [f('title', 'Title', 'text', { required: true }), f('body', 'Text', 'area')] }),
    f('bulk_heading', 'Bulk: heading. Words after | are gold'), f('bulk_body', 'Bulk: text', 'area'), f('bulk_links', 'Bulk: buttons', 'list', { of: [f('label', 'Label', 'text', { required: true }), f('url', 'Goes to', 'url', { required: true })] }), f('bulk_closing', 'Bulk: last line'), f('social_heading', 'Social: heading. Words after | are gold'), f('social_closing', 'Social: last line')] },
  audit_invite: { label: 'Altitude Audit', fields: [heading, body, f('label', 'Button text', 'text', { required: true })] },
  free_resources: { label: 'Free resources', fields: [f('heading', 'Heading'), body, f('limit', 'How many', 'number')] },
  partner_form: { label: 'Partnership form', fields: [heading, body] },
  gallery: { label: 'Gallery', fields: [f('heading', 'Heading'), f('items', 'Images', 'list', { of: [f('image', 'Image', 'image'), f('alt', 'Describe the image')] })] },
  book_grid: { label: 'Book grid', fields: [heading, f('book_ids', 'Books', 'books', { max: 12 })] },
  book_carousel: { label: 'Book carousel', fields: [heading, f('book_ids', 'Books', 'books', { max: 12 })] },
  featured_author: { label: 'Featured author', fields: [f('author_id', 'Author', 'author')] },
  quote: { label: 'Quote', fields: [f('body', 'Quote', 'area', { required: true }), f('source', 'Who said it')] },
  reviews: { label: 'Reviews', fields: [heading, f('review_ids', 'Reviews', 'reviews')] },
  faq: { label: 'FAQ', fields: [heading, f('items', 'Questions', 'list', { of: [f('q', 'Question', 'text', { required: true }), f('a', 'Answer', 'area', { required: true }), f('link', 'Link', 'link')] })] },
  video: { label: 'Video', fields: [heading, body, f('video', 'Video file from Media', 'file'), f('image', 'Still image', 'image')] },
  statistics: { label: 'Statistics', fields: [f('heading', 'Heading'), f('items', 'Figures', 'list', { of: [f('value', 'Figure', 'text', { required: true }), f('label', 'What it counts', 'text', { required: true })] })] },
  team: { label: 'Team', fields: [heading, f('items', 'People', 'list', { of: [f('name', 'Name', 'text', { required: true }), f('role', 'Role'), f('image', 'Photo', 'image')] })] },
  timeline: { label: 'Timeline', fields: [heading, f('items', 'Steps', 'list', { of: [f('title', 'Title', 'text', { required: true }), f('body', 'Text', 'area')] })] },
  call_to_action: { label: 'Call to action', fields: [heading, body, f('label', 'Button text', 'text', { required: true }), f('url', 'Goes to', 'url', { required: true }), f('cta', 'Second link', 'link')] },
  newsletter: { label: 'Newsletter', fields: [heading, body] },
  contact_form: { label: 'Contact form', fields: [heading, body] },
  spacer: { label: 'Space', fields: [f('size', 'Size', 'choice', { choices: { small: 'Small', medium: 'Medium', large: 'Large' } })] },
  new_arrivals: { label: 'New arrivals', fields: [heading, f('limit', 'How many', 'number')] },
  bestsellers: { label: 'Bestsellers', fields: [heading, f('limit', 'How many', 'number')] },
  browse_formats: { label: 'Browse by format', fields: [heading] },
  collections: { label: 'Collections', fields: [heading, f('collection_ids', 'Collections', 'collections')] },
  complete_edition: { label: 'Complete Edition', fields: [heading, body, f('book_id', 'Book', 'book')] },
  journal_latest: { label: 'Latest blog articles', fields: [heading, f('limit', 'How many', 'number')] },
};

export const safeUrl = (v) => /^(\/(?![/\\])|https:\/\/|mailto:|#)[^\s<>"']*$/.test(v);
const ids = z.array(z.coerce.number().int().positive()).max(12);
const schemas = {
  text: z.string().trim().max(200), area: z.string().trim().max(2000), rich: z.string().max(40000), number: z.coerce.number().int().min(1).max(12), books: ids, reviews: ids, collections: ids,
  book: z.number().int().positive().nullable(), author: z.number().int().positive().nullable(), image: z.string().max(200).regex(/^(\/(img|media)\/[\w\-/.]+)?$/, 'Choose an image from Media.'), file: z.string().max(200).regex(/^(\/media\/[\w\-/.]+)?$/, 'Choose a file from Media.'),
  url: z.string().trim().max(300).refine(safeUrl, 'Use a link that starts with / or https://'),
};
const shape = (fields) => z.object(Object.fromEntries(fields.map((x) => {
  let s = x.kind === 'list' ? z.array(shape(x.of)).max(24) : x.kind === 'choice' ? z.enum(Object.keys(x.choices)) : x.kind === 'link' ? z.object({ label: schemas.text.min(1), url: schemas.url }).nullable() : schemas[x.kind];
  if (x.required && ['text', 'area', 'rich'].includes(x.kind)) s = s.min(1, `${x.label} cannot be empty.`);
  if (x.kind === 'rich') s = s.transform(cleanHtml);
  return [x.name, x.required ? s : s.optional()];
})));
const Section = z.discriminatedUnion('type', Object.entries(SECTION_TYPES).map(([type, t]) => z.object({ id: z.string().regex(/^[a-z][\w-]{0,30}$/), type: z.literal(type), is_hidden: z.boolean(), props: shape(t.fields) })));
export const Sections = z.array(Section).max(40);
/** A new section with empty values its template can already draw. */
const blank = { text: '', area: '', rich: '<p></p>', number: 4, books: [], reviews: [], collections: [], book: null, author: null, image: '', file: '', url: '/shop', list: [], link: null };
export const blankProps = (type) => Object.fromEntries(SECTION_TYPES[type].fields.map((x) => [x.name, x.kind === 'choice' ? Object.keys(x.choices)[0] : x.required && ['text', 'area'].includes(x.kind) ? x.label : structuredClone(blank[x.kind])]));
