# Passwords and getting back in

There are three ways a password gets set, for three different situations.

## You set the organization up and never typed your password

Setting up signs you in on the spot, so the first administrator can be running
the app for weeks having never typed their password at a sign-in screen — and
then cannot sign in on a second device.

Fix it from the account you are already using: **Admin → People**, find your own
row, **Set my password**. You stay signed in where you are, so try the new
password on the other device before signing out of this one.

## Someone forgot theirs

**Admin → People → Reset password**, next to their name. Administrators can do
this for anyone, which is how a forgotten password gets sorted out until a
"forgot my password" email exists. Type a new one and
give it to them directly — nothing is emailed. Every device that account was
signed in on is signed out at the same moment, which is the point: the old
password is no longer trusted.

They can change it to something of their own afterwards.

## Changing your own

The avatar in the top right → **Your account**. You need your current password,
so someone who finds an unlocked phone cannot take the account over. Your other
devices are signed out; the one you are using stays signed in.

## The last administrator is locked out

Everything above needs somebody already signed in. If the only administrator
account cannot get in, nobody can — and inside is a fleet's operating record.

This is the way back. It is switched off until you switch it on.

**1. Invent a long random code.** Thirty characters or so of letters and
numbers. Anything shorter than 24 characters is refused, because a short one is
guessable and a guessable one is a way into every store's records.

**2. In Vercel → Settings → Environment Variables**, add:

| Name | Value |
| --- | --- |
| `ADMIN_RECOVERY_TOKEN` | the code from step 1 |

Tick every environment, the same way you did for the database.

**3. Redeploy.** Settings only reach the app on the next deploy.

**4. Go to `/recover`** on your site — for example
`https://checklists.pg1restaurants.com/recover`. Enter the administrator's
email address, the code, and a new password.

**5. Sign in, then delete `ADMIN_RECOVERY_TOKEN` and redeploy.** Leaving it in
place leaves a second key to the building lying under the mat.

### What it will and will not do

- It only works for an **active administrator** account. A code that is correct
  but names a general manager is refused, and that person's password is left
  alone.
- With `ADMIN_RECOVERY_TOKEN` unset, `/recover` does not exist — the page
  returns 404, so there is nothing to find or attack.
- A token shorter than 24 characters keeps the page switched off and logs a
  warning, rather than pretending to protect anything.
- The reset is written to the activity log against that account, so an
  out-of-band password change is visible afterwards rather than silent.

## Role, user rights and stores

Every person has three things, chosen separately on their row:

- **Role** — their job: President, Vice President, Director of Operations,
  Regional Director, District Manager, Operator, General Manager, Shift Manager
  or Team Member. It decides what they do in their stores: lead, assign
  corrective actions, verify them.
- **User rights** — what they may configure:
  - **Employee** — no Admin section. Almost everybody.
  - **Config Admin** — everything in Admin except the sending account and
    the branding: stores, checklists, schedules, close rating, sub specs,
    people, the email alert rules and daily report, and a checklist's *Email
    this audit* list. On **Admin → Email** the sending account shows
    *Locked · Administrators only*; so does **Admin → Branding**, whose tab
    carries a padlock. They also cannot make anyone an Administrator, or
    change an Administrator's role, rights, stores or password, or deactivate
    one — any of those would be a way round the lock. They can manage
    everyone else, other Config Admins included.
  - **Administrator** — everything, including the sending account and the
    branding.
- **Sees** — which stores' walks, scores, actions and email they get.

Because they are separate, a Vice President who needs to edit the checklists
is a Vice President with Config Admin rights: they keep their own stores on
Today and in their email, and get the whole of Admin as well. Either kind of
administrator also gets the leadership views (Dashboard, Activity), whatever
their job, but only for the stores they see.

A roster import sets roles and stores from the sheet and never changes anyone's
user rights. The break-glass recovery below is for an Administrator only.

## Changing someone's email, role, rights or stores

Admin → People → **Edit role & access** on anyone's row. It opens with their
email address, role, user rights and the stores, districts or regions they see
already ticked; change any of them and save. It applies on their next page —
nobody is signed out, because the app checks a person's role, rights and stores
on every request.

- **Nobody changes their own user rights.** Another administrator has to. An
  administrator who removes their own rights by mistake cannot undo it, and if
  they were the only one, the organization would have none left. Your own job
  title and stores you may change.
- **Rights do not decide which stores someone sees.** Admin reaches every
  store's checklists and schedules regardless; *Sees* decides whose walks,
  scores and email they get. Choose **Entire organization** for someone who
  should see everything.
- **Changing the role keeps the stores.** Promoting a general manager to
  operator leaves them on the store they run.
- **A closed store they hold is kept** even though closed stores are not listed,
  so it is theirs again if it reopens.
- **A new email address is their new sign-in.** Their password stays the same,
  and an address somebody else already uses is refused. Tell them, because
  they sign in with the new one from then on.
- **The roster wins on its next import.** A roster import finds people by email
  and replaces the stores of everyone it names, so a change made here to
  somebody on the roster lasts until the roster is imported again. Change the
  roster too — above all an email address, or the next import adds them again
  as a new person under the old one.

Every change is in the activity log under People & sign-ins
(`user.rights_changed`, `user.role_changed`, `user.email_changed`,
`user.access_changed`), saying
what it was before and after.

## What does not exist yet

There is no "forgot my password" email, because it needs a mail account
connected — see `EMAIL.md`. Once one is, this is the obvious next thing to
build, and it would replace step 3 of the admin reset above for everyone
except a locked-out administrator.
