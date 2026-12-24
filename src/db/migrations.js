// Each step runs once, in order. MySQL cannot roll back a half-made table, so
// every step must be safe to run again: create only what is missing.
const make = async (db, name, build) => { if (!(await db.schema.hasTable(name))) await db.schema.createTable(name, (t) => { t.engine('InnoDB'); t.charset('utf8mb4'); t.collate('utf8mb4_unicode_ci'); build(t); }); };
const id = (t) => t.increments('id');
const ref = (t, column, table, onDelete = 'RESTRICT') => t.integer(column).unsigned().references('id').inTable(table).onDelete(onDelete);
const times = (t, db) => { t.dateTime('created_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP')); t.dateTime('updated_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')); };

export const migrations = [
  ['001_accounts', async (db) => {
    await make(db, 'users', (t) => { id(t); t.string('email', 254).notNullable().unique(); t.string('name', 120).notNullable(); t.string('role', 20).notNullable().defaultTo('customer').index(); t.string('status', 12).notNullable().defaultTo('active'); t.string('password_hash', 200); t.dateTime('verified_at'); t.string('totp_secret', 300); t.bigInteger('totp_last_step'); t.json('recovery_codes'); t.dateTime('last_seen_at'); times(t, db); });
    await make(db, 'sessions', (t) => { t.specificType('id', 'char(64)').primary(); ref(t, 'user_id', 'users', 'CASCADE').notNullable(); t.string('ip', 45); t.string('device', 120); t.dateTime('created_at').notNullable(); t.dateTime('last_seen_at').notNullable(); t.dateTime('expires_at').notNullable().index(); });
    await make(db, 'auth_tokens', (t) => { t.specificType('id', 'char(64)').primary(); ref(t, 'user_id', 'users', 'CASCADE').notNullable(); t.string('purpose', 20).notNullable(); t.dateTime('expires_at').notNullable().index(); t.dateTime('used_at'); t.dateTime('created_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP')); });
    await make(db, 'rate_limits', (t) => { t.specificType('bucket', 'char(64)').primary(); t.integer('hits').unsigned().notNullable(); t.dateTime('resets_at').notNullable().index(); });
    await make(db, 'addresses', (t) => { id(t); ref(t, 'user_id', 'users', 'CASCADE').notNullable(); for (const [c, n] of [['label', 60], ['recipient', 120], ['phone', 40], ['address', 300], ['landmark', 200], ['city', 100], ['lga', 100], ['state', 100]]) t.string(c, n).notNullable().defaultTo(''); t.specificType('country', 'char(2)').notNullable().defaultTo('NG'); t.boolean('is_default').notNullable().defaultTo(false); times(t, db); });
    // A record of every yes and no, never overwritten: the latest row counts.
    await make(db, 'consents', (t) => { id(t); ref(t, 'user_id', 'users', 'SET NULL'); t.string('email', 254).notNullable(); t.string('topic', 40).notNullable(); t.boolean('is_granted').notNullable(); t.string('source', 60).notNullable(); t.string('ip', 45); t.dateTime('created_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP')); t.index(['email', 'topic', 'id']); });
    // No foreign key: a record must outlive the account it describes.
    await make(db, 'audit_logs', (t) => { t.bigIncrements('id'); t.integer('user_id').unsigned().index(); t.string('actor', 254).notNullable().defaultTo(''); t.string('role', 20).notNullable().defaultTo(''); t.string('action', 80).notNullable().index(); t.string('item', 255).notNullable().defaultTo(''); t.json('before_values'); t.json('after_values'); t.string('ip', 45); t.string('device', 120); t.dateTime('created_at').notNullable().index(); t.index(['actor', 'id']); });
  }],
  ['002_catalogue', async (db) => {
    const word = (t) => { t.string('slug', 160).notNullable().unique(); t.boolean('is_demo').notNullable().defaultTo(false); t.json('details'); times(t, db); };
    await make(db, 'authors', (t) => { id(t); t.string('name', 160).notNullable(); word(t); });
    await make(db, 'categories', (t) => { id(t); t.string('name', 120).notNullable(); t.text('description'); word(t); });
    await make(db, 'series', (t) => { id(t); t.string('name', 160).notNullable(); word(t); });
    await make(db, 'collections', (t) => { id(t); t.string('name', 160).notNullable(); t.text('description'); word(t); });
    await make(db, 'books', (t) => { id(t); t.string('title', 220).notNullable(); t.string('subtitle', 300); t.string('hook', 300); t.specificType('description', 'mediumtext'); t.string('status', 12).notNullable().defaultTo('draft').index(); t.string('language', 60).notNullable().defaultTo('English'); t.string('cover_color', 7); t.dateTime('published_at').index(); t.boolean('is_featured').notNullable().defaultTo(false); t.integer('sales_rank').unsigned(); ref(t, 'category_id', 'categories'); ref(t, 'series_id', 'series', 'SET NULL'); word(t); });
    await make(db, 'book_authors', (t) => { ref(t, 'book_id', 'books', 'CASCADE').notNullable(); ref(t, 'author_id', 'authors').notNullable(); t.integer('position').notNullable().defaultTo(0); t.primary(['book_id', 'author_id']); });
    await make(db, 'related_books', (t) => { ref(t, 'book_id', 'books', 'CASCADE').notNullable(); ref(t, 'related_id', 'books', 'CASCADE').notNullable(); t.integer('position').notNullable().defaultTo(0); t.primary(['book_id', 'related_id']); });
    await make(db, 'collection_books', (t) => { ref(t, 'collection_id', 'collections', 'CASCADE').notNullable(); ref(t, 'book_id', 'books', 'CASCADE').notNullable(); t.integer('position').notNullable().defaultTo(0); t.string('note', 400); t.primary(['collection_id', 'book_id']); });
    // Unsigned stock: the database itself refuses to go below nothing.
    await make(db, 'book_formats', (t) => { id(t); ref(t, 'book_id', 'books', 'CASCADE').notNullable(); t.string('type', 12).notNullable(); t.integer('price_kobo').unsigned().notNullable(); t.integer('sale_price_kobo').unsigned(); t.boolean('is_active').notNullable().defaultTo(true); t.string('sku', 40).unique(); t.integer('stock').unsigned(); t.integer('weight_g').unsigned(); t.string('isbn', 20); t.json('details'); times(t, db); t.unique(['book_id', 'type']); });
    await make(db, 'reviews', (t) => { id(t); ref(t, 'book_id', 'books', 'CASCADE').notNullable(); ref(t, 'user_id', 'users', 'SET NULL'); t.string('reviewer', 120).notNullable(); t.specificType('rating', 'tinyint unsigned').notNullable(); t.text('body').notNullable(); t.text('reply'); t.boolean('is_verified').notNullable().defaultTo(false); t.string('status', 12).notNullable().defaultTo('pending'); t.boolean('is_demo').notNullable().defaultTo(false); times(t, db); t.unique(['user_id', 'book_id']); t.index(['book_id', 'status']); });
    await make(db, 'wishlists', (t) => { ref(t, 'user_id', 'users', 'CASCADE').notNullable(); ref(t, 'book_id', 'books', 'CASCADE').notNullable(); t.string('format', 12).notNullable(); t.dateTime('created_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP')); t.primary(['user_id', 'book_id']); });
    await make(db, 'reading_progress', (t) => { ref(t, 'user_id', 'users', 'CASCADE').notNullable(); ref(t, 'book_id', 'books', 'CASCADE').notNullable(); t.string('type', 12).notNullable(); t.decimal('percent', 5, 2).notNullable().defaultTo(0); t.string('position', 300); t.string('label', 160); t.dateTime('updated_at').notNullable(); t.primary(['user_id', 'book_id', 'type']); });
    await make(db, 'reader_notes', (t) => { id(t); ref(t, 'user_id', 'users', 'CASCADE').notNullable(); ref(t, 'book_id', 'books', 'CASCADE').notNullable(); t.string('kind', 12).notNullable(); t.text('body').notNullable(); times(t, db); t.index(['user_id', 'id']); });
  }],
  ['003_content', async (db) => {
    await make(db, 'journal_entries', (t) => { id(t); t.string('slug', 160).notNullable().unique(); t.string('title', 220).notNullable(); t.string('kind', 60); t.string('excerpt', 500); t.specificType('body', 'mediumtext'); t.string('access', 12).notNullable().defaultTo('public'); t.string('status', 12).notNullable().defaultTo('draft'); t.dateTime('published_at').index(); ref(t, 'author_id', 'authors'); ref(t, 'book_id', 'books'); t.boolean('is_demo').notNullable().defaultTo(false); t.json('details'); times(t, db); });
    await make(db, 'pages', (t) => { id(t); t.string('slug', 160).notNullable().unique(); t.string('title', 220).notNullable(); t.string('status', 12).notNullable().defaultTo('draft'); t.dateTime('published_at'); t.json('seo'); t.json('sections'); t.json('details'); times(t, db); });
    await make(db, 'page_versions', (t) => { id(t); ref(t, 'page_id', 'pages', 'CASCADE').notNullable(); ref(t, 'user_id', 'users', 'SET NULL'); t.string('kind', 12).notNullable(); t.json('content').notNullable(); t.dateTime('created_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP')); t.index(['page_id', 'id']); });
    await make(db, 'delivery_zones', (t) => { id(t); t.string('name', 120).notNullable(); t.string('country', 2).notNullable(); t.json('states'); });
    await make(db, 'delivery_rates', (t) => { t.string('id', 60).primary(); ref(t, 'zone_id', 'delivery_zones', 'CASCADE').notNullable(); t.string('name', 120).notNullable(); t.integer('base_kobo').unsigned().notNullable(); t.integer('per_kg_kobo').unsigned().notNullable(); t.integer('min_days').unsigned().notNullable(); t.integer('max_days').unsigned().notNullable(); t.boolean('is_free_eligible').notNullable().defaultTo(false); t.boolean('is_pickup').notNullable().defaultTo(false); t.json('details'); });
    await make(db, 'coupons', (t) => { id(t); t.string('code', 30).notNullable().unique(); t.string('kind', 10).notNullable(); t.integer('value').unsigned().notNullable(); t.integer('min_kobo').unsigned().notNullable().defaultTo(0); t.date('ends_at'); t.boolean('is_active').notNullable().defaultTo(true); t.boolean('is_demo').notNullable().defaultTo(false); times(t, db); });
    await make(db, 'settings', (t) => { t.string('name', 60).primary(); t.json('value').notNullable(); times(t, db); });
  }],
  ['004_files', async (db) => {
    // `media_key` names the files on disk. It is random, so it gives nothing away.
    await make(db, 'media', (t) => { id(t); t.specificType('media_key', 'char(32)').notNullable().unique(); t.string('kind', 10).notNullable(); t.string('name', 200).notNullable(); t.string('ext', 5).notNullable(); t.string('mime', 60).notNullable(); t.bigInteger('size_bytes').unsigned().notNullable(); t.integer('width').unsigned(); t.integer('height').unsigned(); t.string('alt', 300).notNullable().defaultTo(''); t.string('focus', 10).notNullable().defaultTo('center'); times(t, db); });
    await make(db, 'uploads', (t) => { t.specificType('id', 'char(32)').primary(); ref(t, 'user_id', 'users', 'CASCADE').notNullable(); ref(t, 'book_id', 'books', 'CASCADE'); t.string('name', 200).notNullable(); t.string('purpose', 12).notNullable(); t.bigInteger('size_bytes').unsigned().notNullable(); t.dateTime('created_at').notNullable().index(); });
    await make(db, 'book_files', (t) => { id(t); ref(t, 'book_id', 'books').notNullable(); t.string('kind', 6).notNullable(); t.string('title', 200).notNullable(); t.integer('position').notNullable().defaultTo(0); t.string('file_key', 80).notNullable().unique(); t.string('mime', 60).notNullable(); t.bigInteger('size_bytes').unsigned().notNullable(); t.integer('seconds').unsigned(); times(t, db); t.index(['book_id', 'kind', 'position']); });
    await make(db, 'stock_movements', (t) => { id(t); ref(t, 'format_id', 'book_formats', 'CASCADE').notNullable(); ref(t, 'user_id', 'users', 'SET NULL'); t.integer('change_by').notNullable(); t.integer('stock_after').unsigned().notNullable(); t.string('reason', 40).notNullable(); t.string('reference', 60); t.dateTime('created_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP')); t.index(['format_id', 'id']); });
    await make(db, 'redirects', (t) => { t.string('from_path', 200).primary(); t.string('to_path', 200).notNullable(); t.dateTime('created_at').notNullable().defaultTo(db.raw('CURRENT_TIMESTAMP')); });
  }],
];

/** Runs what is missing. A database lock keeps two starting copies apart, and
 *  is released by itself if the process is killed. */
export async function migrate(db) {
  const conn = await db.client.acquireConnection(), on = (sql) => db.raw(sql).connection(conn), done = [];
  try {
    const [[{ got }]] = await on("SELECT GET_LOCK('altitude_migrate', 60) AS got");
    if (!got) throw new Error('Another copy is still updating the database.');
    await make(db, 'migrations', (t) => { t.string('name', 80).primary(); t.dateTime('run_at').notNullable(); });
    const ran = new Set(await db('migrations').pluck('name'));
    for (const [name, up] of migrations) if (!ran.has(name)) { await up(db); await db('migrations').insert({ name, run_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }); done.push(name); }
    return done;
  } finally { await on("SELECT RELEASE_LOCK('altitude_migrate')").catch(() => {}); db.client.releaseConnection(conn); }
}
