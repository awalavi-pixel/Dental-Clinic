# ARFEEN DENTAL CARE

The clinic's management system: patients, appointments, treatment records, billing, stock and reports in one place. It runs in the browser on computers, tablets and phones, and can be [installed](#on-a-laptop-or-phone) there like any other program.

![The dashboard](docs/dashboard.webp)

*The people and amounts in the pictures are invented. They come from the demo data described below.*

- [What it does](#what-it-does)
- [Who sees what](#who-sees-what)
- [Try it on your own computer](#try-it-on-your-own-computer)
- [Put it online for free](#put-it-online-for-free): [What free means](#what-free-means), [On a laptop or phone](#on-a-laptop-or-phone), [When the clinic wants a change](#when-the-clinic-wants-a-change)
- [Run it on a server of your own](#run-it-on-a-server-of-your-own): [Database](#database), [File storage](#file-storage), [Deployment](#deployment)
- [Set it up for the clinic](#set-it-up-for-the-clinic): [First days](#first-days), [Reminders](#reminders), [Backups](#backups)
- [Security and privacy](#security-and-privacy)
- [For developers](#for-developers): [Where things are](#where-things-are), [Decisions](#decisions), [Tests](#tests)
- [Known limits](#known-limits)

## What it does

| Area | |
|---|---|
| Patients | Registration with a permanent patient number, medical history, allergy alerts wherever they matter, a warning before someone is registered twice, merging of duplicates, an import of the list the clinic already has, a printable patient file, and a timeline of everything that happened |
| Appointments | Day, week and month calendar, free times, no double booking, public holidays and dentists' leave, and each visit from check-in to completion |
| Treatment | Visit notes, an interactive dental chart for adult and primary teeth with its history, treatment plans, prescriptions |
| Lab work | Crowns, dentures and other work made by a dental laboratory: what is out, what is late, and what is back while the patient has no visit booked, with a slip to send along |
| Documents | X-rays, reports and photos on the patient's file, consents, and a before-and-after gallery that shows a photo for marketing only with the patient's consent |
| Billing | Invoices, discounts with a reason and the person who allowed them, part payments, receipts, corrections that keep the old figures, and the daily cash closing |
| Follow-ups | What is due and overdue, with a WhatsApp message ready to send, and a recall list of patients whose treatment is not finished or who have not been in for a year (the months are a setting) while nothing is planned for them |
| Running the clinic | Stock with expiry dates and suppliers, expenses, staff |
| Insight | Dashboard and reports for any period, as Excel, CSV and PDF |
| Search | One search (Ctrl K or ⌘ K) for patients, appointments, visits, treatments, prices, invoices, payments, prescriptions, stock, expenses and staff |

Screens are in English. Names, notes, prescriptions and advice can be typed in Urdu as well, and print correctly.

![A patient's dental chart](docs/dental-chart.webp)

## Who sees what

Everyone signs in with an account of their own, which has one of five roles. The owner may do everything and can change what the other roles may do (Settings → Roles & permissions).

| Role | At the start |
|---|---|
| Clinic Owner | Everything, including staff accounts and settings |
| Dentist | Appointments, billing, lab work and the clinical records of **their own patients**: those assigned to them, booked with them or treated by them |
| Receptionist | Registration, appointments, follow-ups, lab work, invoices, payments and documents; no clinical notes |
| Accountant | Billing, voiding, expenses, cash closing, financial reports and data export; no clinical notes |
| Clinic Manager | Daily running of the clinic, stock, expenses, reports, merging patients and the audit log; no clinical notes |

## Try it on your own computer

You need [Node.js](https://nodejs.org) 22.13 or later and [PostgreSQL](https://www.postgresql.org) 16 or later.

```bash
npm ci
```

```bash
createdb clinic
```

```bash
cp .env.example .env
```

In `.env`, fill in `DATABASE_URL` and `SETUP_TOKEN`. Everything else can stay empty for now. Then start the app. It prepares its database by itself:

```bash
npm run dev
```

Open http://localhost:3000. The setup page asks for the token from `.env` and creates the owner's account.

To see the app with something in it, add the demo data: about 260 invented patients with a year of appointments, treatments, invoices and expenses, and four staff members, whose temporary passwords it prints.

```bash
npm run db:seed-demo
```

Use a separate database for this, never the clinic's own. The command refuses to run once a patient exists.

## Put it online for free

The app can be online without paying anybody: [Supabase](https://supabase.com) keeps the records and files, [Render](https://render.com) runs the app. Both sign you in with your GitHub account. Use accounts that belong to the clinic and turn on two-step sign-in, because whoever has them has the patients' records.

1. **GitHub.** Make this repository private: *Settings → General → Danger Zone → Change repository visibility*.
2. **Supabase, the database.** Create a project on the free plan. Choose the region **Southeast Asia (Singapore)**, which cannot be changed later, and let Supabase generate the password. Keep it.
3. **Supabase, the files.** Under *Storage*, create a bucket with the name `clinic-files` that is **not** public. Then open the *S3* settings of the storage, copy the **endpoint**, and create an **access key**. Copy both of its parts at once, because the second is never shown again.
4. **Supabase, the address.** Press *Connect*, choose **Session pooler** and copy the address. Put the password from step 2 in place of `[YOUR-PASSWORD]`.
5. **Render.** Press *New → Blueprint* and choose this repository. Render reads [`render.yaml`](render.yaml) and asks for four values: `DATABASE_URL` is the address from step 4, and the three `STORAGE_` values are from step 3. It then builds the app, which takes a few minutes, and shows its address, such as `https://dental-clinic.onrender.com`.
6. **The owner.** Open that address. It asks for a setup token, which Render has made up: it is under *Environment* as `SETUP_TOKEN`. Create the owner's account. The [first days](#first-days) come next.
7. **Keep it awake.** Without a visitor for 15 minutes the app falls asleep, and waking up takes about a minute. Let Supabase call it every ten minutes from 10 AM to midnight. These calls also collect the day's alerts for the staff, and stop Supabase from pausing the project, which it does after a week without use. Put your address and the `CRON_SECRET` from Render's *Environment* page into this text, and run it once in Supabase's *SQL Editor*:

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;

   select cron.schedule('dental-clinic', '*/10 5-18 * * *', $$
     select net.http_get(
       url := 'https://YOUR-ADDRESS.onrender.com/api/cron/reminders',
       headers := '{"Authorization": "Bearer YOUR-CRON-SECRET"}',
       timeout_milliseconds := 60000
     )
   $$);
   ```

   The hours are in UTC, five behind Karachi. *Settings → Security & system* in the app shows after ten minutes whether the calls arrive.

Another clinic gets the same with accounts of its own. A new installation starts with the profile in [`clinic-profile.ts`](src/server/clinic-profile.ts), and everything in it can be changed in the app.

### What free means

- **It is slower.** Measured with the limits of Render's free plan, a click takes about half a second for one person and a second when three people work at once. Signing in takes five to ten seconds.
- **Nobody makes backups.** Do it yourself in the app, at the end of every working day: [Backups](#backups).
- **There is room for 1 GB of X-rays, photos and documents,** and for 500 MB of records. The records last for many years: 17,000 patients with seven years of visits took 220 MB. The files are what fills up first.
- **Nothing is guaranteed.** Render advises against running a business on its free plan, and both companies can change their plans at any time. With a backup, the clinic can move elsewhere.

When the clinic outgrows it, nothing has to be moved. Render's plan for $7 a month is five times as fast and never sleeps. Supabase's plan for $25 a month makes daily backups of the records and has room for 100 GB of files. Both are switched on in their dashboards.

### On a laptop or phone

Open the app's address in Microsoft Edge or Google Chrome, sign in, and choose **Install on this device** in the menu under your name. The app then has its own icon and window, like any other program. On an iPhone or iPad, open the address in Safari and choose *Share → Add to Home Screen*.

It is the same app with the same records everywhere: what is entered on the laptop is on the phone at once. It therefore needs the internet. When the clinic's connection fails, a phone's hotspot is enough to go on.

### When the clinic wants a change

1. Make the change, run the [tests](#tests), and push it to GitHub. Nothing changes for the clinic yet.
2. Make a [backup](#backups).
3. In Render, open the app and choose *Manual Deploy → Deploy latest commit*, best while the clinic is closed.

A few minutes later everybody has the new version, on the laptop too. Nothing has to be installed again, and the records stay: the app brings its database up to date when it starts. If the new version does not start, Render keeps the old one running.

## Run it on a server of your own

The app needs three things: a PostgreSQL database, a private storage for files, and a server that runs it. [`.env.example`](.env.example) explains every setting. Copy it to `.env` and fill it in as you go through the next sections. `.env` holds secrets: never commit it or send it to anyone.

### Database

Any PostgreSQL 16 or later will do. The app creates its own tables. Its user must be allowed to create tables and the extensions `pg_trgm` and `btree_gist`.

The connection has to be encrypted, and the app has to know that it is talking to the right server. The address therefore ends with `sslmode=verify-full`; the app refuses an address of another computer that says nothing about encryption.

With [Supabase](https://supabase.com), create a project. Its region decides in which country the patients' records are stored. Then press *Connect*, choose **Session pooler**, and copy the address with the password filled in. It needs nothing added: the app brings Supabase's certificate along (`certs/supabase-ca.crt`). The "transaction pooler" on port 6543 is not suitable.

For another host, save the certificate of its authority as a file in `certs/` and name it at the end of the address:

```
DATABASE_URL=postgresql://USER:PASSWORD@db.example.com:5432/clinic?sslmode=verify-full&sslrootcert=certs/database-ca.crt
```

Nothing has to be switched on in Supabase. The app closes its tables to Supabase's public interface by itself (see [Decisions](#decisions)).

### File storage

X-rays, photos, reports and receipts go into a **private** bucket of any storage that speaks the S3 protocol, such as Supabase Storage, Cloudflare R2 or Amazon S3. Until it is set up, the app works without uploads and says so where files would be.

With Supabase: create a private bucket under **Storage**, then open **Storage → S3 configuration**. It shows the endpoint and the region, and creates an access key. These go into the five `STORAGE_` settings. The key opens every bucket of the project, so it belongs on the server only.

Settings → Security & system shows whether the app can reach the bucket.

### Deployment

The tested way is one Linux server with [Docker](https://docs.docker.com/engine/install/). 2 GB of memory is enough. Choose a server in the same region as the database, let a name such as `clinic.example.com` point to it, and open the ports 80 and 443.

Put this folder on the server, with `.env` filled in, including `DOMAIN` and `CRON_SECRET`. Then:

```bash
docker compose up -d --build
```

Open `https://<DOMAIN>/setup`, enter the `SETUP_TOKEN` and create the owner's account. Afterwards remove the token from `.env` and run `docker compose up -d` once more.

This starts three containers: the app, which prepares its database first, a web server that gets and renews the HTTPS certificate, and a scheduler that calls the app every five minutes.

**Updates.** Make a [backup](#backups), get the new version of this folder, and run the same command again. Changes to the tables are applied to the existing records.

**Another host.** The app runs wherever Node.js 22.13 or later or a container runs: `npm ci`, `npm run build`, `npm start`. Take care of the following:

- People must reach it over HTTPS. Sign-in does not work without.
- The audit log takes the visitor's address from the header `X-Forwarded-For`, which the proxy in front has to set itself. If your host uses another one, name it in `CLIENT_IP_HEADER`.
- Something has to call `https://<DOMAIN>/api/cron/reminders` every five to ten minutes, with the header `Authorization: Bearer <CRON_SECRET>`.
- With `NODE_ENV=production` set, `npm ci` leaves out packages that the build needs. Set it for running the app only.
- Files can be up to 10 MB. Some hosts allow less: [Vercel's functions](https://vercel.com/docs/errors/FUNCTION_PAYLOAD_TOO_LARGE) take 4.5 MB.

## Set it up for the clinic

### First days

1. **Prices.** Every treatment starts without a price, because the clinic has not given any. Enter them under Treatments → Catalogue & prices.
2. **Clinic profile, hours and booking.** Check the address and the phone number, upload the logo, and set opening hours, working days and lengths of appointments. Public holidays and dentists' leave go under Calendar → Days off.
3. **Numbering.** Set prefixes and the next number for invoices and receipts if they should continue an earlier series. Payment terms and footers of the documents are next to it.
4. **Staff.** Add everyone with their role. Each person gets a temporary password and chooses their own at the first sign-in.
5. **Dental laboratories.** Add them with their phone numbers under Inventory → Suppliers. Lab orders choose from that list, and a laboratory's bill is entered under Expenses like any other.
6. **Messages.** Read the texts of the WhatsApp messages and change them to the clinic's wording.
7. **Privacy policy and terms.** Enter the addresses of the two pages in the clinic profile. The app then links to them at the bottom of every page.
8. **Backups.** Set them up before the first patient is registered, and bring one back as a trial.
9. **Existing patients.** *Settings → Import patients* takes the clinic's list from Excel or CSV, in the template or with headings of its own. Before anything is saved it shows how it understood every column, which rows have mistakes, and who is registered already; those are left out, so a corrected list can simply be imported again. Put in a column "Last visit" if the clinic knows it: the recall list goes by it. What somebody owes from before goes in as an invoice with its old date and a line such as "Balance from before"; dated today, it would count as today's revenue.

### Reminders

Staff can always send a reminder from the clinic's own WhatsApp: the app opens the chat with the text ready, and notes that it was opened. It never claims that such a message was delivered.

Automatic reminders need an account with a messaging provider, which charges for each message. The scheduler sends them, and Settings → Messages & reminders says when.

**WhatsApp** ([Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) of Meta):

1. Create an app with WhatsApp in Meta's App Dashboard and add the clinic's phone number. The dashboard shows the *phone number ID*, and the *app secret* under the basic settings.
2. Create a message template in WhatsApp Manager and wait for its approval. It needs six variables in exactly this order: patient, clinic, date, time, dentist, clinic's phone number. For example:

   > Assalam-o-Alaikum {{1}}, this is a reminder of your appointment at {{2}} on {{3}} at {{4}} with {{5}}. To change it, please call {{6}}. Thank you.

3. The token shown at first expires after a short time. For a lasting one, create a *system user* in Meta's business settings, give it access to the app and the WhatsApp account, and generate its token.
4. Fill in the seven `WHATSAPP_` settings and restart the app (`docker compose up -d`).
5. In the App Dashboard under WhatsApp → Configuration, enter the callback address `https://<DOMAIN>/api/messages/whatsapp` and the verify token from `.env`, and subscribe to the field **messages**. This is how the app learns whether a message arrived.

**SMS** ([Twilio](https://www.twilio.com)): fill in the four `TWILIO_` settings. Ask Twilio first how senders are registered for Pakistan: operators there require it, and it can take weeks.

Then switch the reminders on under Settings → Messages & reminders and book an appointment for yourself as a trial. The patient's page and the appointment show what became of each message.

### Backups

**In the app.** *Settings → Backup* gives the owner one file with everything the clinic has recorded. A second button adds the uploaded files; they never change, so once a month is enough for them. The dashboard reminds the owner after a week without a backup.

The file holds every patient's records and has no password. Keep it on an encrypted disk that only the owner can open (on Windows, BitLocker does this), and keep a second one away from the clinic.

**By itself.** Another computer can fetch a copy every night. It needs [Node.js](https://nodejs.org), this folder with `npm ci`, and a `.env` with `DATABASE_URL` and the `STORAGE_` settings only:

```bash
npm run backup -- "/media/clinic-backups"
```

Every run adds a file such as `2026-12-22 23-00-05.zip` with all records, and fetches the uploaded files that are new into the folder `files`. It ends with "Backup complete" or says what went wrong. To run it every night at 23:00 on Linux, add this line with `crontab -e`:

```
0 23 * * * cd /home/clinic/dental-clinic && npm run -s backup -- "/media/clinic-backups" >> /home/clinic/backup.log 2>&1
```

Keep a copy of every day for a few weeks and one of every month for longer. Never delete the folder `files`: all copies share it.

**Bringing a copy back.** Create a new, empty database, and a bucket if the old one is lost as well. On a computer with Node.js and this folder, enter both in `.env`, then:

```bash
npm run restore -- "/media/clinic-backups/2026-12-22 23-00-05.zip"
```

Only then give the app the new address (`DATABASE_URL`). The command never overwrites anything: it refuses a database that is not empty, and that includes one the app was already started on. Practise this before the clinic opens and every few months. A backup that was never brought back is only a hope.

The backups a database host makes are a good addition. They are not a replacement: they are lost together with the account, and do not contain the uploaded files.

*Settings → Export data* gives the clinic its records as Excel and CSV files for reading and passing on. It cannot restore the app.

## Security and privacy

What the app does:

- **Accounts.** Passwords have at least ten characters and are stored as scrypt hashes. Five wrong ones lock the account for 15 minutes. People are signed out after 60 minutes without activity and after 12 hours in any case (both can be changed). Whoever leaves the clinic loses access at once.
- **Permissions** are checked on the server for every page, action, file and download, not only hidden on screen.
- **Audit log.** Who changed, opened, exported or printed what, and when. The database refuses to change or delete an entry.
- **Nothing disappears.** Patients are archived, invoices and payments are voided with a reason, prescriptions are cancelled. The old figures stay.
- **Files** are only handed out by the app itself, after a permission check. There are no public links to anything about a patient.
- **Laboratories** get a slip with the patient's number, age and gender, without the name.
- **Marketing.** A photo can only be marked for marketing while the patient's written consent is on file.
- **Connections** to the database are encrypted and verified, and browsers are told to use HTTPS only.

What the clinic has to settle itself. This is not legal advice:

- As of 2026, Pakistan has no comprehensive data protection act in force; a bill is pending. The [Prevention of Electronic Crimes Act 2016](https://www.pakistancode.gov.pk/pdffiles/administrator6a061efe0ed5bd153fa8b79b8eb4cba7.pdf) and the [PM&DC code of ethics](https://fjmu.edu.pk/wp-content/uploads/2022/10/PMDC-Code-of-ethic.pdf) already require confidentiality. Ask a lawyer which rules apply, in particular if the database is in another country.
- Decide how long records are kept, and write it into the privacy policy. The app keeps them until then.
- Patients can be asked for their consent to data processing, which is recorded on their file like any other consent.
- Give everyone their own account, and take away what a role does not need.

## For developers

Next.js (App Router, server actions), React, TypeScript, Tailwind CSS with Radix components in the style of shadcn/ui, PostgreSQL with Drizzle, Recharts, react-pdf.

### Where things are

```
src/app/(app)            the pages, one folder for each area
src/app/(print)          the printable patient file
src/app/api              called by the scheduler and the messaging providers
src/components           what several pages share
src/lib                  rules without a database: money, dates, permissions, labels, validation
src/lib/db/schema.ts     the tables
src/server/services      everything that reads or writes records, with its validation
src/server/actions       what a form calls: checks the permission and the input, then calls a service
src/server/pdf           invoices, receipts, prescriptions, lab slips and reports
src/server/exports       Excel and CSV files of reports and records; src/server/imports reads the clinic's own list
drizzle                  migrations, including the triggers and constraints written by hand
scripts                  demo data, backup, restore
```

To change a table, edit `src/lib/db/schema.ts`, then run `npm run db:generate -- --name what_changed` and start the app again: it applies the change itself.

### Decisions

- **The browser never talks to the database.** Everything goes through the server, where permissions, the rule about a dentist's own patients, the audit log and the checks on money are in one place. Row Level Security is on for every table and has no policies: with Supabase's public keys, nothing can be read or written. `secure_public_schema()` does this after every migration, for new tables too.
- **Own sign-in instead of Supabase Auth.** Sessions are rows in the same database. They end the moment an account is switched off, every sign-in is in the audit log, and the app runs on any PostgreSQL.
- **Money is never a floating-point number.** Amounts are `numeric` in the database and `decimal.js` values in the code, and every total is calculated in one function (`calculateInvoice` in `src/lib/money.ts`).
- **The database keeps the rules that must never break,** even if the code has a mistake: numbers for patients, invoices and receipts come from sequences, an exclusion constraint makes double booking impossible, stock cannot go below zero, and payments and audit entries cannot be deleted.
- **Nothing is saved twice.** Forms that create an invoice, a payment, a stock movement, a prescription or a lab order carry a number of their own. If the connection breaks and the form is sent again, the first result counts.
- **The app prepares its database when it starts.** It creates or changes the tables, and gives a new installation the clinic's profile and list of services. Nobody has to run anything, and it does not start without a database.
- **A linked page is loaded when somebody clicks.** Next.js would ask for every linked page in advance, which was two thirds of the server's work. All links are the one in `src/components/link.tsx`.
- **PDFs are shared as files** through the device's share menu, not as links that anyone could open.

### Tests

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run test:e2e
```

`npm test` checks calculations and rules, and every service against a real database. `npm run test:e2e` builds the app and goes through the clinic's daily work in a browser: setting up, registering, booking, treating, billing, and what each role may open.

Both need `TEST_DATABASE_URL`, a PostgreSQL server where they may create databases of their own, which they drop again. The browser tests use port 3200 and need `npx playwright install chromium` once.

## Known limits

- **Not yet tried with the real services.** Supabase, Render, WhatsApp and SMS were built from their documentation and tested against stand-ins, because they need the clinic's own accounts. Try each with your own phone and a test patient first.
- Replies that patients send to an automatic message are not shown in the app, so its text should ask them to call.
- An imported list says who the patients are and when they were last here. Their other earlier visits, treatments and invoices are not part of it.
- One installation serves one clinic.
- The printed documents have no letters for scripts other than Latin, Urdu and Pashto. Such letters appear as question marks.
