# Build prompt: multi-format online bookstore

You are the lead product designer and senior full-stack engineer on this project. Build a production-ready e-commerce bookstore that sells every book in up to three formats: **physical**, **soft copy (ebook)** and **audiobook**. Work in the phases in section 14. **Start with the frontend only, and show me screenshots of every page before you write any backend code.**

---

## 0. Before you write code

1. Look for the logo at `brand/logo.png` (or `.svg`, `.jpg`). If it is missing, stop and ask me for it. Do not invent a logo or guess the colours.
2. Open the logo, sample its real colours, and list the hex values you found.
3. Take the store name from the logo. If it is not readable, ask me.
4. Write `CLAUDE.md` with the stack, folder structure, commands, design tokens and hosting rules from this prompt, so later sessions stay consistent.
5. Reply with a short plan and the brand palette, then go straight into Phase 1.

**Defaults, unless I tell you otherwise.** All are changeable in Admin > Settings.

| Setting | Default |
|---|---|
| Currency | Nigerian Naira (₦), stored as integer kobo |
| Payments | Paystack, behind a provider interface so Flutterwave or Stripe can be added |
| Timezone | Store in UTC, display in Africa/Lagos |
| Delivery | Nigerian states and LGAs, plus an international zone |
| Email | SMTP through Nodemailer |
| Language | English |

Make sensible decisions on small details and record them in `DECISIONS.md`. Ask me only when a wrong guess would be expensive to undo.

---

## 1. Tech stack

- **Runtime:** Node.js 22 LTS, JavaScript with ES modules
- **Server:** Express.js 5
- **Views:** EJS layouts and partials, rendered on the server for speed and SEO
- **Styling:** Tailwind CSS compiled at build time, with design tokens as CSS variables. No CDN Tailwind.
- **Browser JavaScript:** small vanilla ES modules, bundled with esbuild. No React.
- **3D:** Three.js, loaded only on pages that use it
- **Database:** MySQL via `mysql2`, with Knex for queries, migrations and seeds
- **Validation:** Zod on every input
- **Hosting:** Hostinger hPanel (Node.js Web App)
- **Tests:** Vitest and Supertest for logic, Playwright for end-to-end flows and screenshots

Do not add Redis, Docker, Socket.IO, a second service, or a database other than MySQL.

### hPanel hosting rules (these shape the architecture)

- The app runs as **one Node process** and **stops when idle**, until the next request wakes it. Never rely on `setInterval`, `node-cron` or an in-memory queue. All scheduled work lives in MySQL and is triggered by an **hPanel cron job**.
- **Requests are cut off after 120 seconds.** Therefore:
  - Upload large files from admin in chunks (about 5 MB each) with resume.
  - Support HTTP Range requests on all downloads and audio, so an interrupted download can resume.
  - Store audiobooks as separate chapter files, not one huge file.
- **No inbound WebSockets.** Use normal requests, or light polling where needed.
- Memory and processes are shared across the hosting plan. Set the database pool to 5 connections, stream files instead of loading them into memory, and limit image processing to one job at a time.
- Listen on `process.env.PORT`. The entry file is `server.js` in the project root.
- Keep sessions in MySQL, not in memory.
- Save uploads to `STORAGE_PATH`, an absolute folder **outside the deployed app folder and outside any public folder**. Do not assume files inside the app folder survive a redeploy; test this and document the result.
- Put storage behind an interface with two drivers: `local`, and `s3` (any S3-compatible service, using short-lived signed URLs). I may switch to `s3` when audiobooks grow.
- hPanel may supply MariaDB in place of MySQL. Use SQL that works on both, and parse JSON columns safely.
- Avoid packages that need native compilation where a pure JavaScript option exists (for example, `bcryptjs`).

---

## 2. Design direction

The site should feel like walking into a beautiful, quiet bookshop in the evening: warm light, rich depth, generous space, and books treated as objects worth owning. Sleek, atmospheric and confident.

**Brand colour**
- Build the whole palette from the logo: primary, accent, dark surface, light surface, ink, muted, border, success, warning and danger.
- Derive tints and shades from the logo colours. Do not bring in unrelated hues.
- Text must meet WCAG AA contrast. If a logo colour fails as text, use it for surfaces or accents and create an accessible darker or lighter version.
- Provide light and dark themes with a toggle, and remember the choice.

