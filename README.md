# PG1 Store Checklists

Daily operations execution for restaurants — a replacement for Zenput /
CrunchTime Operations Execution.

Store teams walk their checklists on a phone several times a day; the walks
work with no signal and upload when the connection comes back. Failed items
become tracked corrective actions, and leadership gets rollup dashboards by
region, district and store.

## What it does

**For the store**
- **Morning close rating**: the opener's first screen. Three areas — Frontline,
  Grill, Backroom — each Good handoff or Needs better, a note required on
  Needs better,
  with who closed each area last night and when they finished. Under a minute,
  and kept out of completion and every score
- **Sub weight log**: pick the sub and size, type the weight, and see at once
  whether it is acceptable, under or over. Spec is the floor and spec + 0.5 oz
  the ceiling — under and over are different violations and are counted
  apart. Scheduled at Lunch and Dinner like any checklist, so it counts
  towards the day's completion, and works offline like any walk
- Today, per store, in the walk's own style: how many are left with a
  progress ring, then every checklist in time order with its status as a word
  and a shape — Done ✓, Late ●, Due now ◆, Later ○ — its window and line
  count, and one amber Start on the next one owed
- A walk gets the whole screen: one scrolling page of numbered sections in
  the order the store is walked, a line checked off with one tap, chips to
  jump between sections, readings drawn against their band, and a bar along
  the bottom saying how much is left and what still needs a note
- Big touch targets for every kind of line: checkbox, pass/fail, numeric,
  temperature with range checking, choice, rating, photo, signature and text
- Works offline. Answers and photos are held on the device and sync
  automatically. A queued walk is safe to replay — the server deduplicates it.
- Failed items demand a note and a photo before the walk can be submitted

**For leadership**
- Leadership dashboard in fiscal periods (13 × 4 weeks): execution rate for
  today, week to date, period to date or last period against the same days
  before; every store worst first with what it is missing, when it last
  entered anything and how last night's close was rated; what keeps failing;
  open actions by age; and the comparison by Director of Operations (or by
  district where nobody holds that role)
- Corrective actions with assignee, due date, priority, resolution note and
  proof photo, plus a verification step
- Location and district views, and a full activity log
- Last night's close rating for every store on Locations, and a week of
  ratings per store — with what was wrong and whose close it was
- Sub weights by week for every store: how many came in under and over, and
  how many ounces light or heavy each store ran

**For administrators**
- **Roster import**: choose the roster workbook (.xlsx) — one row per store
  with its address, operator, director of operations, vice president and
  president — and get the stores, the hierarchy over them, everyone's role and
  the stores each person holds, in one go. A preview shows what is new, what
  changes and who is no longer on it; deactivating them or closing their
  stores is a choice, never a side effect. Run it again whenever the roster
  changes
- Stores: build the region → district → store hierarchy, each store with its
  own timezone, and close or reopen a store
- **Master checklists**: one definition per walk, shared by every store it is
  scheduled to. Import one from a spreadsheet to start, edit it in place, and
  every store picks up the change on its next walk
- Checklist builder with sections, item types, ranges, critical items,
  scoring weights and per-item rules for photos, notes and auto-raised actions
- Schedules: assign a published checklist to stores, at a daypart, on chosen
  days, with an availability window and a due time
- Close rating: choose the areas openers rate and link each to the closing
  checklist behind it
- Sub specs: paste the spec sheet — every sub and size with its spec weight —
  and edit any weight in place
- People and access: a role (the person's job), user rights (Employee, Config
  Admin or Administrator — what they may configure) and a scope (whole org,
  regions, districts or named stores) that decides exactly which stores
  someone can see and act on.
  **Add person** sits on the dashboard as well as the People screen, so an
  admin can onboard someone without leaving what they were looking at, and
  **Edit role & access** on anyone's row changes their email, role, rights or stores
  later.
- **Config Admin** rights: all of Admin, email alerts included, except the
  sending account and the branding, which show *Locked · Administrators only*, on
  top of whatever the person's job is — a Vice President who edits the
  checklists stays a Vice President. A Config Admin cannot make anyone an
  Administrator or touch an Administrator's account
