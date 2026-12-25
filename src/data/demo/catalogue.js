// DEMO DATA, apart from the real titles from ../no-excuses.js and
// ../site-content.js. Every other author, book, price and review below is invented.
// Arrays mirror the final MySQL tables (section 13 of the brief): snake_case
// columns, integer ids, money as integer kobo. Phase 2 swaps these arrays for
// Knex queries inside src/services; templates do not change.

import { dukeOfotare, noExcuses, noExcusesFormats } from '../no-excuses.js';
import * as site from '../site-content.js';
import { bookDetails, physicalSpecs } from './book-details.js';

export { series } from './book-details.js';

export const authors = [
  {
    id: 1, slug: 'ireoluwa-fashgrey', name: 'Ireoluwa Fashgrey', is_demo: true,
    role: 'Essayist and retreat leader', portrait: 'ireoluwa-fashgrey',
    short_bio: 'Ireoluwa spent eleven years as a rural clinic administrator before writing a word for publication. Their books are about the small, repeatable choices that hold a life steady.',
    quote: 'I write the way I climb. Slowly, looking down often, and grateful for every flat stone.',
  },
  {
    id: 2, slug: 'halima-sadaukwen', name: 'Halima Sadaukwen', is_demo: true,
    role: 'Novelist', portrait: 'halima-sadaukwen',
    short_bio: 'Halima writes long, patient novels about families, trade routes and the things people leave out of their letters.',
    quote: 'Every family has a room nobody mentions. I start there.',
  },
  {
    id: 3, slug: 'tamuno-ekwerigha', name: 'Tamuno Ekwerigha', is_demo: true,
    role: 'Workplace writer', portrait: 'tamuno-ekwerigha',
    short_bio: 'Tamuno has run a shipyard canteen, a printing firm and a school board, and writes about what each one taught them about leading people.',
    quote: 'Nobody ever did better work because the meeting was longer.',
  },
  {
    id: 4, slug: 'obiora-nwakandu', name: 'Obiora Nwakandu', is_demo: true,
    role: 'Nature and travel writer', portrait: 'obiora-nwakandu',
    short_bio: 'Obiora walks for a living, more or less, and writes about weather, maps and the patience of rivers.',
    quote: 'A map is only somebody else’s memory, folded.',
  },
  dukeOfotare,
];

export const categories = [
  { id: 1, slug: 'inner-life', name: 'Inner life', description: 'Practices, meditations and honest accounts of getting steadier.' },
  { id: 2, slug: 'fiction', name: 'Fiction', description: 'Long novels, locked carriages and families who are not saying something.' },
  { id: 3, slug: 'work-and-leadership', name: 'Work and leadership', description: 'Short, useful books for people who look after other people’s working days.' },
  { id: 4, slug: 'nature-and-travel', name: 'Nature and travel', description: 'Weather, rivers, roads and what happens when you go and look.' },
  { id: 5, slug: 'mind-and-society', name: 'Mind and society', description: 'Arguments about belief, responsibility and the standards people live by.' },
  { id: 6, slug: 'guides-and-journals', name: 'Guides and journals', description: 'Journals, playbooks and workbooks that turn the reading into daily proof.' },
];

const MOODS_OF = { 1: ['calm', 'comforted', 'hopeful'], 2: ['moved', 'curious'], 3: ['moved'], 4: ['calm'], 5: ['braver', 'curious'], 6: ['calm', 'comforted'], 7: ['moved', 'calm'], 8: ['hopeful', 'braver'], 9: ['moved', 'comforted'], 10: ['hopeful', 'braver'], 11: ['curious'], 12: ['curious', 'moved'] };
const b = (id, slug, title, author_id, category_id, cover_color, published_at, hook, extra = {}) => ({
  id, slug, title, category_id, cover_color, published_at, hook, status: 'published', language: 'English',
  subtitle: null, series_id: null, is_demo: true, authors: [author_id], sample: null, tags: [], moods: MOODS_OF[id] || [], ...bookDetails[id], ...extra,
});

