# Changing a login's email

A signed-in person can change the email their login signs in with: Profile → Email → **Change**.
Every role can do it for their own login (`CHANGE_OWN_EMAIL`), and nobody can do it for anyone
else's, for the same reason nobody can set anyone else's password (`member-access.md`). The
invariants are in `.claude/rules/registration-and-email.md`, "Changing a login's email".

## The flow

1. **Start** (`POST /api/user/email/change`): the new address plus proof it's you, the current
   password or, for a login with no password, a fresh Apple / Google sign-in. Huddle mails a 6-digit
   code to the new address. Nothing about the login changes yet. Starting again replaces an older
   request; `GET` returns the one waiting, so the dialog picks it up after a trip to the mail app.
2. **Confirm** (`POST .../confirm`): the code. Under the user's row lock the address is checked
   again (nobody took it meanwhile, the login's email is still the one the request started from),
   then the email moves, `token_version` is bumped and a replacement session comes back. Every other
   device and AI connection signs in again with the new address.
3. **Both addresses are told.** The new one: "this is now your Huddle email". The old one: what
   changed, to what (masked, `n•••@domain`), when, and a button, **This wasn't me: secure my
   account**.

Codes follow the password-reset pattern: BCrypt'd, 15 minutes, 5 tries, a 60-second resend
cooldown and 5 resends per 15 minutes, plus a per-login hourly cap on starts and the global email
cap.

## Why an undo link, and not an admin action or "contact support"

The usual way a login is lost this way is a stolen password: whoever changed the email can now sign
in, reset the password and receive every notice. The real owner holds exactly one thing they still
control, the old mailbox, so the remedy has to work from there without a password. This is what
Google, Apple and most banks do ("If this wasn't you, secure your account").

An admin action was the first plan. It was dropped (2026-12-17) because it needs a human in the
loop on the worst day of somebody's account, and it leaves the attacker in control until that human
acts.

The link (7 days) puts the old address back, sets a new password, removes Apple / Google sign-ins
connected since the change (one the attacker may have added to keep a way in), signs out every
device and AI app, and retires every other link on the login (so a second change the attacker
chained cannot be used to take it back). It signs nobody in. Its use is audited and always emails
the admins (`EMAIL_CHANGE_SECURED`). Past the 7 days, the notice tells the reader to write to
support.

## What else follows the address

- **Stripe.** Each household the login owns with a Stripe customer has the customer's email
  updated, through the outbox (`StripeCustomerEmailSync`), and only while it still equals the old
  address. Receipts then go where the person now reads mail.
- **Not the App Store.** An Apple subscription belongs to the Apple ID, not to the Huddle address.
- **Admin access follows the address**, because `ADMIN_EMAILS` is a list of addresses. Moving off one
  ends admin access (the dialog warns an admin); a non-admin cannot move onto one (the same "already
  used" refusal as any taken address).
- **Pending sign-ups and reset codes** for either address are deleted at confirm and when securing,
  so an old code cannot act on an address that has just moved.

## Resilience

Both screens are online-only, with no queueing (`resilience.md`'s register): confirming mints a
session, and the secure page needs a live check of its link. The secure page says "Couldn't reach
Huddle" for a check that never reached the server and only calls the link dead on a definitive
refusal.
