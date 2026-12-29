# Altitude Within

Online bookstore selling each title in print, ebook, audiobook, or as a Complete Edition.
Work goes phase by phase; **the owner has approved continuing from batch to batch without stopping**. Phases 1 (frontend), 2 (database, accounts, roles, audit), 3 (admin saves content, files, settings), 4 (commerce), 5 (email), 6 (reader, player, extras, scripts) and 7 (hardening, guides) are built.
What is left needs the owner: hosting, keys, real content. `DEPLOYMENT.md` and `ADMIN_GUIDE.md` are written for them; keep button names there in step with the screens.
The full brief is `docs/BRIEF.md`.

## Stack
Node 22, ES modules, Express 5, EJS, Tailwind 4 (compiled), esbuild, Three.js, Zod, MySQL/MariaDB through `mysql2` and Knex.
No React, Redis, Docker, WebSockets, second service or CDN assets.

## Commands
- `npm run dev` start with reload; run `npm run build` after changing CSS or browser JS
- `npm run build` compile to `public/build` (**committed**; skips when sources are unchanged)
- `npm test` unit, route and contrast tests
- `npm run db -- migrate|demo|remove-demo|super-admin <email> "Name"` database jobs
- `tests/live.test.js` needs `TEST_DB_*` (it empties that database); skipped without
- `npm run check:deploy` rehearse a host deploy in a clean folder. Run before every push
- `npm run screenshots -- 1C [page]` captures and layout checks into `screenshots/` (not committed)
- `scripts/cpanel-cron.sh` runs every five minutes on the owner's cPanel: `/cron/run`, then `cpanel-update.sh`. Every push goes live there within minutes
- `npm run art` redraw demo covers, scenes and brand images