export const books = [
  b(1, 'the-quiet-ascent', 'The Quiet Ascent', 1, 1, '#6b430c', '2026-10-06',
    'Twelve unhurried practices for climbing out of a hard year.', {
      subtitle: 'On rising without noise',
      sample: { heading: 'One: Base camp', paragraphs: [
        'The year my mother stopped recognising the house, I learned to make tea in the dark. Not from sadness. The kettle was by the window, the window faced east, and I had found that if I left the light off I could watch the hill arrive.',
        'It never appeared all at once. First there was a darker dark. Then an edge. Then, on good mornings, one gold line along the top, as if someone had run a thumb round the rim of the world.',
        'I had been told that recovery was a summit. You would know it by the view. But standing there with the cup going cold in my hands, I began to suspect that the climb was made almost entirely of mornings like this one, and that nobody was going to clap.',
      ] } }),
  b(2, 'salt-roads-north', 'Salt Roads North', 2, 2, '#a4431f', '2026-11-17',
    'Three sisters, one caravan ledger, and a debt that outlived everyone who signed it.', {
      sample: { heading: 'The ledger', paragraphs: [
        'There were forty-one camels in the ledger and forty in the yard, and it was my sister Zainab, who was nine and could not be made to whisper, who said so.',
        'My uncle closed the book. He did it gently, with two fingers, the way you close the eyes of the dead. “Count again,” he said, and because he was smiling we understood that we were not to count again.',
        'That night the wind came from the north with salt in it. I lay between my sisters and did the sum on my fingers until I ran out of fingers.',
      ] } }),
  b(3, 'a-house-with-nine-lamps', 'A House with Nine Lamps', 2, 2, '#12343b', '2026-12-01',
    'Each night one lamp goes unlit, and nobody in the family will say why.', {
      sample: { heading: 'The first lamp', paragraphs: [
        'Grandmother lit them in the same order every evening: stairs, kitchen, the long hall, and so on round the house until the ninth, which stood in the window of the room we did not use.',
        'On the Tuesday I am telling you about, she lit eight. Then she put the matches in her apron pocket and asked who wanted yam.',
        'We all looked at the window. It is surprising how much light one lamp was making, once it is not.',
      ] } }),
  b(4, 'weather-for-beginners', 'Weather for Beginners', 4, 4, '#2f6f78', '2026-08-20',
    'A year of looking up, from the first harmattan haze to the last July storm.'),
  b(5, 'the-unhurried-manager', 'The Unhurried Manager', 3, 3, '#d9a520', '2026-05-12',
    'How calm teams finish first, with fewer meetings and better questions.'),
  b(6, 'small-fires-kept', 'Small Fires, Kept', 1, 1, '#7c1f1a', '2026-02-03',
    'Fifty-two short readings for the end of the day.'),
  b(7, 'what-the-river-lent-us', 'What the River Lent Us', 2, 2, '#1f4d3a', '2026-09-08',
    'A drowned village returns for one dry season, and so do its people.', {
      sample: { heading: 'Low water', paragraphs: [
        'The church came up first. The cross, then the shoulders of the roof, and by the second week of the dry season you could have rowed in through the west window and sat down in a pew.',
        'People drove from the city to photograph it. My father did not. He stood on the new road with his hands behind him and looked a little to the left, where there was still only water.',
        '“Wait,” he said, when I asked. “Ours was always the last house to do anything.”',
      ] } }),
  b(8, 'ledger-of-ordinary-days', 'Ledger of Ordinary Days', 3, 1, '#d8cdb4', '2025-11-11',
    'An accountant tries to work out what a good life costs, and shows the workings.'),
  b(9, 'maps-my-mother-folded', 'Maps My Mother Folded', 4, 4, '#c9793a', '2026-03-24',
    'Nine journeys, retraced from the creases in a box of old road maps.'),
  b(10, 'first-light-second-wind', 'First Light, Second Wind', 1, 1, '#b9562a', '2026-11-30',
    'Beginning again after forty, fifty, or last Thursday.'),
  b(11, 'twelve-chairs-and-a-kettle', 'Twelve Chairs and a Kettle', 3, 3, '#3b2c4f', '2026-06-30',
    'The case for smaller rooms, longer lunches and leaders who wash up.'),
  b(12, 'night-train-to-zungeru', 'Night Train to Zungeru', 2, 2, '#14182b', '2026-07-14',
    'Eleven passengers board. The conductor has twelve tickets.'),
  noExcuses, ...site.books,
];