**Typography**
- Pair one characterful serif for display with one clean sans-serif for interface text. Self-host the fonts.
- Body text at least 16px. Descriptions and journal entries keep a line length of 60 to 75 characters.

**Ambience**
- Soft directional light, realistic book shadows, subtle paper grain and slow, restrained motion.
- Each book page picks up a gentle tint from its own cover, blended with the brand palette.
- Motion must explain or reward something. Respect `prefers-reduced-motion`.

**Avoid**
- Generic purple gradients, glassmorphism everywhere, emoji used as icons, identical rounded cards in endless rows, oversized pill buttons, stock-photo heroes, and filler text such as "Unlock your potential".
- Lorem ipsum. Write realistic sample content. Mark every sample book, author and review as demo data, and do not use real authors or real cover art.

---

## 3. The 3D hero book

Build a real 3D book in Three.js, not a tilted image.

- **Geometry:** separate front cover, back cover, spine and page block, with correct thickness, slightly curved spine and visible page edges.
- **Materials:** the cover image as a texture, a subtle paper texture on the page edges, soft key light, rim light in the brand accent, and a soft contact shadow.
- **Movement:** slow idle float, gentle tilt that follows the pointer, drag to rotate, and a cover that opens slightly on scroll or tap to show a first page.
- **Content:** admin chooses the featured book or books in the CMS. The front, spine and back update from that book's images. If spine art is missing, generate it from the title, author and cover colour.
- **Multiple featured books:** let visitors move between up to five, with a smooth transition.
- **Beside the book:** title, author, one-line hook, format choices with prices, and two actions: "Get this book" and "Read a sample".
- **Performance:** show a static poster image first, load Three.js after the page is interactive, cap pixel ratio at 2, pause when off screen or when the tab is hidden, and keep the 3D bundle under 200 KB gzipped.
- **Fallback:** if WebGL is unavailable, reduced motion is on, or data saver is active, keep the high-quality poster.
- **On touch:** dragging the book must never block vertical page scrolling.

Reuse a lighter version as a "View in 3D" option on each book's page.

---

## 4. Public pages

Every page needs loading, empty, error and success states where they apply.

1. **Home:** 3D hero, new arrivals, bestsellers, browse by format, curated collections, Complete Edition promotion, featured author, latest journal entries, reviews, newsletter sign-up. Every section can be edited, reordered or hidden by admin.
2. **Shop:** search with suggestions, filters (format, category, price, author, language, rating, availability), sorting, grid and list views, pagination, and filter state kept in the URL.
3. **Category and collection pages**
4. **Single book page** (section 5)
5. **Book journal** (section 8), plus a main journal index
6. **About**
7. **About the Author:** an index and one page per author with photo, biography, books, journal entries and links
8. **Cart:** mixed formats, quantity, coupon, gift option, delivery estimate
9. **Checkout** (section 6)
10. **Order confirmation:** with downloads
11. **Order tracking:** by order number and email
12. **Bulk and institutional orders** (section 6)
13. **Contact and FAQ**
14. **Sign in, register, forgotten password, email verification**
15. **Customer account:** overview, My Library, orders, wishlist, addresses, reading journal, email preferences, security
16. **Gift redemption**
17. **Email preferences and unsubscribe**
18. **Policies:** privacy, terms, refund, delivery
19. **404, 500 and maintenance pages**

---

## 5. Books, formats and the single book page

Each book is one title with several **format variants**. Every variant has its own price, sale price, SKU and active status.

| Format | Specific fields | What the buyer gets |
|---|---|---|
| **Physical** | Hardcover or paperback, stock, weight, dimensions, pages, ISBN | Delivery to their address, with tracking |
| **Soft copy** | PDF and/or EPUB files, file size, pages | Instant download |
| **Audiobook** | Chapter files, narrator, total duration, sample clip | Stream in the browser, or download by chapter or as a ZIP |
| **Complete Edition** | Combines all active formats at a bundle price | Everything above in one purchase |

