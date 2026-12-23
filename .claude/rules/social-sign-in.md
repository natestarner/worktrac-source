---
paths:
  - "backend/src/main/java/com/worktrac/backend/identity/**"
  - "backend/src/main/java/com/worktrac/backend/user/AuthService.java"
  - "backend/src/main/java/com/worktrac/backend/user/PasswordChangeService.java"
  - "backend/src/main/java/com/worktrac/backend/user/RegistrationService.java"
  - "backend/src/main/java/com/worktrac/backend/user/User.java"
  - "backend/src/main/java/com/worktrac/backend/account/AccountDeletionService.java"
  - "backend/src/test/java/com/worktrac/backend/identity/**"
  - "frontend/src/components/auth/SocialSignIn.jsx"
  - "frontend/src/components/auth/SigningInOverlay.jsx"
  - "frontend/src/components/auth/useSigningIn.js"
  - "frontend/src/routes/ConfirmEmailPage.jsx"
  - "frontend/src/components/auth/ProviderButtons.jsx"
  - "frontend/src/components/profile/SignInMethodsSection.jsx"
  - "frontend/src/lib/native/socialSignIn.js"
  - "frontend/src/lib/lastSignInMethod.js"
  - "frontend/src/routes/LoginPage.jsx"
  - "frontend/src/routes/RegisterPage.jsx"
  - "frontend/src/routes/JoinPage.jsx"
---

# Sign in with Apple / Google: the invariants

Each rule's full story and tests are under the same heading in
`docs/architecture/social-sign-in-reference.md`: **read that section before changing what a rule
protects.** Every one is pinned by a test verified red. Design: `docs/architecture/social-sign-in.md`.

## Identity and tokens

- **⚠️ Match by `(provider, subject)`, never by email.** An unlinked identity whose email has a login is
  refused and nothing is linked: linking by email is account takeover.
- Signature and JWKS work is `NimbusJwtDecoder`'s. Keep `setAllowEmptyExpiryClaim(false)`, this
  environment's audiences only (blank ids dropped), the nonce as lower-case hex SHA-256 of the raw value,
  `iat` within `maxTokenAge`, and the injected `Clock`.
- Keys that can't be fetched are a **503**, never a bad token.

| Case | Answer |
|---|---|
| Bad token on `/api/auth/oauth/{provider}` (no session) | 401, naming no check |
| Bad token on `/api/user/sign-in-methods/**` (session) | **403, never 401** |
| Unknown, unconfigured or disabled provider | the same 404 |
| A name is needed | 409 `SIGN_UP_REQUIRED` |

## Logins with no password (`password_hash` NULL)

- `verifyCredentials` treats it exactly like a wrong password, **BCrypt work included** (`DUMMY_HASH`).
- Check `user.hasPassword()` before any `matches`. Such a login gets 403 `NO_PASSWORD`, costing no
  attempt.
- The last way in can't be removed (409).

## Who, and what follows

- **Admin logins never use a provider.** Every route acts on `currentUser.userId()` only.
- Connect and disconnect email the login, on success only (`registration-and-email.md`).
- **Disconnecting bumps `token_version`** and returns a replacement session.
- The test provider is `@Profile({"local","lower"})` AND needs the test-support key.

## Re-confirmation and deletion

- `ReconfirmationService.require` is the only "prove it's you" without a password, and the identity must
  be linked to THIS login. It needs the provider configured, not enabled.
- A provider never overwrites an existing password (409).
- Deletion checks a sent re-confirmation FIRST. **Apple revocation runs before anything is deleted, and
  its failure is a 503 that deletes nothing**; the code must return the linked subject.
- Bulk-delete identities before the user row; the cascade alone fails the flush.
- Apple's notifications disconnect the identity and bump `token_version`, never touching the household.

## ⚠️ The "Signing you in" overlay must never trap anyone

One component and one hook (`SigningInOverlay.jsx`, `useSigningIn.js`) for all three screens. Never a
second overlay.

- It is `busy` and nothing else, cleared in a `finally`, and shown at least 500ms.
- **"Start over" after 60s depends on nothing finishing**, and never waits for the minimum.
- A superseded attempt touches nothing, except that a late SUCCESS still enters the app.
- `onToken` never returns the attempt to `ProviderButtons`. Portalled to `<body>`.

## Buttons and screens

- One matched set: white outlined pills. On the web Apple matches Google's box (44px, at most 400px
  wide); in the app both are `btn-lg`.
- **Profile's card is one row per provider from 720px** (`ProviderButtons`' `describe`): name and state
  left, button right in 300px. On a phone the buttons stack, words hidden.
- **The Terms line sits under the name step's Create button**, and exactly one is on screen.
- Failures go through `signInFailure(provider, code)`: plain words, the code small underneath. A cancel
  says nothing.
- **"You last signed in with …"** is a caption UNDER the button and `aria-describedby`, never a badge or
  part of its name. It stores method names only, per device, and survives logout.
  `rememberSignInMethod` reads the list BEFORE moving the last-used key.
- Forgot password and the name step ("Already have a household?") use that list. Sign up leaves out the
  general version.
- **The reset-code screen's Apple / Google hint shows to everyone**, never depending on the email typed.
- No "trust this device" question and no warning on the other provider's tap, both on purpose.