const naira = (n) => n * 100;
let fid = 0;
const formats = (book_id, { pages, print, sale, stock, binding = 'Paperback', ebook, audio, minutes, narrator, bundle }) => {
  const row = (type, price, more) => ({
    id: ++fid, book_id, type, price_kobo: naira(price), sale_price_kobo: null, is_active: true,
    sku: `AW-${String(book_id).padStart(3, '0')}-${type.slice(0, 2).toUpperCase()}`, ...more,
  });
  const rows = [row('physical', print, { binding, stock, pages, weight_g: physicalSpecs[book_id][0], dimensions: physicalSpecs[book_id][1], isbn: null, sale_price_kobo: sale ? naira(sale) : null })];
  if (ebook) rows.push(row('ebook', ebook, { pages, files: ['PDF', 'EPUB'], file_size_kb: 1400 + pages * 9 }));
  if (audio) rows.push(row('audiobook', audio, { duration_minutes: minutes, narrator, chapter_count: bookDetails[book_id].toc.length, sample_url: '/audio/demo-sample.mp3' }));
  if (bundle) rows.push(row('complete', bundle, {}));
  return rows;
};

export const bookFormats = [
  ...formats(1, { pages: 248, print: 12500, stock: 64, binding: 'Hardcover', ebook: 5500, audio: 8000, minutes: 402, narrator: 'Demo narrator', bundle: 20500 }),
  ...formats(2, { pages: 416, print: 14000, stock: 38, binding: 'Hardcover', ebook: 6000, audio: 9500, minutes: 781, narrator: 'Demo narrator', bundle: 23500 }),
  ...formats(3, { pages: 352, print: 13500, stock: 41, binding: 'Hardcover', ebook: 6000, audio: 9000, minutes: 655, narrator: 'Demo narrator', bundle: 22500 }),
  ...formats(4, { pages: 224, print: 9500, stock: 22, ebook: 4500, audio: 6500, minutes: 348, narrator: 'Demo narrator', bundle: 16500 }),
  ...formats(5, { pages: 192, print: 9000, sale: 7500, stock: 120, ebook: 4500, audio: 6000, minutes: 295, narrator: 'Demo narrator', bundle: 14500 }),
  ...formats(6, { pages: 144, print: 7500, stock: 57, ebook: 3500 }),
  ...formats(7, { pages: 384, print: 13000, stock: 4, binding: 'Hardcover', ebook: 5500, audio: 9000, minutes: 712, narrator: 'Demo narrator', bundle: 22000 }),
  ...formats(8, { pages: 208, print: 8500, stock: 33, ebook: 4000 }),
  ...formats(9, { pages: 264, print: 10500, stock: 0, ebook: 5000, audio: 7000, minutes: 431, narrator: 'Demo narrator' }),
  ...formats(10, { pages: 216, print: 9800, stock: 75, ebook: 4800, audio: 7000, minutes: 366, narrator: 'Demo narrator', bundle: 17500 }),
  ...formats(11, { pages: 176, print: 8800, stock: 49, ebook: 4200, audio: 5800, minutes: 270, narrator: 'Demo narrator', bundle: 15000 }),
  ...formats(12, { pages: 304, print: 11000, stock: 88, ebook: 5000, audio: 8500, minutes: 590, narrator: 'Demo narrator', bundle: 19500 }),
  ...noExcusesFormats, ...site.bookFormats,
];

