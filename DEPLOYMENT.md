# Deploying to Hostinger hPanel

Work through this once, top to bottom. Then open **Launch checks** in admin: it tests each part and says what is missing.

Order of work: Web App, SSL, database, `APP_URL`, first sign-in, uploads folder, email, cron job, payments, your own content, launch.

## Before you push
```bash
npm test
```
```bash
npm run check:deploy
```

## Web App settings

| Setting | Value |
|---|---|
| Framework | Express |
| Node version | 22 |
| Root directory | the repository root |
| Build command | `npm run build` (or leave empty; both work) |
| Output directory | leave empty |
| Entry file | `server.js` |
| Start command | `npm start` |
| `NODE_ENV` | `production` |
| `APP_URL` | `https://your-domain`, once SSL is active. Emails, payments and secure browsing depend on it |

Attach your domain to the Web App in hPanel, then open **Security, SSL** and install the free certificate before setting `APP_URL`.

Do **not** set `PORT`. Hostinger supplies it. Do not add PM2 or cluster mode: Hostinger manages the process.

## Database and first sign-in
Without a database the site shows the design preview. To make accounts real:

1. In hPanel, open **Databases**, create a MySQL database and user, and note the names and password.
2. Add these to the Web App's environment variables, then redeploy:

| Variable | Value |
|---|---|
| `DB_HOST` | `127.0.0.1` (not `localhost`) |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | from step 1 |
| `ENCRYPTION_KEY` | 32 or more random characters. Keep a copy: secrets saved with it cannot be read without it |
| `SETUP_TOKEN` | 20 or more random characters |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | your mailbox settings. Optional for now, but without them password links cannot be sent |

3. Open `/health`. `"database":"ok"` means the tables were made. This happens by itself on every update.
4. Open `/setup`, enter the setup token, and create the first Super Admin. The page then stops working.
5. Remove `SETUP_TOKEN`. In **Security**, turn on two-step sign-in.

If you have SSH, `npm run db -- super-admin you@example.com "Your Name"` does step 4 instead. `npm run db -- demo` adds the example books and `npm run db -- remove-demo` takes them away.

## A folder for uploads
Covers, eBooks and audio must live outside the app, because Hostinger replaces the app folder at every update.

1. In hPanel's File Manager, make a folder beside `public_html`, not inside it, for example `/home/u123456789/altitude-files`.
2. Set `STORAGE_PATH` to that full path and redeploy.
3. In admin, open **Media** and add a picture. If the path is missing or unsafe, that page says so.
4. After your next deploy, check that the picture still shows. This was rehearsed with a fresh copy of the app, but not yet on Hostinger itself.

### Using a bucket instead
If the disk ever runs short, files can live with any company that offers S3-compatible storage. Make a **private** bucket and a key that can read, write and delete in it. Set `STORAGE_DRIVER` to `s3` and fill in the `S3_` settings listed in `.env.example`. Copy the `public` and `private` folders into the bucket first, keeping those two folder names. Keep `STORAGE_PATH` set: unfinished uploads still wait there.


## Check it
Open `/health`. It should show `"status":"ok"`, and `"database"` as `ok`, or `not set up` for the preview. For uptime monitoring, look for the text `"status":"ok"`: the address answers 200 even when the database is down. Then open the home page.

## If something goes wrong

| You see | Likely cause | Do this |
|---|---|---|
| 503 | The app is not running, or the plan reached its process or memory limit | Read the runtime log in the dashboard. Confirm the entry file is `server.js` and Node is 22. Check resource usage. Restart |
| Friendly "closed" page with 503 | The app runs but has never reached its database | Check the `DB_*` values and use `127.0.0.1`. The runtime log says `The database is not answering`. No restart is needed once the database is back |
| 403 | The domain points at an empty folder, not at the Web App | Check that the domain is attached to the Node.js app and that no old `public_html` site or `.htaccess` is in the way |
| Build failed | Wrong root directory, or `package-lock.json` missing | Point the root at the folder holding `package.json`. Commit the lock file |
| Page has no styling | `public/build` was not committed | Run `npm run build`, commit, push |

## Taking payments

Try everything with test keys first, then change to live keys.