## Structure
- `server.js` entry. `src/app.js` the app. `src/routes` thin routes. `src/lib` config, rendering, formatting
- `src/services` **all data access**, async, shaped like the final tables. Templates never import data
- Two modes: `db` is null without `DB_*` (preview on demo data, templates see `live` false); with it, tables migrate themselves in `ready()`. Never show example people or sales when `live`
- `src/db/migrations.js` append only, never edit a shipped step. `src/lib/store.js` holds content in memory: call `refresh()` after changing it
- `services/auth.js` sessions, tokens, roles (`refuseChange` before touching staff); `services/audit.js` `audit(req, action, item, {before, after})` on every staff change. Posts: `form` or admin `change` middleware checks origin and token; the renderer adds `_csrf` to every form
- `services/editor.js` every content change: Zod, one transaction, audit, `refresh()`; returns `{ errors }` to redraw the form. `changeStock` is the only way stock moves. `lib/fields.js` parses naira, dates (Lagos) and slugs. Routes in `routes/admin-content.js`
- Files: `services/storage.js` (public, private, parts under `STORAGE_PATH`, or the first two in a bucket through `lib/s3.js`; use `save`, `readAll`, `readPart`, `send`, never a path), `services/media.js`. A picture is stored as a base address; templates add `-400.webp` and so on (widths in `IMAGE_WIDTHS`). Use `pic()`, `face()`, `crop()`
- `services/payments.js` `paymentKeys()` is for server calls only; screens use `keyStatus()`. Templates call `foreignPrice(kobo)` for the PayPal amount
- `src/data/demo` demo rows, every one `is_demo: true`. The owner's real content is `src/data/no-excuses.js` and `src/data/site-content.js` (books, pages, audit, downloads from altitudewithin.com): never invent facts, reviews or sales for it. `src/db/site-import.js` adds it once to a database; after that staff own it
- `views/layouts|pages|sections|partials`. `views/sections/<type>.ejs` = one page-builder section type
- Money: `services/cart.js` prices everything on the server; `services/payments.js` lists Paystack and PayPal. PayPal charges a foreign currency at an admin-set rate
- Orders: `services/commerce.js` writes (create, `settle`, refund, delivery, codes, quotes), `services/orders.js` reads (`present()` gives every screen one shape), `services/providers.js` talks to Paystack and PayPal (tests replace `net.fetch`), `services/outbox.js` queues and sends every email, `services/sequences.js` holds sequences, letters, consent and reports, `services/reminders.js` sends one email about an unpaid order, `services/cron.js` is the five-minute job at `/cron/run`. Default words in `src/data/emails.js`. Only `settle()` marks an order paid, after asking the company. `routes/files.js` checks rights on every download
- Cart lives in an httpOnly cookie (`src/lib/cookies.js`). The `order` cookie holds a private link to the last order. Without a database, `/checkout/pay` stands in for the payment company. `/admin/settings/payments` stores keys only with a database, encrypted, after the password
- Reader: `/read/:id`, `client/reader.js` unpacks EPUBs in the browser; places go to `/progress/:id` (`services/progress.js`). `services/copies.js` makes PDFs with the buyer's name (`lib/pdf-mark.js`; never use `@pdf-lib/fontkit`, it crashes the process)
- Outside scripts: `lib/embeds.js` decides where they run and widens the CSP for that page only; `services/scripts.js` saves them; `client/embeds.js` loads them
- `priceCart(cart, { owned })` gives reader prices (`printOwner`); a line's price is `unit_kobo`, which includes a signature
- `lib/isbn.js` checks ISBNs (`isbnField` in forms) and draws barcodes; `client/barcode.js` is the pop-up, `/admin/books/:id/barcode` the page behind it
- Forms with buttons named `action`: read the URL with `getAttribute('action')`
- `/admin/checks` (`services/checks.js`) tests the live setup. `client/can-3d.js` keeps the 3D book off devices without a graphics chip
- Altitude Audit, free downloads and sign-ups: `services/growth.js`, `routes/growth.js`, `client/audit.js`, `client/free.js` (pop-up; the same address answers `X-Fragment`). Consent words are the `consent_text` setting, drawn by `partials/consent`. Free PDFs ship in `assets/free`; paid files are uploaded in admin and never committed. Old WordPress addresses: `lib/old-links.js`
- The blog is at `/blog` (`routes/journal.js`, table `journal_entries`, admin `/admin/journal`); `/journal` redirects. The customer's private reading journal is `/account/journal`. `linked()` turns `[words](/address)` into a link in a hero's text
- `/link-in-bio` is one `bio_page` section drawn without the shop's header and footer (`bare`), in the owner's old look: midnight blue scoped to `.bio`
- `/sitemap.xml` and `/robots.txt` are in `routes/sitemap.js`, built from what is published. A new kind of public page goes in `listAddresses()`
- Tests that need prices use `examplePrices()` from `tests/fixtures.js`, never the real ones
- Admin: `src/lib/permissions.js` guards every `/admin` route; `src/lib/sections.js` defines page-builder sections; `src/lib/email-template.js` renders emails; `views/pages/admin/*` with `partials/admin/{head,table}`. In the preview nothing saves; the catch-all POST says so
- `src/client` browser modules; `three/` is shared by the live hero and the poster renderer
- `src/styles/tokens.css` design tokens. `.tinted` with `--cover` is the only way to tint a page from a cover (contrast is tested)

## Design rules
- Gold sampled from the logo: `#fef79d #f2d74d #ddb332 #b9861c #7d5006`. Every UI colour derives from it. No other hues except book covers
- Use variables (`--bg --raised --sunken --ink --muted --border --control --accent-text --btn`), never raw hex. `.night` and `.goldfield` rescope them
- Gold is never body text on light surfaces; use `--accent-text`
- Newsreader for titles and quotes, Plus Jakarta Sans for everything else (it has ₦; many fonts do not)
- 16px body, 44px targets, visible focus, 4px corners, sentence case, no emoji icons, no lorem ipsum, no real authors except Duke Ofotare
- Use the real logo files. Never redraw the logo

## Hosting rules (hPanel)
- No top-level `await` in anything `server.js` imports: the host may `require()` it
- Production dependencies must be pure JavaScript. Compilers stay in devDependencies
- Missing configuration must never stop the process from booting
- One process that may stop when idle: no timers, cron libraries, in-memory queues or in-memory sessions. Scheduled work lives in MySQL, triggered by an hPanel cron job
- Requests end at 120 seconds: chunk uploads, support Range, stream files
- Listen on `process.env.PORT` unchanged. Database pool of 5. Uploads go to `STORAGE_PATH`, outside the app
- Money is integer kobo. Dates are UTC, shown in Africa/Lagos