**Each book has its own page at `/books/:slug` with:**
- Cover gallery and "View in 3D"
- Title, subtitle, author, series, rating and short hook
- A format selector that updates price, availability, delivery information and button text without a page reload
- The Complete Edition option, with the exact saving shown
- Full rich-text description, table of contents, specifications and "Who this is for"
- "Read a sample" and "Listen to a sample"
- Author summary linking to the author page
- Journal entries for this book
- Verified-buyer reviews
- Related books, chosen by admin first, then filled automatically
- A sticky buy bar on mobile
- SEO title, description, Open Graph image and `Book` structured data

All of it is editable by any user with the admin or manager role, with draft, preview, scheduled publishing and revision history.

---

## 6. Buying, delivery and digital fulfilment

### Checkout
- Guest or signed-in checkout, on one clear page.
- **If the cart contains a physical item**, require recipient name, phone, address, city, LGA, state, country, landmark and delivery note, then show delivery methods with price and estimated dates.
- **If the cart is digital only**, hide all delivery fields and ask only for name and email.
- **If the cart is mixed**, collect delivery details and release the digital items as soon as payment is confirmed.
- Never trust prices from the browser. Recalculate everything on the server.

### Payment rules
- Mark an order paid only after server-side verification of status, amount, currency and reference.
- Handle the payment webhook using the raw request body and verify its signature.
- The webhook and the return page may both arrive, in any order, more than once. Fulfilment must be idempotent: one stock deduction, one set of download rights, one confirmation email.
- Reduce stock inside a transaction so the last copy cannot be sold twice. If payment succeeds after stock runs out, flag the order for admin instead of failing silently.

### Digital delivery
- After payment, the confirmation page **starts the ebook download automatically** and always shows a clear **Download** button as well, because browsers can block automatic downloads. With several files, auto-start one and list the rest.
- Audiobooks show a player, a download button per chapter and "Download all". Build ZIPs in advance when files are uploaded, not during the request.
- The confirmation email includes secure download links.
- Links use random, expiring tokens tied to the order, stored hashed. Defaults: 72 hours and 5 downloads per file, both editable. Resumed or range requests must not use up extra downloads.
- Signed-in customers can always get a new link from **My Library**. Guests can request one by email.
- Never expose a public file URL. Check purchase rights on every download and stream.
- Remove access automatically after a full refund.

### Physical fulfilment
- Statuses: processing, packed, shipped, delivered, returned, cancelled. Store courier, tracking number and a timeline.
- Email the customer when the status changes.
- Admin manages delivery zones, rates by state and weight, free-delivery thresholds and pickup points.
- Printable packing slips and invoices.

### Bulk purchase
Support both meanings:
1. **All-format bundle:** the Complete Edition of one title, and custom bundles of several titles in mixed formats.
2. **Quantity orders:** schools, churches, companies and book clubs choose any mix of formats and quantities. Admin sets discount tiers (for example 10+, 50+, 100+).
   - For digital copies, the buyer receives redemption codes to share, with a page showing which are used. They can upload a CSV of recipients to email codes to.
   - Large orders can request a quote, which admin converts into a payable invoice link.

---

## 7. Automated drip emails

Every paid purchase starts an email sequence that recommends other books.

**Default sequence (fully editable)**
1. **Immediately:** order confirmation and downloads (transactional)
2. **Day 2:** getting the most from the book, with a related journal entry
3. **Day 5:** books associated with the purchase
4. **Day 10:** review request
5. **Day 18:** other books in the store, with an optional coupon
6. **Day 30:** new arrivals matched to their interests

**Admin controls**
- Create, edit, duplicate, reorder, pause and delete sequences and steps.
- Edit subject, preview text, body, delay, send time and coupon in a visual editor.
- Merge tags such as `{{first_name}}`, `{{book_title}}`, `{{recommended_books}}`, `{{download_link}}` and `{{unsubscribe_link}}`, each with a fallback value.
- Trigger by any purchase, a specific book, category or format.
- Desktop and mobile preview, test send, and a safe default if a template is broken.
- Report sent, failed, clicked, unsubscribed and revenue after click.

**Recommendation order:** books linked by admin, then same series, same author, same category, frequently bought together, then bestsellers. Never recommend a book or format they own, or anything unpublished or out of stock.

