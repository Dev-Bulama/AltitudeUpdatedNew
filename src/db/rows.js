// Between the plain objects the site uses and the tables behind them. Fields
// without a column of their own travel in `details`.
import { iso, json, sqlDate } from './connection.js';

const COLUMNS = {
  authors: ['id', 'slug', 'name', 'is_demo'],
  categories: ['id', 'slug', 'name', 'description', 'is_demo'], series: ['id', 'slug', 'name', 'is_demo'], collections: ['id', 'slug', 'name', 'description', 'is_demo'],
  books: ['id', 'slug', 'title', 'subtitle', 'hook', 'description', 'status', 'language', 'cover_color', 'published_at', 'is_featured', 'sales_rank', 'category_id', 'series_id', 'is_demo'],
  book_formats: ['id', 'book_id', 'type', 'price_kobo', 'sale_price_kobo', 'is_active', 'sku', 'stock', 'weight_g', 'isbn'],
  reviews: ['id', 'book_id', 'user_id', 'reviewer', 'rating', 'body', 'reply', 'is_verified', 'status', 'is_demo'],
  journal_entries: ['id', 'slug', 'title', 'kind', 'excerpt', 'body', 'access', 'status', 'published_at', 'author_id', 'book_id', 'is_demo'],
  pages: ['id', 'slug', 'title', 'status', 'published_at', 'seo', 'sections'],
  delivery_zones: ['id', 'name', 'country', 'states'], delivery_rates: ['id', 'zone_id', 'name', 'base_kobo', 'per_kg_kobo', 'min_days', 'max_days', 'is_free_eligible', 'is_pickup'],
  resources: ['id', 'slug', 'title', 'body', 'image', 'file_key', 'size_bytes', 'position', 'is_active', 'downloads'],
  coupons: ['id', 'code', 'kind', 'value', 'min_kobo', 'ends_at', 'is_active', 'is_demo'],
};
const JSONS = ['seo', 'sections', 'states'], PLAIN = ['reviews', 'delivery_zones', 'coupons', 'resources'];

/** An object as a row for `table`. `skip` names fields kept in other tables. */
export function toRow(table, object, skip = []) {
  const row = {}, details = {};
  for (const [k, v] of Object.entries(object)) {
    if (skip.includes(k) || v === undefined) continue;
    if (!COLUMNS[table].includes(k)) details[k] = v;
    else row[k] = JSONS.includes(k) ? JSON.stringify(v) : k === 'published_at' && v ? sqlDate(v) : v;
  }
  if (!PLAIN.includes(table)) row.details = JSON.stringify(details);
  return row;
}
export function fromRow(table, { details, created_at, updated_at, ...row }) {
  for (const k of JSONS) if (k in row) row[k] = json(row[k]);
  if ('published_at' in row) row.published_at = iso(row.published_at);
  return { ...row, ...json(details, {}), updated_at: iso(updated_at) };
}