- **Email**: an Administrator connects the company's Google account in the app; either kind of
  administrator then adds rules —
  a daily execution report each morning, and alerts when a checklist or a
  critical item fails, an action is assigned, or a close is rated Needs
  better. Recipients by role follow the roster, so each leader hears about
  their own stores. See `EMAIL.md`
- A filterable activity log (by event type, store, person and date range) with
  CSV export
- A guided first run: an empty database offers a one-time page to create the
  organization and its first administrator — no terminal needed — and a
  brand-new organization then lands on the three setup steps rather than an
  empty screen

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS v4 ·
Prisma + PostgreSQL · Recharts · IndexedDB for offline.

Photos and logs both live in Postgres by default, so a deployment needs one
database and nothing else.

No third-party auth service: sessions are signed cookies backed by revocable
database rows, with bcrypt password hashing.

## Seeing it running

Requires Node 20+. The database comes from Docker, or point at any Postgres you
already have.

```bash
git clone -b claude/restaurant-ops-monitoring-app-7xzpx9 \
  https://github.com/jtheisen23/PG1StoreCheckLists.git
cd PG1StoreCheckLists

docker compose up -d   # Postgres on :5432 (skip if you have your own)
npm install
npm run setup          # writes .env, applies migrations, loads demo data
npm run dev
```

Open <http://localhost:3000> and sign in as `admin@pg1.test` /
`checklists2026`.

`npm run setup` is safe to re-run: it keeps an existing `.env`, and it will not
reload demo data over a database that already has any (pass `--force-seed` to
wipe and reload, or `--no-seed` to skip it).

**No Docker?** Create a free Postgres (Neon, Supabase, or a local install), put
its connection string in `DATABASE_URL` in `.env`, and run `npm run setup`.
Generate `AUTH_SECRET` with `openssl rand -base64 32` if you write `.env` by
hand.

### Demo accounts

`npm run db:seed` builds a 3-region, 8-district, ~63-store group with four
checklists, five schedules and about 11,000 historical submissions. Every seeded
account uses the password `checklists2026` (override with `SEED_PASSWORD`).

| Role | Email | Sees |
|---|---|---|
| Administrator (rights) | `admin@pg1.test` | Everything |
| Config Admin (rights) | `config@pg1.test` | Everything; all of Admin except the sending account and branding |
| Regional Director | `rd.midwest@pg1.test` | One region |
| District Manager | `dm.chicagometro@pg1.test` | One district |
| General Manager | `gm.1@pg1.test` | One store |
| Shift Manager | `mgr.1@pg1.test` | One store |

The seed wipes every table first — never point it at a live database.

## Deploying

**[DEPLOY.md](./DEPLOY.md) is a step-by-step walkthrough for Vercel + Neon** —
about 15 minutes, free tier, no code changes.

In short: set `DATABASE_URL`, `DIRECT_DATABASE_URL` and `AUTH_SECRET`, then
deploy. The build checks those before it starts and refuses with a specific
message if one is missing or the pooled and direct URLs are the wrong way
round. The build applies migrations itself, so the schema is ready before the
first request; if a migration fails the deployment stops rather than shipping
code against a mismatched schema.

Nothing is host-specific — the same repository runs on Firebase App Hosting
with Cloud SQL, or anywhere that can run `npm run build && npm start`.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit tests for scoring and timezone logic |
| `npm run typecheck` | TypeScript, no emit |
| `npm run db:push` | Sync the schema without a migration (dev only) |
| `npm run db:migrate` | Create and apply a migration |
| `npm run setup` | First-run local setup (env, migrations, demo data) |
| `npm run bootstrap` | Create the first organization and admin, deleting nothing |
| `npm run db:seed` | Load the demo fleet (**wipes every table first**) |
| `npm run check:env` | Preflight the environment variables |
| `npm run db:backup` | Compressed snapshot of the whole database |
| `npm run db:prune` | Trim old activity rows and photo bytes |
| `npm run db:studio` | Prisma Studio |