**Reliability**
- Save each scheduled email in a MySQL `email_queue`. An hPanel cron job calls a protected endpoint every 5 minutes with a secret header. It processes a small batch and finishes well inside 120 seconds.
- Claim rows atomically so two runs cannot send the same email. Add a unique key per customer, order and step.
- Retry with increasing delays, then mark as failed and show it in admin.
- Respect a configurable hourly limit to match the mailbox plan.
- If a customer buys again during a sequence, merge or restart it instead of sending two at once.

**Consent**
- Order, download and delivery emails are always sent. Recommendation emails are marketing: show a clear notice and choice at checkout, record it, and stop immediately on unsubscribe.
- Include one-click unsubscribe headers. Stop the sequence on refund.

---

## 8. Book journals

- Each book has its own journal at `/books/:slug/journal`, holding articles about that book: behind the scenes, author notes, excerpts, reading guides, events and updates.
- Each entry has its own page, cover, author, tags, reading time and related books. A main `/journal` page collects them all.
- Admins and managers can write, schedule and feature entries. Entries can be public or **for buyers only**.
- Separately, signed-in readers get a **private reading journal** for each book they own: notes, favourite passages, rating and progress. It is private by default and exportable. Staff cannot read entries in the admin area.

---

## 9. Admin and management area

Located at `/admin`, with its own polished design. It must work on a phone.

| Area | What it does |
|---|---|
| **Dashboard** | Revenue, orders, format split, top books, low stock, failed emails, recent activity |
| **Books** | Books, formats, files, stock, bundles, authors, categories, series, collections, CSV import |
| **Orders** | Search, status, delivery, refunds, notes, invoices, resend downloads |
| **Customers** | Profile, orders, library, email history, access control |
| **Journal** | Entries, tags, scheduling |
| **Pages** | Page builder (below) |
| **Emails** | Templates, sequences, queue, reports |
| **Marketing** | Coupons, announcement bar, newsletter, bulk quotes |
| **Reviews** | Approve, reply, hide |
| **Media** | Upload, alt text, focal point, find where used |
| **Chatbot and scripts** | Section 11 |
| **Users and roles** | Staff invitations and permissions |
| **Audit** | Section 10 |
| **Settings** | Brand, payments, delivery, tax, email, SEO, downloads, policies |

### Page builder (internal website)
- Admin can create any new page, choose its URL, build it from sections, and add it to the header or footer menu.
- Sections: hero, 3D book hero, rich text, image and text, gallery, book grid, book carousel, featured author, quote, reviews, FAQ, video, statistics, team, timeline, call to action, newsletter, contact form, spacer.
- Add, edit, duplicate, hide and drag to reorder, with keyboard-accessible controls as well.
- Draft, preview at phone, tablet and desktop width, publish, schedule, and restore an older version.
- Home, About, About the Author, Contact and policy pages all use this same builder.
- Store sections as validated JSON. Sanitise rich text on the server.

### Roles

| Role | Access |
|---|---|
| **Super Admin** | Everything, including staff roles, payment settings and scripts |
| **Admin** | Everything except managing Super Admins and payment credentials |
| **Manager** | Books, orders, journal, pages, emails, reviews and marketing. No roles, payment settings, scripts or audit export |
| **Support** | View orders and customers, update delivery, resend downloads |
| **Customer** | Own account only |

Enforce permissions on the server for every route, not just by hiding menu items. Keep them in a permission map so roles can be adjusted.

---

## 10. Audit page

- Record every meaningful action: sign-ins and failures, password and role changes, content edits, price and stock changes, order updates, refunds, downloads, exports, settings and script changes.
- Store who, role, action, item, before and after values, IP address, device and time.
- Filter by user, role, action, item and date. Export to CSV.
- **Audit a single user:** open any customer or staff member and see one timeline of their sign-ins, purchases, downloads and changes. Flag unusual patterns, such as many failed sign-ins or downloads from many IP addresses. Flags prompt a review; they never block anyone automatically.
- Records cannot be edited or deleted in the interface. Set a retention period in settings.
- Never log passwords, tokens, card data, or private reading-journal content.

---

## 11. Chatbot script feature

- In **Admin > Chatbot and scripts**, a Super Admin or Admin can paste any chatbot embed code (such as Tawk.to, Crisp or a custom bot).
- Controls: name, code, position (head or end of body), on/off, which pages to include or exclude, device type, and load delay.
- Support several saved scripts, each with test mode visible only to staff.
- Load it after the main content, so it never slows the page or covers the mobile buy bar.
- **Security:** this feature runs third-party code on the site. Show a clear warning, ask for the password again before saving, record every change in the audit log, and keep previous versions. Never run it in `/admin`, sign-in or password pages. Keep it off checkout by default. Add the script's domains to the Content Security Policy through an allowed-domains field instead of weakening the policy for everyone.

