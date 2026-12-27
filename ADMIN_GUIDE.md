# Running the shop

Sign in at `/sign-in`, then open `/admin`. What you see depends on your role. Every change is recorded in **Activity log** with your name.

## Add a book

1. Open **Books**, then **Add a book**. Fill in the title, author, short hook and description.
2. Under **Formats, prices and stock**, add a price for each format you sell. Leave a format empty if you do not sell it. A printed book also needs its stock and its weight, because delivery is priced by weight. You can type a price in dollars, such as $9.99: it is turned into naira at the rate under **Payments**, and PayPal then charges exactly that. Naira is what is kept, so if you change the rate later, the dollar price changes with it.
3. Upload the front cover. If you leave **Status** on draft, nobody else can see the book.
4. Save. Then, beside the ebook price, open **PDF and EPUB** to add the files. Beside the audiobook price, open **Chapters and sample**. Large files upload in pieces and carry on after a lost connection.
5. Set **Status** to published and save. To publish later, fill in **Publish on**.

An ebook or audiobook cannot be bought until its file is there. The Complete Edition includes every format of the book.

**Moods** decide when the book finder suggests a book. The finder appears in the shop once one published book has a mood.

**Signed copy, extra** is the price for a copy signed with the buyer's own words. Leave it empty if the author is not signing.

**Barcode:** press **Generate barcode** beside a book in the list, or on the book's own page, and enter its ISBN. The ISBN is saved with the book, and scanning the barcode shows it. **Download for print (SVG)** is the file for your printer; **Download picture (PNG)** is for everything else. An ISBN with a mistyped digit, or one that another book has, is refused. ISBNs come from your national ISBN agency: the shop cannot make one up. A paperback and an ebook each need their own: the ebook's goes in **Ebook ISBN**, on the book's own page. The book's page in the shop lists both.

**First page of the 3D book** holds the words a visitor sees on opening the book on the home page or the book's page. Leave it empty to show the free sample there instead.

**The author's website:** open **Books**, choose the author under **Authors**, and fill in **Their own website**. The link shows wherever the author is introduced.

**Many books at once:** open **Import from a spreadsheet**. You see every change before anything is saved.

## Manage orders

- **Orders** lists the newest first. Search by order number or email.
- When you ship a book, open the order. Choose the new status, add the courier and tracking number, and press **Update delivery**. The customer gets an email.
- **Print packing slip** and the invoice open ready to print. The slip shows any words the buyer asked to have signed.
- If a customer has lost their links, press **Resend downloads**.
- Under **Refund**, type the amount and a reason. A full refund also closes the downloads. The money goes back through Paystack or PayPal.
- A red notice on an order means something needs a person, such as the last copy being sold twice. Deal with it, then press **Mark as sorted**.

An order counts as paid only when Paystack or PayPal has confirmed it. Never send a book because of a screenshot of a payment.

## Edit a page

1. Open **Pages** and choose one. The home page works the same way.
2. Add, change, hide, copy or move sections. You can drag them, or use the arrow buttons.
3. Look at it in phone, tablet and desktop width.
4. **Save draft** keeps it private. **Publish** puts it on the site.

To go back, open **Older versions** and bring one back. It returns as a draft, so nothing changes until you publish. **Make a page** starts a new one, and **Page settings** can add it to a menu.

## The Altitude Audit and free resources

1. **Altitude Audit** holds the questions, the answers people choose from, and the six results. Open a result to change its words, its seven days, and which books and downloads it suggests.
2. The words around the test are ordinary pages. Open **Pages**, then **The Altitude Audit** or **Free Resources**.
3. **Free resources** lists the downloads. To add one, press **Add a resource**, save it, add its PDF, then tick **Show it on the site**.
4. **Sign-ups** shows who took the audit or a download. You can filter, export, or delete everything held for one address.
5. People who tick the box for your emails get a confirmation link first. Only those who press it join your list.

Partnership requests arrive in **Marketing**, under **Bulk quotes**, and in your inbox.

## The menu and the foot of the page

Open **Pages** and scroll to **Menus** for the links at the top and bottom, and the button beside the top menu. The company line, hours and social links are in **Settings**, under **Company and social links**.

## Change the emails that follow a purchase

1. Open **Emails**. Each sequence is a list of emails sent some days after a purchase.
2. Choose an email to change its words, the day and the time. **Insert** adds things like the reader's first name or the book title.
3. Press **Send me a test** and read it on your phone.
4. **Name, start and pause** switches a whole sequence on or off.

These go only to people who said yes to them. Order emails always go, and you can change their words under **Orders and accounts**. To write to all newsletter readers, use **Write a letter**.

**Cart reminders** are on the same screen. Someone who starts to pay and stops gets one email three hours later, with a button that puts the books back in their cart. You can see how many came back and what they spent, change the words, or switch it off. It needs your mailbox and the cron job.

If a notice says the cron job is not running, planned emails are waiting. See `DEPLOYMENT.md`.

## Add a chatbot

Only a Super Admin or an Admin can do this. The code can see what visitors do on your pages, so use only a company you trust.

1. Open **Chatbot and scripts**, then **Add a script**.
2. Paste the code the company gave you.
3. In **Web addresses it may use**, list the company's domains. Their help pages usually have them, under "Content Security Policy". Everything else stays blocked.
4. Choose where it shows. A star means every page. Checkout is left out unless you remove it from **Never show on**.
5. Leave **Test mode** ticked, enter your password and save. Only signed-in staff see it now. Try it on your phone too.
6. When it works, untick **Test mode** and save again.

It never runs in admin, on account or sign-in pages, or on private order links. If it does not appear, the usual cause is a missing web address. **Older versions** brings back an earlier one.

## Other everyday jobs

| To do this | Open |
|---|---|
| Add a coupon or quantity discount, or change the bar at the top of the shop | Marketing |
| Price a school or company request | Marketing, Bulk quotes |
| Read and answer reviews | Reviews |
| Invite staff or change what they may do | Users and roles |
| See everything one person did | Customers, then their name |
| Change the words beside the box for joining the email list | Settings, Company and social links |
| See who joined the email list | Sign-ups, came from Email list |
| Choose the countries you ship to | Settings, Delivery |
| Change delivery prices, tax, download limits or the price for owners of the printed book | Settings |
| Add Paystack or PayPal | Payments |
| See what still needs setting up | Launch checks |

## Who can do what

- **Super Admin:** everything.
- **Admin:** everything except payment keys and other Super Admins.
- **Manager:** books, orders, journal, pages, emails, reviews and marketing.
- **Support:** sees orders and customers, updates delivery, resends downloads.

Give each person their own account. When someone leaves, close it under **Customers** or change their role.
