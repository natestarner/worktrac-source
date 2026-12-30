---
paths:
  - "backend/src/main/java/com/worktrac/backend/membership/**"
  - "backend/src/main/java/com/worktrac/backend/user/**"
  - "backend/src/main/java/com/worktrac/backend/person/**"
  - "backend/src/main/java/com/worktrac/backend/account/**"
  - "frontend/src/context/AuthContext.jsx"
  - "frontend/src/hooks/useAccountAccess.js"
  - "frontend/src/components/profile/**"
  - "frontend/src/components/shared/ReadOnlyWrap.jsx"
  - "frontend/src/components/shared/PausedLoginScreen.jsx"
  - "e2e/tests/member-*.spec.ts"
---

# Member logins: the three-layer model

Each rule's full story and tests are under the same heading in
`docs/architecture/member-access-reference.md`: **read that section before changing what a rule
protects.**

| Layer | Table | What it is |
|---|---|---|
| **Credential** | `users` | An email + password. Belongs to a person in the world: one email, N households |
| **Membership** | `account_memberships` | What a credential may do in ONE household. The authorization boundary |
| **Profile** | `people` | A name workouts are logged against. Exists without a login and **outlives one** |

| Question | File |
|---|---|
| Guards, permissions, 404 or 403 | `backend-core.md` |
| Shared exercise and tag ownership | `backend-access.md` |
| Invites and tokens / the email pipeline | `auth-sessions.md` / `registration-and-email.md` |
| Roles and client privacy | `coaching.md` |
| The Plus pause | `billing.md` |
| Outbox keying by (account, login) | `offline-internals.md` |
| `ReadOnlyWrap`, the default person | `frontend-core.md` |

## ⚠️ A login is removable; a person and their training are not

- **Removing a PERSON takes their login too** (`PersonRemovalService`), and the confirm and the email say so. A new
  table that points at `people` without a cascade is cleared there, or removal fails with a 503.
- Revoking deletes the membership only. The UI, handbook and privacy policy all promise it.
- **A login left in no household, with no invitation waiting, IS deleted** (`LoginDeletionService`): the
  credential only. Admins never are. `RemovedLoginSweep` catches the rest;
  `app.retention.delete-removed-logins` is the switch. The confirm and the email both say so.
- **Never bump `token_version` to revoke**: it signs the person out of their OTHER households. Use
  `accountAccessService.invalidate(userId, accountId)`; for a plan change, `invalidateAccount`.
- An offline member's device can't be revoked and its queued writes are lost. The confirm says so: keep
  that warning.

## Roles

- `MANAGER` ("trusted member" / "assistant") sees everyone, writes everyone except the owner, and owns
  nothing about the account.
- **A new `Permission` doesn't reach `MANAGER` by itself**: decide in `PermissionMappingTest`.
- **The client's `isOwner` is `!isMember && !isManager`**, never `=== 'OWNER'`, so an unknown role fails
  open. Subtract any new non-owning role there. "The viewer's own identity" is `isMember || isManager`.

## ⚠️ An owner may invite, resend, revoke and unlock, but NEVER set a password

*"They cannot see or set your password."* No permission, admin or support path may exist. Only the noun
around that sentence changes by tier. Adding such a control changes the Profile page, handbook, privacy
policy and invite email together. Unlock grants nothing, which is why it is safe. **An invitation
attaches a membership and never authenticates on its own.**

## ⚠️ Member logins are PAID-only, so tests set a paid plan first

A MEMBER in a Free household is `PAUSED_PLAN`. e2e: `addMemberLogin` does it; a spec driving the real
invite calls `setBillingPlan(..., 'PLUS')`. Backend tests set `PLUS` in setup.

## ⚠️ Never offer a control the server will refuse

If the client can know, don't render it. If it can't, the refusal says why and what to do
(`showServerMessage`).

| Question | Treatment |
|---|---|
| Who created this shared row? (rename, delete) | **Hide** |
| Whose training am I looking at? (Customize) | **Disable** with `ReadOnlyWrap`, on every way in |

- `ExerciseDto.renamable` carries authorship AND in-use. The client fails open without it, so **the
  server's 403 and 409 stay**. `ConfigureExerciseModal` carries the "add your own instead" remedy.
- On Free, `PlusLock` stands in for Enable login, Resend and the add sheet's Email, and a paused login says "Login
  paused", never "Signs in as".

## Profile's People list

- One list (`PeopleSection.jsx`): each row says how the person signs in and what they may do; changes
  live in their sheet.
- **It renders from `people`, never from `listLogins`**, which fails offline.
- "Remove login" and "Remove {name}" stay apart and are never shortened to "Remove". The add button is
  "Add a person". e2e uses `support/peopleList.ts`.

## ⚠️ An unmapped column is not harmless

Dropping it is part of the same work, as a tracked follow-up
(`docs/incidents/2026-11-19-legacy-users-account-id-blocked-account-deletion.md`). Never backfill
memberships from a legacy column: that undoes revocations.
