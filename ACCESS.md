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

## Two kinds of administrator

- **Administrator** — everything, including **Admin → Email**.
- **Config Admin** — everything in Admin except Email: stores, checklists,
  schedules, close rating, sub specs, people and branding. The Email tab shows
  a padlock, and a checklist's *Email this audit* list is read-only. They also
  cannot make anyone an Administrator, or change an Administrator's role,
  stores or password, or deactivate one — any of those would be a way round
  the lock. They can manage everyone else, other Config Admins included.

Both see every store by holding the role, and a roster import never demotes
either. The break-glass recovery below is for an Administrator only.

## Changing someone's role or stores

Admin → People → **Edit role & access** on anyone's row. It opens with their
role and the stores, districts or regions they see already ticked; change
either and save. It applies on their next page — nobody is signed out, because
the app checks a person's role and stores on every request.

- **Nobody changes their own role.** Another administrator has to. An
  administrator who demotes themselves by mistake cannot undo it, and if they
  were the only one, the organization would have none left.
- **An administrator always sees every store** — a Config Admin too — so
  choosing either role hides the store list.
- **Changing the role keeps the stores.** Promoting a general manager to
  operator leaves them on the store they run.
- **A closed store they hold is kept** even though closed stores are not listed,
  so it is theirs again if it reopens.
- **The roster wins on its next import.** A roster import replaces the stores of
  everyone it names, so a change made here to somebody on the roster lasts
  until the roster is imported again. Change the roster too.

Every change is in the activity log under People & sign-ins
(`user.role_changed`, `user.access_changed`), saying what it was before and
after.

## What does not exist yet

There is no "forgot my password" email, because it needs a mail account
connected — see `EMAIL.md`. Once one is, this is the obvious next thing to
build, and it would replace step 3 of the admin reset above for everyone
except a locked-out administrator.