## How the pieces fit

```
src/
  app/
    (app)/            Authenticated shell: today, dashboard, actions,
                      submissions, locations, activity, admin
                      (admin covers stores, checklists, schedules, people)
    (walk)/           A walk, full screen, with no app navigation
    api/              Submission intake, photo upload, photo serving
    login/            Sign-in and the session server actions
  components/
    runner/           The checklist runner and its item inputs
    charts.tsx        Dashboard visualisations
  lib/
    auth.ts           Sessions, password hashing, current user
    permissions.ts    Roles and scope → the stores a person may see
    scoring.ts        Pass/fail and weighted scoring (pure, unit-tested)
    time.ts           Per-store timezone maths (pure, unit-tested)
    periods.ts        The 13-period fiscal calendar (pure, unit-tested)
    execution.ts      Owed against done, per store per day (pure, unit-tested)
    offline/          IndexedDB drafts, photo blobs, outbox and sync
  server/
    submissions.ts    Submission intake, scoring, corrective-action creation
    schedules.ts      What each store owes today
    dashboard.ts      Audit-score rollups and most-failed items
    execution.ts      The leadership dashboard's numbers
    admin-service.ts  Template, schedule and user management
```

### Scoring

Each item carries a weight; the score is earned weight over scored weight, so a
3-weight food-safety item counts three times a 1-weight cosmetic one. Items
marked N/A leave the denominator. An item flagged **critical** fails the whole
walk when it fails, whatever the numeric score. The runner computes the same
score locally so what a manager sees during the walk matches what gets stored.

### Timezones

Every store has its own timezone. "Today", a schedule's days of the week and its
due time are all resolved against the store's local clock, and the business date
is stored as a `date` so stores in different timezones still compare on the same
operating day.

### Close rating

The opener rates last night's close, area by area. It lives in its own tables
(`CloseArea`, `CloseRating`), not as a checklist, so completion and scoring
cannot pick it up: "was last night acceptable" is a different question from
"did we do our tasks". The night rated is the store's business day before the
opener's. Who closed an area is the last submitted walk of its linked
checklist between local noon that day and noon the next, so a close finished
at 00:20 still counts as last night's. A rating travels through the same
offline outbox as a walk and carries no time from the device; the server
stamps it on arrival. Each area is saved the moment it is rated; the first
person's verdict per area per night stands, and only they can correct it.

### Sub weights

A weighing is an item type, `SUB_WEIGHT`, so a weight log is an ordinary
checklist: it is scheduled, counted in completion, synced offline and voided
the same way as any walk. The rule lives in `src/lib/sub-weight.ts` and is
shared by the walk screen and the server. The server judges every weighing
against its own spec, never the device's, and stores the spec in force beside
the weight (`SubWeighing.specOz`), so changing a spec later never rewrites a
past verdict.

### Master checklists

A checklist template **is** the master. There is one definition per walk; a
schedule points it at as many stores as you like, and those stores do not get
copies. Add an item and every store on that schedule sees it on their next
walk — no re-publishing, no per-store edits.

**Importing.** Most operators arrive with the checklist already in a
spreadsheet, so Admin → Master checklists takes a paste (copy the cells
straight out of Excel or Google Sheets) or a CSV upload. Column headings are
matched loosely — `Question`, `Task` and `Label` all mean the item — and the
only required column is the item itself. Everything else (type, section, min,
max, unit, options, critical, weight, photo and note rules) is read when
present and inferred when not: a row with a min, a max and `°F` becomes a
temperature check. A file with no header row at all is read as a plain list,
where lines starting with `#` or ending with `:` become sections.

Nothing is written unless the whole file is valid. Problems are reported with
their row number so you can fix the spreadsheet and paste again. There is a
sample CSV linked from the import panel.

An existing master takes an import too, which is the quick way to push a batch
of new checks out to every store at once.

