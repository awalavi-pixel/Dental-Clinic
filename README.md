# ARFEEN DENTAL CARE

The clinic's management system: patients, appointments, treatment records, billing, stock and reports in one place. It runs in the browser, on computers, tablets and phones.

![The dashboard](docs/dashboard.webp)

*The people and amounts in the pictures are invented. They come from the demo data described below.*

- [What it does](#what-it-does)
- [Who sees what](#who-sees-what)
- [Try it on your own computer](#try-it-on-your-own-computer)
- [Set it up for the clinic](#set-it-up-for-the-clinic): [Database](#database), [File storage](#file-storage), [Deployment](#deployment), [First days](#first-days), [Reminders](#reminders), [Backups](#backups)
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

In `.env`, fill in `DATABASE_URL` and `SETUP_TOKEN`. Everything else can stay empty for now. Then create the tables, enter the clinic's profile and list of services, and start the app:

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

```bash
npm run dev
```

Open http://localhost:3000. The setup page asks for the token from `.env` and creates the owner's account.

To see the app with something in it, add the demo data: about 260 invented patients with a year of appointments, treatments, invoices and expenses, and four staff members, whose temporary passwords it prints.

```bash
npm run db:seed-demo
```

Use a separate database for this, never the clinic's own. The command refuses to run once a patient exists.

## Set it up for the clinic

The app needs three things: a PostgreSQL database, a private storage for files, and a server that runs it. [`.env.example`](.env.example) explains every setting. Copy it to `.env` and fill it in as you go through the next sections. `.env` holds secrets: never commit it or send it to anyone.

### Database

Any PostgreSQL 16 or later will do. The app creates its own tables. Its user must be allowed to create tables and the extensions `pg_trgm` and `btree_gist`.

The connection has to be encrypted, and the app has to know that it is talking to the right server. The address therefore ends with `sslmode=verify-full`; the app refuses an address of another computer that says nothing about encryption.

With [Supabase](https://supabase.com):

1. Create a project. Its region decides in which country the patients' records are stored.
2. Choose **Connect → Session pooler** and copy the address (port 5432). The "transaction pooler" on port 6543 is not suitable.
3. In the database settings, download the SSL certificate and save it as `certs/database-ca.crt` in this folder. It is not a secret.
4. Put the address into `.env` and add the certificate to its end:

   ```
   DATABASE_URL=postgresql://postgres.abcdefgh:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=certs/database-ca.crt
   ```

Nothing has to be switched on in Supabase. The app closes its tables to Supabase's public interface by itself (see [Decisions](#decisions)).

### File storage

X-rays, photos, reports and receipts go into a **private** bucket of any storage that speaks the S3 protocol, such as Supabase Storage, Cloudflare R2 or Amazon S3. Until it is set up, the app works without uploads and says so where files would be.

With Supabase: create a private bucket under **Storage**, then open **Storage → S3 configuration**. It shows the endpoint and the region, and creates an access key. These go into the five `STORAGE_` settings. The key opens every bucket of the project, so it belongs on the server only.

Settings → Security & system shows whether the app can reach the bucket.

### Deployment

The tested way is one Linux server with [Docker](https://docs.docker.com/engine/install/). 2 GB of memory is enough. Choose a server in the same region as the database, let a name such as `clinic.example.com` point to it, and open the ports 80 and 443.

Put this folder on the server, with `.env` filled in, including `DOMAIN` and `CRON_SECRET`, and the database's certificate in `certs/`. Then:

```bash
docker compose build
```

```bash
docker compose run --rm app npm run db:migrate
```

```bash
docker compose run --rm app npm run db:seed
```

```bash
docker compose up -d
```

Open `https://<DOMAIN>/setup`, enter the `SETUP_TOKEN` and create the owner's account. Afterwards remove the token from `.env` and run `docker compose up -d` once more.

This starts three containers: the app, a web server that gets and renews the HTTPS certificate, and a scheduler that calls the app every five minutes.

**Updates.** Make a [backup](#backups), get the new version of this folder, and repeat the first, second and last command. Changes to the tables are applied to the existing records.

**Another host.** The app runs wherever Node.js 22.13 or later or a container runs: `npm ci`, `npm run build`, `npm start`. Take care of the following:

- People must reach it over HTTPS. Sign-in does not work without.
- The proxy in front must set the `X-Forwarded-For` header itself. The audit log takes the visitor's address from it.
- Something has to call `https://<DOMAIN>/api/cron/reminders` every five to ten minutes, with the header `Authorization: Bearer <CRON_SECRET>`.
- With `NODE_ENV=production` set, `npm ci` leaves out packages that the build needs. Set it for running the app only.
- Files can be up to 10 MB. Some hosts allow less: [Vercel's functions](https://vercel.com/docs/errors/FUNCTION_PAYLOAD_TOO_LARGE) take 4.5 MB.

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

A backup has two parts, the database and the uploaded files. One command copies both:

```bash
npm run backup -- "/media/clinic-backups"
```

Run it on **another computer than the server**, best on an encrypted disk that only the owner can open: the copy contains every patient's records. That computer needs this folder with `npm ci`, the PostgreSQL client tools (`pg_dump`) at least as new as the database, the database's certificate, and a `.env` with `DATABASE_URL` and the `STORAGE_` settings only.

Every run adds a folder such as `2026-12-22 23-00-05` with the whole database, and fetches the files that are new. It ends with "Backup complete" or says what went wrong. To run it every night at 23:00 on Linux, add this line with `crontab -e`:

```
0 23 * * * cd /home/clinic/dental-clinic && npm run -s backup -- "/media/clinic-backups" >> /home/clinic/backup.log 2>&1
```

Keep a copy of every day for a few weeks and one of every month for longer. Old folders with a date can be deleted. Never delete the folder `files`: all copies share it.

**Bringing a copy back.** Create a new, empty database, and a bucket if the old one is lost as well. Enter them in `.env`, then:

```bash
npm run restore -- "/media/clinic-backups/2026-12-22 23-00-05"
```

Enter the new address in the server's `.env` too, and run `docker compose up -d`. The command never overwrites anything: it refuses a database that is not empty. Practise this before the clinic opens and every few months. A backup that was never brought back is only a hope.

The backups a database host makes, such as Supabase's, are a good addition. They are not a replacement: they are lost together with the account, and do not contain the uploaded files.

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
scripts                  migrate, seed, demo data, backup, restore
```

To change a table, edit `src/lib/db/schema.ts`, then run `npm run db:generate -- --name what_changed` and `npm run db:migrate`.

### Decisions

- **The browser never talks to the database.** Everything goes through the server, where permissions, the rule about a dentist's own patients, the audit log and the checks on money are in one place. Row Level Security is on for every table and has no policies: with Supabase's public keys, nothing can be read or written. `secure_public_schema()` does this after every migration, for new tables too.
- **Own sign-in instead of Supabase Auth.** Sessions are rows in the same database. They end the moment an account is switched off, every sign-in is in the audit log, and the app runs on any PostgreSQL.
- **Money is never a floating-point number.** Amounts are `numeric` in the database and `decimal.js` values in the code, and every total is calculated in one function (`calculateInvoice` in `src/lib/money.ts`).
- **The database keeps the rules that must never break,** even if the code has a mistake: numbers for patients, invoices and receipts come from sequences, an exclusion constraint makes double booking impossible, stock cannot go below zero, and payments and audit entries cannot be deleted.
- **Nothing is saved twice.** Forms that create an invoice, a payment, a stock movement, a prescription or a lab order carry a number of their own. If the connection breaks and the form is sent again, the first result counts.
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

Both need `TEST_DATABASE_URL`, a PostgreSQL server where they may create databases of their own, which they drop again, and the PostgreSQL client tools. The browser tests use port 3200 and need `npx playwright install chromium` once.

## Known limits

- **Not yet tried with the real services.** WhatsApp, SMS and Supabase were built from their documentation and tested against stand-ins, because they need the clinic's own accounts. Try each with your own phone and a test patient first.
- Replies that patients send to an automatic message are not shown in the app, so its text should ask them to call.
- An imported list says who the patients are and when they were last here. Their other earlier visits, treatments and invoices are not part of it.
- One installation serves one clinic.
- The printed documents have no letters for scripts other than Latin, Urdu and Pashto. Such letters appear as question marks.
