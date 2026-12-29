# Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Compiled CSS and JS are committed, and `npm run build` skips when sources are unchanged | A host that omits devDependencies, or cannot run esbuild or Tailwind, still deploys. A test fails if the committed files are stale |
| 2 | Production packages are pure JavaScript only | Removes native build and glibc mismatches as a cause of failed deploys |
| 3 | No top-level `await` on the server | Some hosts load the entry file with `require()`, which rejects such modules |
| 4 | Helmet 8, not 9 | Version 9 requires Node 22. Version 8 also runs on Node 20 if that is selected by mistake |
| 5 | Header uses the logo's own mark and wordmark, cropped and set side by side | The stacked logo is unreadable at header height. No pixels were redrawn. The footer uses the full stacked logo |
| 6 | Header, hero, reviews and footer stay dark in both themes | Gold on white is faint. On the dark surface the logo reads as designed |
| 7 | Plus Jakarta Sans replaced Figtree | Figtree has no ₦ character |
| 8 | Theme follows the device until the visitor chooses, then a cookie remembers it | The server can render the right theme with no flash |
| 9 | 3D posters are rendered from the same scene as the live book | The change from image to 3D is not noticeable |
| 10 | Slow devices drop back from 3D to the poster | Measured from the first 60 frames |
| 11 | Hero cover opens a little on scroll, fully on tap or with the "Open the book" button | The button gives keyboard users the same feature |
| 12 | Links to later batches open a "Still being shelved" page | No dead ends during review. The list shrinks each batch |
| 13 | The newsletter form validates but stores nothing | Consent and email arrive in Phase 5. The message says so |
| 14 | Author portraits are illustrations, and journal images are renders of the demo books | No stock photos and no real people |
| 15 | Shop filters live in the URL and the form is a plain GET. Script only swaps the results in | Links can be shared, Back works, and the shop works without JavaScript |
| 16 | Prices in the shop follow the chosen format | Filtering ebooks under ₦4,000 must compare and show ebook prices |
| 17 | A bad filter value is ignored, not refused | Old or hand-edited links still open |
| 18 | The body of a buyers-only journal entry is removed in the service, not hidden in the page | It never reaches a browser that should not have it |
| 19 | Cover tints are mixed with brand gold, and contrast is tested for every cover | Pure cover tints looked cold and off-brand |
| 20 | 3D on the book page loads only when asked for | It costs about 140 KB, and most visitors come to buy |
| 21 | Demo reviews are left out of structured data | Search engines must only be given real ratings |
| 22 | Audio samples are one placeholder tune, labelled as such | No narrator exists yet. Clips are uploaded per book in Phase 3 |
| 23 | `/categories` redirects to `/shop` | The shop already lists every subject |
| 24 | *No Excuses. No Miracles.* leads the hero, shop, Complete Edition and author sections | Owner's choice. It is a real title, so its wording comes only from the jacket, unknown facts are left out, and it has no demo reviews or sales rank |
| 25 | The shop sorts by "Featured" first | Puts the chosen title on top without calling it a bestseller |
| 26 | Its covers are flattened from the supplied mock-ups by `scripts/art/no-excuses.py` | No print file yet. Replace when it arrives |
| 27 | PayPal sits beside Paystack, and charges in US dollars, pounds or euros at a rate the admin sets | Owner's request. PayPal's REST currency list could not be confirmed to include naira. The buyer sees the exact foreign amount before paying |
| 28 | Foreign amounts round up to the next cent | The shop never receives less than the naira price |
| 29 | Payment keys are visible but switched off on the admin screen until Phase 2 | There is no sign-in or encrypted storage yet. Accepting a key now would be unsafe |
| 30 | In Phase 1 the cart, order and payment choices live in the visitor's own cookies | No database yet, and memory is lost when the host stops the app. Cookies hold ids and quantities; prices are always worked out on the server |
| 31 | The order is priced again when payment returns, and refused if anything changed | The brief's payment rule. Phase 4 adds the check with the payment company |
| 32 | Codes and quantity discounts do not combine | Keeps the largest orders from being sold at a loss. Owner can change it |
| 33 | One digital copy opens for the buyer. Extra copies become codes | Each reader needs their own copy and library |
| 34 | Tracking gives the same answer for a wrong number and a wrong email | Nobody can use the form to find out who has ordered |
| 35 | Delivery dates skip weekends and fixed public holidays | Moving holidays, such as Eid and Easter, are added by admin later |
| 36 | About, Contact and the policies are page-builder pages, answered by one last route | Anything made in the builder later appears without new code |
| 37 | Policies are marked as drafts on the page | They follow the brief's rules, but only the owner can approve legal wording |
| 38 | Sign-in pages warn people off real passwords, and offer a demo account | No accounts exist until Phase 2 |
| 39 | `MAINTENANCE=1` closes the shop with a 503 page, while `/health` keeps answering | The host does not restart a healthy app |
| 40 | One permission map (`src/lib/permissions.js`) decides every admin route and the menu. Addresses are tidied before checking, and unknown ones are 404 | Express ignores letter case, so `/admin/Scripts` would otherwise have slipped past |
| 41 | Until accounts exist, admin opens to anyone with example data only, and a "Preview as" chooser sets the role | Lets the owner see each role now. Phase 2 must remove it |
| 42 | Managers cannot read the audit log | The brief denies them its export; the log also shows other staff and customers |
| 43 | Section types, their forms and their validation come from one list (`src/lib/sections.js`) | A new section type is one entry and one template |
| 44 | Added `sanitize-html` (pure JavaScript) for rich text | Hand-written HTML cleaning is unsafe |
| 45 | Page previews render on the server into a sandboxed frame with scripts off | The preview is the real page, and unsaved content cannot run code in admin |
| 46 | `/img` may be loaded by other sites; everything else stays same-origin | Webmail shows our email pictures only if allowed |
| 47 | With no `DB_*` values the site stays the design preview; with them, accounts are real | A missing setting must never stop the site starting |
| 48 | The app updates its own tables on start, under a database lock | hPanel has no reliable step for this, and two processes may start together |
| 49 | Content is kept in memory, refreshed every minute and after changes | Fewer queries on shared hosting, and the shop stays open if the database blinks |
| 50 | A new database holds only the real book. Example books are added by command | Invented titles must not reach a live shop by accident |
| 51 | Each person has one role; what a role may do lives in code | The brief's roles are fixed, and code is reviewed and tested |
| 52 | Passwords use scrypt from Node itself | Strong, and nothing to compile on the host |
| 53 | Sign-in, register and reset answer the same whether or not an account exists | Strangers cannot find out who shops here |
| 54 | Two-step sign-in is offered to staff, not forced | Forcing it before email works could lock the owner out |
| 55 | Added `mysql2`, `knex`, `nodemailer` and `qrcode-generator`, all pure JavaScript | Needed for the database, email and two-step sign-in |
| 56 | Pictures are resized in the browser, in six widths, before upload | No image library to compile on the host, less server memory, and location data in photos is left behind |
| 57 | Large files upload in 5 MB pieces that can resume | Hostinger ends requests at 120 seconds |
| 58 | A file's type is read from its contents. Book files are stored where no public address reaches | Names can lie, and paid files must be protected |
| 59 | Stock edits add or subtract the difference the person typed | A sale made while the form is open is never lost |
| 60 | Drafts, planned changes and the last 30 published versions sit apart from the live page | Unfinished work cannot leak, and any version can come back |
| 61 | Changed addresses redirect from the old one | Shared links and search results keep working |
| 62 | An import runs for real and is undone to make its preview | The preview cannot differ from the result |
| 63 | Payment keys need the password again, are encrypted, and only their last four characters are shown | They can move money |
| 64 | Storage is on disk by default. A bucket is an option since Phase 7 | Downloads work from disk, and the host's disk is large enough to launch with |
| 65 | The cart stays in the browser's cookie, not a `carts` table | Prices are worked out on the server every time, so a table would add cleanup and no safety. Cart reminders for signed-in buyers can add one in Phase 5 |
| 66 | The payment company's own answer marks an order paid; a webhook or a returning customer only prompts the question | A forged or repeated message can do no harm |
| 67 | Paying locks the order row, then fulfils once | Three webhooks and a returning customer at the same moment give one stock change and one email |
| 68 | Stock is taken at payment, not when checkout starts | Abandoned payments never hold copies. If two people pay for the last one, the second order is flagged for staff |
| 69 | A private email link becomes a cookie at once and leaves the address bar | It cannot leak through history or a shared screenshot |
| 70 | A resumed download is free; a fresh start counts as one use | Large files on slow connections still finish inside the limit |
| 71 | The all-chapters ZIP is worked out as it is sent, from checksums saved at upload | It can resume, and needs no disk space or second copy |
| 72 | Share codes are stored readable | Buyers must be able to see and copy them. Each one opens a single copy, and closes when its order is refunded |
| 73 | Extra digital copies in an order become codes; the first one is the buyer's | One person rarely needs two of the same file |
| 74 | A refund with no clear answer counts as sent until staff check | Sending the money twice is worse than a wait |
| 75 | Tax is treated as part of the price and shown on the invoice | Shop prices then match what is charged |
| 76 | A payment method without keys is not offered | A customer never meets a button that cannot work |
| 77 | Custom bundles of several titles are not built yet | Complete Editions and quantity discounts cover the launch. They need the owner's pricing rules |
| 78 | Consent is checked when an email is planned and again as it is sent | Someone who unsubscribes this minute gets nothing the next |
| 79 | Opening an unsubscribe link asks first; mail apps can stop emails in one step | Mail scanners open links, and would unsubscribe people who never asked |
| 80 | The newsletter needs a click from the address itself | Nobody can sign up someone else |
| 81 | A new purchase replaces the emails still planned from the last one | Nobody gets two sequences at once |
| 82 | Emails that fall due while a sequence is paused are dropped | Starting again must not send a pile of old emails |
| 83 | An email with no book to recommend is not sent | An empty suggestion is worse than none. This matters while the shop has one title |
| 84 | Click links only lead to pages of this shop | An open redirect could be used in scams |
| 85 | Sales are credited to the last email clicked in the 30 days before | One order counts once |
| 86 | Order emails go before letters when the hourly limit is near | A receipt matters more than an offer |
| 87 | Bestsellers come from the last 90 days of sales, then from the order staff set | The list stays honest without upkeep |
| 88 | Reviews come only from people who have the book, and wait for staff | Real reviews, and no spam |
| 89 | Abandoned-cart reminders are left for the second release | The brief puts them there |
| 90 | EPUBs open in our own reader; PDFs open in the browser's viewer | A PDF reader would add over a megabyte to download. Places are saved for EPUBs and audio only |
| 91 | The reader uses a book's words, pictures and structure, not its styling or scripts | Pages look like the shop, and a file cannot run code |
| 92 | Reading and listening on the site does not use up a download | The limit is there for shared links, not for readers |
| 93 | The buyer's name goes on PDFs when they are bought, or at the first download if a file changed since | Nobody waits for the cron job |
| 94 | A PDF that is locked, damaged or over 60 MB goes out without a name | A buyer who has paid always gets the book |
| 95 | Named copies nobody opens for 30 days are deleted and made again when needed | Every sale would otherwise keep a full copy on the disk |
| 96 | The name uses a built-in PDF font, with dots and accents drawn by us | The library that embeds our own font can crash the whole shop |
| 97 | The lower price for owners of the printed book starts at 0 percent | Only you can decide the discount. It covers one copy, and never gifts |
| 98 | A signature is priced per book and added to each copy | Leave it empty and it is not offered |
| 99 | Outside scripts are fetched after the page, only from the addresses staff list | Everything else stays blocked, so a wrong paste cannot open the site up |
| 100 | Pages with an outside script allow that script's own style blocks | Chat boxes do not work without them. No other page is loosened |
| 101 | Account, order, reader and private-link pages never run outside scripts | Their addresses or contents are private |
| 102 | Rain sound is made in the browser and is always off at first | Nothing to download, and no surprise noise |
| 103 | The book finder shows once a published book has a mood | Moods are for you to choose, so none are set for the real book |
| 104 | The 3D book stays off on devices without a graphics chip | The processor would have to draw it, and the page froze for a minute in testing. They see the still picture |
| 105 | With files in a bucket, downloads still pass through the shop | Every download is checked and counted, and the bucket stays private |
| 106 | Bucket requests are signed by our own short code, checked against Amazon's published example and a real S3 server | The official package is larger than the whole shop |
| 107 | With no `APP_URL`, email links use the address the Super Admin last signed in at | A stranger can put any host name in a request, and a password link must never follow it |
| 108 | There is no `SESSION_SECRET` | Sessions are random tokens kept in the database, so there is nothing to sign |
| 109 | Launch checks is a screen in admin, not a document | It tests the live setup, so it cannot go out of date |
| 110 | The owner's words were copied from altitudewithin.com, with typing mistakes fixed and emoji removed | Placeholder ISBNs, page counts and filler text there were left behind |
| 111 | Imported books cost one dollar at the saved PayPal rate, in naira | Every price on the old site was $1.00 |
| 112 | The two old About pages became one, and the Field Workbook came in as a draft | They overlapped, and the workbook's buy links were broken |
| 113 | Paid PDFs are not in this repository | It is public. Staff upload them in admin, and the format says Coming soon until then |
| 114 | Marketing emails are optional after the audit and downloads, and confirmed by email | The old site made them a condition, which its own privacy policy rules out |
| 115 | The audit scores each part as a share of its questions | A question added to one part does not tilt the result. With three each it matches the old one |
| 116 | The owner's content joins an existing database once, and never replaces what staff changed | A page they edited gets the new version as a draft |
| 117 | A price may be typed in dollars, but naira is what is kept | One price per format keeps coupons, delivery and refunds in one currency. PayPal charges the typed amount exactly while the rate stays the same |
| 118 | PayPal is offered without a webhook ID, and Launch checks says so | The return page and the cron job confirm payments too. An unsigned webhook is still refused |
| 119 | Free downloads ask for the email in a pop-up; the resource's own page has the same form | Works without JavaScript, and search engines and emails still have a page to link to |
| 120 | The hero book turns by itself three times, then rests. A touch or scroll stops it | It shows the book is real 3D without endless movement. People who ask for less motion see the still picture |
| 121 | The box is required to join the email list, and optional for the audit and downloads | Joining is the whole point of the first. For the others it would be a forced yes |
| 122 | A cart reminder starts from an unpaid order, not from a cart | The cart lives in the browser and has no email. Only people who pressed Pay gave us an address |
| 123 | One reminder, three hours after, never twice in two weeks, and none to anyone who turned off any email | Helpful once, a nuisance after that. Checkout says it may come |
| 124 | The button in a reminder brings back the books, never the address | The email address may have been typed wrong |
| 125 | Barcodes are EAN-13, drawn as shapes on the server | The standard for books. No package, and a printer needs no font |
| 126 | A mistyped or repeated ISBN is refused everywhere it can be typed. Ten digits become thirteen | A wrong number on a printed cover cannot be taken back |
| 127 | The header shows the stacked logo from the footer, in a taller bar | Asked for by the owner. Smaller than this, "Within" cannot be read |
| 128 | The first page inside the 3D book has its own words, edited with the book, and they win over the free sample | The owner chose a quotation for it. A sample added later should not push it out |
| 129 | The back cover on the site is set from the owner's document, in light ink on the jacket's stone | Their words, fonts and layout. Black on white would not match the front |
| 130 | Staff tick the countries the shop posts to. Checkout and the delivery page read the same list | A page that promises a country checkout refuses loses the reader and the sale |
| 131 | Free delivery is gone from the cart, checkout, settings and delivery page | The owner never offers it, and a setting nobody uses can be switched on by mistake |
| 132 | On cPanel the server fetches updates itself, from a cron job, after a trial start | No server password or key has to be kept at GitHub, and an update that cannot start never reaches readers |
| 133 | The blog moved from `/journal` to `/blog`, and old addresses redirect | The menu says Blog, and the shop sells a journal, so one word meant two things |
| 134 | The link-in-bio page keeps the look of the owner's WordPress page, blue background included, and has no shop menu | They asked for it back, and people arriving from a profile need one clear list |