**Editing never destroys history.** Removing an item *archives* it: it
disappears from new walks, the row stays in the database — and therefore in
every backup taken from then on — and every past submission keeps the answer it
recorded. Archived items can be restored. Only an archived item that nobody has
ever answered can be permanently deleted, from a separate button, and its
definition is written to the activity log first.

The protection is in the schema, not just the code: `ON DELETE RESTRICT` means
the database refuses to delete a store, a checklist, a section or an item that
history depends on, even from a script or a hand-typed `DELETE`.

**Exporting.** A master checklist downloads as CSV in the same shape the
importer reads, archived items included and marked, so it round-trips and can
be kept as a snapshot outside the database.

See **[BACKUPS.md](./BACKUPS.md)** for how deletion, retention and recovery fit
together.

### Photo storage

`PHOTO_STORAGE` picks the driver; the default is `database`.

| Driver | Where bytes go | Use it when |
|---|---|---|
| `database` (default) | Postgres `StoredFile.data` | You want one dependency. Works on serverless. |
| `blob` | Vercel Blob (auto-selected when `BLOB_READ_WRITE_TOKEN` is set) | Photo volume has outgrown the database. |
| `local` | Files under `UPLOAD_DIR` | Development only. |

Photos are downscaled **on the device** before upload — 1600px on the long
edge, JPEG quality 0.72 — which turns a typical 3–5 MB camera photo into
roughly 200–300 KB and makes the upload survive a store's weak wifi. That
matters: without it, a 150-store fleet would push terabytes a year into
Postgres. With it, budget roughly **3–4 GB a month** at 150 stores (about
300–500 photos a day), so a year is in the tens of gigabytes.

That is comfortable for a managed Postgres instance but it does inflate your
backups. Two levers: `npm run db:prune -- --photos 400` drops photo bytes past
a cutoff while leaving the submission record intact, and switching to `blob`
moves the bytes out entirely — existing database-stored photos keep serving
either way, because `/api/files` checks the database first and falls back to
disk.

Photos are only served to a signed-in user, and only from their own
organization.

### Logs

Every meaningful event is written to `ActivityLog`: submissions, corrective
action changes, checklist and schedule edits, people changes, sign-ins,
sign-outs, failed sign-in attempts and log exports. Each row carries the actor,
the store, the entity it refers to, the IP and the user agent.

`/activity` filters by event type, store, person and date range, and exports
the filtered set as CSV (leadership and administrators only; the export honours
the same location scope as the screen).

Volume is modest — roughly 1,500 rows a day at 150 stores, so a year is under a
million rows and the indexes carry it comfortably. `ItemResponse` grows faster
(about 9,000 rows a day) and is the operating record, so it is never pruned.
When you do want a retention policy:

```bash
npm run db:prune -- --logs 400 --photos 400 --dry-run   # preview
npm run db:prune -- --logs 400 --photos 400             # apply
```

### Offline

Answers are written to IndexedDB as they are entered, so a reload resumes the
walk. Photos are held as blobs on the device. On submit, the walk moves to an
outbox; the sync manager uploads the photos, posts the submission, and retries
with backoff. Each walk carries a `clientKey` derived from store, schedule and
business date, and the server treats a replay of a stored key as the same walk
rather than a duplicate. Close ratings share the outbox, keyed by store and
night. Validation errors mark the entry for a person to look at on `/pending`
instead of retrying forever.

## Things worth knowing before going live

- **Backup retention.** A long point-in-time window is a paid feature on Neon.
  A short one is workable while piloting — the app refuses to delete anything
  history depends on — but pay for the longer window before real stores rely on
  it, and do a restore drill either way. [BACKUPS.md](./BACKUPS.md) covers it.
- **Photo growth.** The database driver is the right default, but watch the
  size: at 150 stores it adds a few GB a month to your database and to every
  backup. Decide on a retention window (`npm run db:prune`) or move to `blob`
  before that becomes a surprise.
- **Login throttling** is per process and in-memory. Behind several instances,
  move it to Redis or Upstash.
- **Passwords** are set by an administrator when adding a person; there is no
  self-service reset or emailed invite yet.
