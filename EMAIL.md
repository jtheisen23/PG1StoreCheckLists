# Email

The app can email three kinds of thing:

- **Alerts**, the moment something happens — a checklist fails, a critical item
  fails, a corrective action is assigned, an opener rates last night's close
  *Needs better*.
- **The daily report**, each morning — yesterday's completion for every store,
  worst first, what each store missed, open corrective actions and what kept
  failing. Each person gets only the stores they cover.
- **A checklist's own list** — any addresses typed into *Email this audit when
  it is completed* on a checklist get every completed walk of it, as before.

All of it is set up in **Admin → Email**, in two steps: connect the Google
account the app sends from, then add rules for what it sends and to whom.
Nothing is sent until an account is connected; you can write the rules first.

Either kind of administrator can write the rules and a checklist's own list.
Connecting, changing, testing or disconnecting the sending account takes
**Administrator** rights: a **Config Admin** sees the account marked *Locked ·
Administrators only*, with the names of who to ask. A rule can send any
store's results to any address on it, so every rule change is in the Activity
log under the name of whoever made it.

## 1. Connecting a Google account

The account can be a Google Workspace address on your own domain or an ordinary
Gmail address. Use a shared Workspace account if you can —
`checklists@yourcompany.com` rather than a person's own — so alerts don't come
from one person's inbox, replies don't land there, and it survives that person
leaving. The limits are higher too (see [Sending limits](#sending-limits)).

Google will not let an application sign in with the account's normal password.
You create a separate **App Password** for this app, which you can revoke on
its own later without touching the account.

1. **Sign in to Google as the sending account** and turn on
   [2-Step Verification](https://myaccount.google.com/signinoptions/twosv).
   App Passwords do not exist until it is on.
2. **Create the App Password** at
   [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
   Name it something you will recognise in a year — "Store Checklists". Google
   shows 16 letters in four groups. Copy them; you cannot see them again, and
   the spaces do not matter.
3. **In the app, open Admin → Email**, enter the address and paste the App
   Password, and optionally a sender name ("PG1 Checklists") for recipients to
   see. Press **Connect and send me a test**.

The app signs in to Gmail before it saves anything, so a wrong password is
caught on the form with Google's reason in plain words, not at the first audit.
Once it is in, it sends you a test email. The password is stored encrypted
with a key derived from `AUTH_SECRET` and is never shown again; changing
`AUTH_SECRET` makes it unreadable, and the page asks for it again.

**If Google refuses a correct App Password**, or the App Passwords page says
the setting is not available, your company's Google Workspace administrator has
probably blocked App Passwords — requiring security keys for 2-Step
Verification does that, as does Advanced Protection. Ask them to allow them
for the sending account.

Under the account there is a **Send a test email** box for any address, and
**Disconnect** stops all sending until an account is connected again.

### Two things to set in Vercel

Under Settings → Environment Variables, ticking every environment:

| Name | Value |
| --- | --- |
| `APP_URL` | your site's address, e.g. `https://checklists.yourcompany.com` |
| `CRON_SECRET` | any long random string, e.g. the output of `openssl rand -base64 32` |

`APP_URL` makes the button in each email point at your own domain. Without it,
links use the Vercel address.

`CRON_SECRET` is what lets the daily report run (below). Vercel sends it with
its scheduled call and the app refuses the call without it — otherwise anyone
who found the address could set the morning's reports off. Redeploy after
adding either.

## 2. Rules: who gets what

Each rule is one trigger and the people it reaches. **Add a rule** offers:

| When | Who it suits |
| --- | --- |
| Daily execution report | Leadership: President, VPs, Directors of Operations |
| A critical item fails | The store's GM and operator, its Director of Operations, its VP |
| A checklist fails | The store's GM and operator, its Director of Operations |
| A checklist is completed | A fixed list — the old "send every submission to…" |
| A corrective action is assigned | The person it is assigned to |
| A close is rated Needs better | The store's GM and operator, its Director of Operations |

Each starts with sensible people ticked, so the common case is one click.

**Recipients by role come from the roster.** Ticking *Director of Operations*
means the Director of Operations *for the store involved* — whoever's stores
include it, worked out from the same scopes that decide what each person can
see. Re-import the roster to move a store to another director and its alerts
move with it. For the daily report, each person gets a report of exactly the
stores they would see signed in: a DO their stores, a VP their region, a
President the company.

**Addresses under *Also send to*** hear about every store; on the daily report
they get the whole company. Use them for an owner, an accountant, a shared
inbox.

The checklist triggers can be limited to particular checklists — critical
failures on the Food Safety Audit only, say. Leave them all unticked for every
checklist.

A walk that sets off several rules — failed *and* critical, and on its
checklist's own list — is one email to everyone involved, not three.

Rules can be paused, edited and removed. The **Recently sent** list on the page
shows the last 25 emails, who they went to, and Google's reason for any that
did not go.

## What a walk's email looks like

A completed walk is emailed as a **snapshot of the whole walk**, laid out like
the reports the previous platform sent:

- The organization's logo at the top, then the checklist's name, who did the
  walk, and when they submitted it on the store's own clock — "Submitted
  December 1, 2026 6:10 PM (EST)".
- **Needs attention**, when anything failed: each failed item with its reading
  and the note written at the time. A 229-question facilities audit with three
  fails should not hide them.
- **Submission Details**: the store and final score with its verdict, then every
  section in the order it was walked, every question with its answer beside it,
  and the photos two to a row. Passes read quietly in grey; a failure is red
  with ✕ and its note. A question ending in "?" reads Yes/No, a statement
  Pass/Fail — whatever the person tapped.
- It is sent as **"Thomas Yego via PG1 Checklists"** from the connected account,
  and a reply goes to the person who did the walk.

Photos stored on Vercel Blob have public links, so the email shows them from
there and stays small. Photos stored in the database are behind sign-in, so they
travel inside the email instead, up to 40 photos or 12 MB; past that the email
says how many more are in the app. The logo needs a public address for the app
(`APP_URL`, or Vercel's own) to appear.

## The daily report

It goes out once each morning at 11:00 UTC — 6 AM Eastern, 5 AM Central in
winter, an hour later in summer — and covers yesterday, compared with the same
weekday a week before. The numbers are the leadership dashboard's own, so the
email and the dashboard never disagree.

**Send me a sample now**, under the rule, sends the whole company's report to
you alone, so you can see it before anybody else does.

The schedule is in `vercel.json`. To move it, change the hour there, and
`REPORT_SEND_UTC_HOUR` in `src/lib/email-rules.ts` so the page says the same.
On Vercel's free Hobby plan a daily job can arrive any time within its hour.

Each person gets one report a day however many rules name them, and a second
run of the job on the same day sends nothing twice.

## Sending limits

Google caps how much mail an account sends in a day: about **2,000 for a
Workspace account** on your own domain, and **500 for a personal @gmail.com
address**. Each alert is one message however many people it goes to; the daily
report is one per person.

Audits are periodic, so this is not usually close. It is worth a thought before
you put *A checklist is completed* on a checklist every store runs several
times a day: 43 stores × 3 walks is 129 messages a day from that one rule.

If you outgrow it, a service built for this — Resend, Postmark, SendGrid —
lifts the ceiling and gives you delivery logs and bounce handling. Switching is
a change of settings, not of the app: see below.

## Setting the account in deployment settings instead

An account can also be set in Vercel's environment variables rather than in the
app. These take precedence over one connected in Admin → Email, which then says
so:

| Name | Value |
| --- | --- |
| `GMAIL_USER` | `audits@yourcompany.com` |
| `GMAIL_APP_PASSWORD` | the 16 characters of the App Password |

or, for any other mail server:

| Name | Value |
| --- | --- |
| `SMTP_HOST` | e.g. `smtp.resend.com` |
| `SMTP_PORT` | `587`, or `465` for implicit TLS |
| `SMTP_USER` / `SMTP_PASSWORD` | as issued by the provider |
| `EMAIL_FROM` | the visible sender, e.g. `PG1 Restaurants <audits@yourcompany.com>` |

Settings only reach the app on the next deploy. The build prints a warning if
email is half configured — one of the two Gmail settings missing, or a password
that is not the right shape for an App Password — and if `CRON_SECRET` is
missing on Vercel.

## Turning it off, and checking it

`EMAIL_DRIVER=off` stops all sending without removing anything else.
`EMAIL_DRIVER=console` prints each email to the deployment logs instead of
sending it, which is the quickest way to see exactly what would have gone out.
A development copy with no account connected does the same on its own.

## What happens when sending fails

Nothing that costs anyone their work. Alerts are handed off after the
submission, action or rating is already saved, so a mail server that is down,
slow or refusing the password cannot fail an audit somebody just spent forty
minutes on. The failure is recorded under **Recently sent** with the reason,
and written to the deployment logs; the submission, its score and its
corrective actions are all in the app regardless.