---

## 12. Standout features

**Build in the first release**
1. **My Library:** a personal shelf of everything owned, with built-in ebook reader and audio player. Reading position and audio position are saved across devices.
2. **Try before you buy:** sample chapter and audio clip.
3. **Mood finder:** three short questions ("How do you want to feel?", "How much time do you have?", "Read or listen?") lead to matching books. Use tags set by admin, not an AI service.
4. **Gift a book:** choose any format, add a message, pick a delivery date, and send a beautifully designed digital gift card.
5. **Signed and personalised copies:** optional dedication on physical books, at a set price.
6. **Buyer watermark:** discreetly add the buyer's name and order number to PDFs, generated once by the job queue. Until it is ready, show "Preparing your copy", normally for a few minutes at most.
7. **Upgrade your format:** someone who bought the paperback can add the ebook or audiobook at a reduced price.
8. **Evening mode:** a calm, dimmed theme with optional ambient sound, always off by default.

**Prepare the data model, but build in the second release**
9. Pre-orders and back-in-stock alerts
10. Abandoned-cart reminders, with consent
11. Loyalty points and referral rewards
12. Book clubs with shared reading schedules
13. QR code in physical books that unlocks bonus content
14. Installable app (PWA)

---

## 13. Data, security and quality

### Core tables
`users`, `roles`, `permissions`, `sessions`, `addresses`, `authors`, `books`, `book_authors`, `book_formats`, `book_files`, `audio_chapters`, `categories`, `book_categories`, `series`, `collections`, `related_books`, `bundles`, `bundle_items`, `stock_movements`, `carts`, `cart_items`, `orders`, `order_items`, `payments`, `payment_events`, `refunds`, `shipments`, `shipment_events`, `delivery_zones`, `delivery_rates`, `entitlements`, `download_tokens`, `download_logs`, `redemption_codes`, `bulk_quotes`, `gifts`, `coupons`, `coupon_uses`, `reviews`, `wishlists`, `reading_progress`, `reader_notes`, `journal_entries`, `pages`, `page_versions`, `menus`, `media`, `email_templates`, `email_sequences`, `email_steps`, `email_queue`, `email_events`, `consents`, `jobs`, `site_scripts`, `script_versions`, `settings`, `audit_logs`

- Money is always stored as integers in the smallest unit.
- Order items keep a snapshot of title, format and price at the time of purchase.
- Use foreign keys, unique keys, and indexes for real queries. Archive books that have orders; never hard-delete them.

### Security
- Hashed passwords, secure cookies, session renewal at sign-in, and optional two-factor sign-in for staff.
- CSRF protection, rate limits, Helmet with a strict Content Security Policy, parameterised queries, and server-side HTML sanitising.
- Check uploads by actual content, size and type. Rename files randomly.
- Encrypt payment and SMTP credentials saved in settings with a key held in the environment. Prefer environment variables for all secrets. Never commit `.env`.
- Create the first Super Admin with a one-time command, never with a default password.

### Accessibility, speed and SEO
- WCAG 2.2 AA: keyboard use, visible focus, labels, alt text, and touch targets of at least 44px.
- Targets on mobile Lighthouse: Performance 85+ on Home and 90+ on other pages; Accessibility, Best Practices and SEO 95+.
- Responsive WebP or AVIF images with fixed dimensions, clean URLs, sitemap, robots file, canonical tags and structured data.

### Responsive requirements
Design from 320px upwards. Check 360, 390, 768, 1024, 1440 and 1920px. No sideways scrolling, no overlapping elements, no clipped text. Tables become readable cards on phones. Filters become a bottom sheet. Navigation, cart and checkout must be comfortable with one thumb.

---

## 14. Phases: how we work

**Stop at the end of each phase, show me the results, and wait for my approval.**

### Phase 1: Frontend with sample data (start here)
Build the real EJS templates, styles and interactions on Express, reading from sample data. Put all data access behind a service layer shaped like the final database, so Phase 2 replaces the source and not the templates. Include at least 12 demo books, 4 authors and 6 journal entries.