// Phase 2 derives this from order_items. Fixed here so the list is stable.
export const salesRank = [12, 1, 7, 5, 3, 2, 10, 6, 11, 4, 9, 8, 13, 101, 102, 103, 104, 105, 106];

export const collections = [
  { id: 1, slug: 'for-the-long-evening', name: 'For the long evening', description: 'Novels that ask for a lamp, a chair and nowhere to be.', book_ids: [3, 12, 7], notes: { 3: 'Read one part a night and put a lamp out each time. You will regret it by the sixth.', 12: 'One carriage, one question, one sitting. Start after dinner.', 7: 'The slow one. Leave it by the chair and let it take a month.' } },
  { id: 2, slug: 'begin-again', name: 'Begin again', description: 'Steady company for a fresh start, or a second one.', book_ids: [10, 1, 6], notes: { 10: 'For the second day, when the first brave morning has worn off.', 1: 'Twelve practices, each small enough for a bad Tuesday.', 6: 'One page before sleep. Nothing to finish, nothing to catch up on.' } },
  { id: 3, slug: 'out-of-doors', name: 'Out of doors', description: 'Weather, maps, rivers and very good boots.', book_ids: [4, 9, 2], notes: { 4: 'Take it outside. It is a better book with the sky above it.', 9: 'Nine places you have not heard of, in the order his mother left them.', 2: 'Fiction, but you will want a map and a long drink of water.' } },
];

const r = (id, book_id, reviewer, rating, body) => ({ id, book_id, reviewer, rating, body, is_demo: true, is_verified: true, status: 'approved' });
export const reviews = [
  r(1, 1, 'Sample reader, Jos', 5, 'I read one practice a week and left the book on the kitchen table. By March my whole house was reading it, including the person who says they do not read.'),
  r(2, 12, 'Sample reader, Kaduna', 5, 'Started it on a bus, missed my stop, did not mind. The audiobook conductor voice is still in my head.'),
  r(3, 5, 'Sample reader, Port Harcourt', 4, 'We cancelled two standing meetings after chapter three. Nobody has asked for them back.'),
  r(4, 7, 'Sample reader, Lokoja', 5, 'My grandmother’s village is under a dam. I did not expect a novel to know what that is like.'),
  r(5, 3, 'Sample reader, Enugu', 4, 'Quiet, then suddenly not quiet at all.'),
  r(6, 2, 'Sample reader, Sokoto', 5, 'The sisters argue exactly like mine.'),
  r(7, 2, 'Sample reader, Abuja', 4, 'Long, and I wanted it longer. The middle slows down at the well, but by then I did not mind waiting.'),
  r(8, 2, 'Sample reader, Kano', 5, 'Bought the Complete Edition. Listened in traffic, read at night, and never lost my place in the story.'),
  r(9, 2, 'Sample reader, Ibadan', 3, 'Beautiful, but keep a list of the uncles.'),
  r(10, 12, 'Sample reader, Minna', 4, 'I guessed one passenger correctly and was very pleased with myself until the last page.'),
  r(11, 1, 'Sample reader, Calabar', 4, 'Kind without being soft. I still have not reached the top of anything.'),
  r(12, 4, 'Sample reader, Badagry', 5, 'My father fishes and has corrected two pages. He has also not given it back.'),
  r(13, 10, 'Sample reader, Owerri', 4, 'The baker’s chapter alone is worth it.'),
  r(14, 9, 'Sample reader, Warri', 5, 'I went home and asked my mother about her maps. She has some.'),
  r(15, 11, 'Sample reader, Uyo', 3, 'Short and funny. I would have liked more on what to do when the room will not stay small.'),
];