1. Set `APP_URL` to the shop's real address. Payment pages and emails send people back to it.
2. Add the keys in admin under Payments, or in the hosting settings.
3. In Paystack, open Settings, then API Keys and Webhooks. Set the webhook address to `https://your-domain/webhooks/paystack`.
4. In the PayPal developer site, add a webhook for `https://your-domain/webhooks/paypal` with the events Checkout order approved, Payment capture completed and Payment capture refunded. Copy its webhook ID into the Payments screen. PayPal works without this, but with it an order is confirmed even when the buyer closes PayPal early. Then press **Test these keys**.
5. Buy something in test mode. The order should appear in admin as paid, and the confirmation email should arrive.

An order stays "Not paid" until the payment company confirms it. If a webhook is missed, the order is still confirmed when the customer comes back to the shop.

## Emails and the cron job

1. Add your mailbox: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM`.
2. Set `CRON_SECRET` to a long random text, 20 characters or more.
3. In hPanel, open Advanced, then Cron Jobs. Add this command, every 5 minutes, with your own address and secret:

```bash
curl -fsS -m 110 -H "X-Cron-Secret: YOUR_SECRET" https://your-domain/cron/run
```

4. Wait ten minutes, then open Emails in admin. If the cron job is not running, a notice at the top says so.
5. In admin, open Settings and set "Most emails in an hour" to match your mailbox plan.

The job sends planned emails, checks payments whose message never arrived, and clears out old records.

So that emails reach the inbox, add three DNS records for your domain. hPanel shows the exact values under Emails:

- **SPF** says which servers may send for you. Keep one SPF record only.
- **DKIM** signs each email. Turn it on for the domain.
- **DMARC** says what to do with fakes. Start with `v=DMARC1; p=none; rua=mailto:you@your-domain`, and move to `p=quarantine` once your own emails pass.

The cron job also makes the PDFs that carry the buyer's name.

## Backups

Back up three things together. One without the others is not enough.

1. **The database.** In hPanel open phpMyAdmin, choose the database, then Export, Quick, SQL. With SSH, this does the same:

```bash
mysqldump --single-transaction -u DB_USER -p DB_NAME | gzip > shop-$(date +%F).sql.gz
```

2. **The uploads folder** at `STORAGE_PATH`. In File Manager, compress it and download the file. With a bucket, turn on versioning there instead.
3. **`ENCRYPTION_KEY`.** Keep it in a password manager. Without it, saved payment keys and two-step sign-in cannot be read.

Do this every week, and before every update. Keep one copy away from Hostinger. Your hosting plan may also make its own backups. Check in hPanel how often, and for how long they are kept.

### Restoring

1. Make a new empty database and user in hPanel.
2. In phpMyAdmin, open it, choose Import, and pick the `.sql.gz` file.
3. Unpack the uploads into a folder outside the app. It must hold `public` and `private` directly.
4. Set `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `STORAGE_PATH` and the **same** `ENCRYPTION_KEY`, then redeploy.
5. Open `/health`, sign in, open Launch checks, and download one book.

Do one practice restore before launch. These steps were rehearsed on MariaDB: everything was deleted, restored into a new database and folder, and served by a fresh copy of the app.

## Updating the shop

Back up, then push to the branch Hostinger deploys. New tables and columns are added by themselves on the first visit. To undo a bad update, redeploy the version before it in hPanel. Table changes only ever add, so the older version still runs.

### Everything at once on cPanel

On cPanel (Setup Node.js App), one script sends planned emails, checks payments and fetches each new version from GitHub. Run this once in the terminal and paste your `CRON_SECRET` when it asks:

```bash
bash ~/altitude-app/scripts/cpanel-cron.sh setup https://your-domain
```

It tries the secret, adds one cron job for every five minutes, and takes out the shop's older ones. Your other cron jobs stay, and a copy of the list as it was is kept in `altitude-crontab-before.txt`. If you change `CRON_SECRET` later, run it again.

A new version is started once on a spare port before the shop restarts; one that will not start is put back. Every update is noted in `altitude-update.log` in your home folder. Do not edit files in the app folder by hand: updates stop when a changed file is in the way.

## On launch day

1. Launch checks shows everything ready, with live payment keys.
2. Buy the cheapest item with a real card. Check the order, the email and the download, then refund it.
3. Read every policy page and change anything that is not right for your business. The delivery page holds your own words.
4. Remove the example books if you loaded them: `npm run db -- remove-demo`.
5. In Google Search Console, add your domain, open **Sitemaps** and enter `https://your-domain/sitemap.xml`. It lists every published page and keeps itself up to date.
6. Set an uptime monitor to look for `"status":"ok"` at `/health`.