Work in batches, and pause after each one:
- **1A:** design tokens, components, header, footer, Home with the 3D hero
- **1B:** Shop, category, single book page, journals
- **1C:** cart, checkout (physical, digital and mixed), confirmation, tracking, bulk orders
- **1D:** About, About the Author, contact, policies, sign-in pages, customer account and My Library
- **1E:** the full admin area, including page builder, email editor, audit and chatbot screens

**Screenshots, required for every page in every batch**
1. Write `scripts/screenshots.js` with Playwright. Capture each page at **390, 768 and 1440px**, full page, in light theme. Add dark theme for Home, single book and checkout.
2. Wait for fonts, images and the 3D scene. Scroll the page first so lazy content loads.
3. Save to `screenshots/<batch>/<page>-<width>.png`, and build `screenshots/<batch>/index.html` as a gallery showing the three sizes side by side.
4. **Open and look at every screenshot yourself.** Fix overlap, clipping, poor contrast, blank 3D areas and awkward spacing, then capture again.
5. Also run an automated check for sideways scrolling and console errors at all six widths.
6. Show me the screenshots in the conversation if you can. Otherwise give me the gallery path and the command to open it. List what you fixed and anything still imperfect.

### Phase 2: Database, accounts and roles
Migrations, seeds, sign-in, permissions, and audit logging from the first day.

### Phase 3: Admin and content
Books, files, media, authors, journals, page builder, menus and settings, all connected to the public site.

### Phase 4: Commerce
Cart, checkout, payments in test mode, stock, delivery, digital delivery, bulk orders, coupons, gifts and refunds.

### Phase 5: Emails and automation
Queue, cron endpoint, templates, drip sequences, consent, unsubscribe and reports.

### Phase 6: Standout features and chatbot scripts
Reader, player, mood finder, watermarking, upgrades and script manager.

### Phase 7: Hardening and launch
Tests, security review, accessibility, performance and deployment to hPanel.

At the end of each phase report: what was built, what you tested and the real results, known problems, and what you need from me. Never say something works if you have not run it.

---

## 15. Tests that must pass before launch

- [ ] Physical-only order collects an address and charges correct delivery
- [ ] Digital-only order asks for no address and downloads after payment
- [ ] Mixed order releases digital items immediately and ships the rest
- [ ] Complete Edition delivers all formats and reduces physical stock by one
- [ ] The same payment webhook sent three times fulfils the order once
- [ ] A changed price or wrong payment amount is rejected
- [ ] Two buyers competing for the last copy never create negative stock
- [ ] Expired, reused or another customer's download link is refused
- [ ] An interrupted audio download resumes
- [ ] Two overlapping cron runs send each email only once
- [ ] Emails still go out after the app has been idle
- [ ] Unsubscribing stops marketing emails but not order emails
- [ ] Recommendations never include something already owned
- [ ] A manager can edit books but is refused roles, payment settings and scripts, even by direct URL
- [ ] Staff changes appear in the audit log with before and after values
- [ ] A new page made in the builder appears on the site and in the menu
- [ ] A chatbot script appears only on selected pages and never in admin
- [ ] Uploaded files are still there after a redeploy

---

## 16. Deployment and handover

Provide:
- `.env.example` with a comment for every variable: `NODE_ENV`, `APP_URL`, `DB_*`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`, `STORAGE_DRIVER`, `STORAGE_PATH`, `S3_*`, `PAYSTACK_*`, `SMTP_*`, `MAIL_FROM`. Do not set `PORT` manually on hPanel.
- `DEPLOYMENT.md`: step-by-step hPanel guide covering the Web App, Node version, build command, entry file, MySQL database, environment variables, migrations, storage folder, cron command, SSL, domain, webhook URL, and SPF, DKIM and DMARC for email.
- `ADMIN_GUIDE.md`: plain-language guide for adding a book, editing a page, changing drip emails, managing orders and adding a chatbot.
- Backup and restore steps for both the database and uploaded files.
- A `/health` route that checks the database without revealing private details.

---

## Begin now

Do section 0, then batch **1A** only. Show me the screenshots at 390, 768 and 1440px and wait for my feedback before moving to 1B.
