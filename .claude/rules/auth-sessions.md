---
paths:
  - "backend/src/main/java/com/worktrac/backend/user/**"
  - "backend/src/main/java/com/worktrac/backend/security/**"
  - "backend/src/main/java/com/worktrac/backend/membership/**"
  - "backend/src/main/java/com/worktrac/backend/identity/**"
---

# Tokens, sign-in shapes and invites

Each rule's full story and tests are in `docs/architecture/registration-reference.md`, from "JWT role
claim" to "The selection token": **read that section before changing what a rule protects.**

## Tokens

- **`TokenAuthenticator` is the ONLY definition of "valid right now"** (signature, expiry, `tv`,
  membership). `JwtService.parseToken` and `parseSelectionToken` stay **package-private**, with no
  public wrapper: that is the enforcement.
- **Missing claims mean the ordinary case, never the strict one**: no role is `USER`, no `tv` is 0, no
  `scp` is a full session. Inverting one signs everyone out at deploy (or makes everyone an admin).
- **The selection token** (`scp: "select"`, no `accountId`, 5 minutes) buys only
  `POST /api/auth/session`. `parseToken` must refuse ANY `scp` explicitly. `SelectionPrincipal` shares
  no supertype with `AccountPrincipal`. The client never stores it.

## Login has two response shapes

- One membership: a session, unchanged. Two or more: `token: null`, `households[]` and a
  `selectionToken`. Clients branch on `token == null`. Zero memberships is a 401.
- **`POST /api/auth/session`** finishes a login and switches household. It checks `tv`, then the token's
  own membership, THEN the requested household, where not yours is a **404**.
  `AuthService.startSession` re-checks `tv` on purpose.

## Invites

- **⚠️ The owner must not learn whether an address already uses Huddle**: both paths need acceptance and
  return identical `INVITED` rows. No fourth login state; an expired invite reads `NONE`.
- **⚠️ The emailed token proves the LINK, never the person.** An address with a login proves itself by
  password (`verifyCredentials`, same limits and lockout) or an existing session for that same address
  (`CurrentUser.optional()`). A missing password costs no attempt.
- **Accept never changes an existing user's password**, and survives the address having registered its
  own household first.
- `invite/preview` is token-gated and runs the same checks.
- **No invite route ever answers 401**: 403, or 423 when locked, in ONE sentence for every failure. A 401
  would sign a signed-in person out.
- `requireValidInvite` needs `noRollbackFor`, or the attempt ceiling never counts; check it before
  BCrypt.
- Accept calls `accountAccessService.invalidate` and shares `sessionOrPicker` with login.
- A resend mints a NEW token and resets the ceiling. The raw token exists only on the event, so a failed
  email means re-issuing.
- The link carries an id AND a token.
- `membership_invites` has NO ACTION keys to accounts, people and users: clear invites first and null
  `invited_by_user_id`.
