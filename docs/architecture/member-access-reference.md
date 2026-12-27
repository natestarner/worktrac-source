# Member logins: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `member-access.md`. Change a rule there
first, then record the story here.


A household used to be one login. It is now three layers, and confusing any two of them is the
source of every bug this feature has produced:

| Layer | Table | What it is |
|---|---|---|
| **Credential** | `users` | An email + password. Belongs to a PERSON IN THE WORLD, not to a household. One email = one password = N households. |
| **Membership** | `account_memberships` | `(account_id, user_id, person_id, account_role)`. What a credential may do **in one household**. This is the authorization boundary. |
| **Profile** | `people` | A name you log workouts against. Exists with or without a login, and **outlives one**. |

`users` has no household column at all since V106 — see the note at the bottom for what leaving
it in place cost.

## Most of the rules live in other files. Do not duplicate them here.

This file is the map plus the handful of invariants that are genuinely cross-cutting. Everything
else belongs where it already is, next to the code it constrains:

| Question | File |
|---|---|
| Guards, permissions, `AccountAccess`, the 404/403 asymmetry, shared-resource ownership | `backend-core.md` |
| Invites, the enumeration oracle, the selection token, the async email pipeline | `registration-and-email.md` |
| The Plus pause, and why "a plan decides what a screen shows" needed a second sentence | `billing.md` |
| Outbox/app-state keying by `(account, login)`, the hand-over delete guard | `offline-internals.md` |
| `ReadOnlyWrap` precedence, the viewer's default person, persisted-state scoping | `frontend-core.md` |
| What the handbook promises members and owners | `user-facing-help.md` |
| The Tier-3 / durable split and the sanctioned divergences | `resilience.md` |

## The cross-cutting invariants

### ⚠️ A login is removable; a person and their training data are not

Revoking deletes an `account_memberships` row and **nothing else**. The person, their sessions,
their sets, their PRs and their routines all stay, and the owner keeps seeing every one of them.

This is not merely how it happens to work — it is what the UI promises in as many words
("their workouts stay in this household"), what the handbook promises, and what the privacy policy
promises. **Anything that makes revoke destructive breaks three documents at once**, and the
confirm dialog's own button was renamed away from "Delete" specifically so the word could not
imply otherwise.

The same holds for the Plus pause, one step weaker: it does not even remove the membership.

**Removing the person is the other way round: their login goes with them** (`PersonRemovalService`, 2026-12-27). V63 meant a
membership to survive its person, but nothing ever cleared its `person_id`, so removing anybody who could sign in failed with
a 503 on every try. Clearing it would leave a way into the household that no screen lists, since People has a row per person.
So the removal revokes first, the way Remove login does. The confirm says the login goes, and the email says the workouts
went too (`MembershipRevokedEvent.personRemoved`) instead of "your workouts stay". The accepted invitation and messages sent
to Huddle also pointed at the person; the first is deleted, the second kept without the name. `MembershipInviteTest` lists
every table whose key doesn't cascade.

**A login left with nowhere to go IS deleted (Duet loop 3, V157).** When revoke removes a login's
last membership and no unexpired invitation is waiting for its email, `LoginDeletionService` deletes
the `users` row itself: its email, password, Apple / Google links, AI connections and sign-up
records' address. Only the CREDENTIAL goes; the person and every workout stay exactly as above, and
their exercises and tags keep their rows with a creator stamp that now names nobody (V157 dropped
those two FKs; a dangling id reads as "added by nobody", and V67's null-stamp rule is unaffected).
- **Admins are never deleted** (`app.admin-emails`), and a login with an invitation still waiting is
  kept until it expires, when `RemovedLoginSweep` (nightly, 05:15 UTC) picks it up. The sweep is
  also what deleted the logins already orphaned before this shipped.
- **One switch**: `app.retention.delete-removed-logins` (default on). Off, revoke is
  membership-only as before.
- The remove confirm says so for every login ("If no other household has their login, we delete
  it"), and the revoke email tells the member when theirs was deleted (no "Sign in" button then).
- A household's deletion goes through the same `LoginDeletionService.delete` for its logins, which
  also fixed that deletion failing on a login that had sent a Contact Us message or run an import.

### The ladder has three rungs now, not two

`MANAGER` sits between owner and member: it sees every person and writes every person **except the
owner's own**, and owns nothing about the account — no billing, no deletion, no household settings,
no account-wide export, no removing people, no deciding who else holds the role. A family calls it a
**trusted member** (a second parent sharing the iPad); a trainer calls it an **assistant**. It is
deliberately **not** called `COACH`, because Team's OWNER is the one a club calls a coach. The owner
assigns it from Profile → People (the person's sheet). Full table and the reasoning: `.claude/rules/coaching.md`.

- ⚠️ **The client's `isMember` alone no longer means "not the owner".** Anything that was
  `isMember ? <the viewer's own identity> : <the owner's>` must be `isMember || isManager` —
  `ProfileTab` showed a trusted member the owner's name under "Account holder" until it was.

Two things about it belong here rather than there, because they are about member access generally:

- ⚠️ **`MANAGER` does not inherit new permissions the way `OWNER` does.** `OWNER_PERMISSIONS` is
  `EnumSet.allOf`; `MANAGER`'s is enumerated. Fail-closed and correct, but silent — when you add a
  `Permission`, decide in `PermissionMappingTest` whether a manager holds it.
- ⚠️ **The client's `isOwner` is `!isMember && !isManager`, never `=== 'OWNER'`.** It was `!isMember`
  until `MANAGER` existed, which silently made every assistant an owner in the client's eyes and
  offered them billing and account deletion the server refuses. The negative form is what keeps the
  fail-open contract for an unknown role. **A new non-owning role must be subtracted there in the
  commit that adds it.**

### ⚠️ An owner may invite, resend, revoke and unlock. An owner may NEVER set a password.

There is no `CHANGE_ANY_PASSWORD` permission, no admin path, and no support path. The member's
Profile page states this as a promise to them:

> {owner} owns this **{account}**. They can see your workouts and can remove your login.
> **They cannot see or set your password.**

⚠️ **Only the NOUN moves with the tier** — "owns this household" on a family account, "owns this
practice" on a trainer's, from `AccountVocab` (see `coaching.md`). The sentence about the password
does not vary by tier, by role or by plan, and a trainer must not be able to impersonate a client any
more than a parent may impersonate a teenager.

`PasswordChangeService` and the absence of any sibling to it are what make that true. **If a
control to set another person's password is ever added, that sentence changes in the same commit**
— and so does the handbook, the privacy policy, and the invitation email, all of which carry it.

**Unlock is the fourth lever, and it GRANTS NOTHING.** A lockout is a throttle on guessing, not
a credential, so clearing one cannot let the owner in as that member and cannot reveal anything
about their password. That asymmetry is exactly what makes unlock safe to hand an owner when
setting a password is not, and `MembershipInviteTest#unlockingDoesNotChangeOrRevealThePassword`
is what pins it. The member always had a self-service route (wait fifteen minutes, or reset
their own password); this exists because the OWNER is the support desk.

An owner who can set a member's password can impersonate that member. That is the whole argument,
and it is why forgot-password (which proves control of the mailbox) is the only reset path.

**⚠️ An invitation attaches a MEMBERSHIP. It never authenticates on its own.** The corollary of
the sentence above, and it was violated for a while: accepting handed an address that already had
a Huddle account a full 30-day session with no credential check, so an owner could cause a
reset-strength magic link into somebody's whole identity to be mailed to any address they typed.
An existing address now proves itself — its password, or a session already belonging to it — before
anything attaches. A brand-new address is unchanged: it is *setting* a password, and the emailed
token is the only credential it can have. Details and the pins: `registration-and-email.md`.

### ⚠️ Member logins are PAID-only, so EVERY test that mints one must set a paid plan first

Registration creates a **Free** subscription. A MEMBER in a Free household is `PAUSED_PLAN` and is
refused on every route but `GET /api/auth/me`, `GET /api/billing/subscription` and the export of its
own profile — correctly. So a
test that registers a household and then mints a member is testing the pause, whatever its name
says.

- **e2e:** done centrally in `addMemberLogin` (`e2e/tests/support/auth.ts`), so a new spec cannot
  forget. A spec driving the real invite flow instead must call `setBillingPlan(..., 'PLUS')` itself
  — inviting is refused on Free (409).
- **Backend:** `MembershipInviteTest`, `MemberPermissionsTest` and `ChangePasswordTest` each set
  `PLUS` in their setup. Seventeen e2e specs and twelve backend tests failed at once when the pause
  landed; every one of them was this.

### ⚠️ Revoking must never sign somebody out of their OTHER households

`token_version` is per-USER. Bumping it is the easy way to make a revocation take effect
immediately, and it would silently sign that person out of every unrelated household they belong
to. Use `accountAccessService.invalidate(userId, accountId)` — per membership.
`MembershipInviteTest#revokingHereDoesNotTouchTheirOtherHousehold` is what stands in the way.

The mirror of this: a plan change is per-HOUSEHOLD, so it uses `invalidateAccount`, not
`invalidateUser`. Picking the wrong axis fails quietly — the cache simply keeps answering the old
value until it expires.

### ⚠️ A control the server will refuse must not be offered

Three shipped bugs of exactly this shape, all caught late:

1. **Remove** appeared on the owner's own login row (`isSelf` was checked against a DTO that had no
   such field, so it was always true). The server's 409 was right; offering the button was not.
2. **Enable login** was offered on Free, producing an invitation whose successful path was a paused
   login. `MembershipInviteService.invite` closed the dangerous half (a `ConflictException` before
   anything is created — see its comment), but that alone left the CLIENT still offering
   Enable-login/Resend on Free and turning the refusal into a toast, which is this rule with the
   invitation removed but the doomed round trip still there.
3. A member's **exercise rename** succeeded on rows they created and 403'd on the rest, with
   nothing to tell them which — traded "always fails" for "unpredictable", which is worse to use.
   **Closed by `ExerciseDto.renamable`** (below); the client no longer guesses.
4. The same modal's **"Delete this exercise"** was offered to every member on every exercise,
   including ones they created — `DELETE_SHARED_RESOURCE` is owner-only and unconditional, and
   `ExerciseService.remove` consults no creator stamp, so it 403'd every time. This one needed no
   server field at all: `isMember` alone answers it. A control can be wrong without being subtle.
5. The same modal's **entry point** was live on somebody else's Log screen. Every write inside it
   is per-person (`PersonExerciseController`, `personScoped`), so all of it 403'd — while the
   favorite and session-note buttons either side of it were `ReadOnlyWrap`ped correctly. Fixed by
   wrapping **both** routes in (the `…` button and the pinned standing-note button, which opens
   the same modal). Note this is a *different question* from #3/#4 — see the table below.

The rule: if the client can know the answer, it must not render the control; if it genuinely
cannot, the refusal must **say why and what to do instead**, via `useGatedMutation`'s
`showServerMessage`.

### ⚠️ Rename was the worked example of "genuinely cannot know". It is not any more.

That sentence used to name exercise rename as the case the client could not decide, "because it
depends on who created a row behind an `{id}`". The server always knew; it simply never said. It
does now, and the two halves of the answer are handled differently **on purpose**:

| Half | Nature | Where it is answered |
|---|---|---|
| **Authorship** — is this row mine, or am I the owner? | Static. A creator stamp set once and never transferred | `ExerciseDto.createdByYou` / `.createdByName` |
| **In use** — has anybody ELSE logged against it since? | Dynamic; changes whenever a sibling logs a set | Folded into `ExerciseDto.renamable` |

`renamable` carries **both**, so the control is never offered when it would be refused — the same
contract `TagDto.deletable` has. One consequence has to be paid for deliberately: hiding the
control also hides the 409's `SharedResourceMessages.inUse` sentence, which is the best copy in
the feature because it offers a way forward. **`ConfigureExerciseModal` therefore carries that
remedy itself** ("…or add your own exercise instead"). If you ever make `renamable` authorship-only
again, that line has to go back to being the server's.

**The server's 403/409 still stand and must not be deleted.** The client fails OPEN on an absent
`renamable` (a DTO cached before the field existed — `resilience.md` axis D), so a stale row still
reaches the endpoint, and the refusal is what explains it. `ExerciseAttributionResolver` mirrors
`ExerciseService.update`'s three gates rather than sharing code with them; if the two ever drift,
the write is refused and the person sees the server's own message, which is the safe direction.

### Two ownership questions, and they take opposite treatments

Both are this rule; confusing them produces the wrong fix.

| Question | Example | Treatment | Why |
|---|---|---|---|
| **Who created this shared row?** | rename/delete an exercise | **Hide** | No member can *ever* rename somebody else's, so a greyed control "is noise that also invites 'why not?'" (`ProfileTab`) |
| **Whose training data am I on?** | the Customize entry point | **Disable** (`ReadOnlyWrap`) | You *could* do it — by switching to your own person. That is precisely what `ReadOnlyWrap` is for |

Do not extend `ReadOnlyWrap` to cover the first: it asks `canWritePerson(personId)`, which answers
`true` for a shared catalog row, and its message ("You can only change your own workouts") would be
a lie about one.

**#2's client half:** `PeopleSection` takes `plan` (`AccountDto.plan`, chrome only — same
fail-open-on-unknown as `PlusUpsell`/`PlanBadge`) and swaps Enable-login/Resend for a `Link` to
`/app/billing` reading **"Unlock with Plus"** whenever `plan === 'FREE'` — once above the list and
inside each person's sheet, never repeated on every row — reusing the header pill's own
`.plan-badge--upgrade` class rather than a new style. Not `OfflineDisabledWrap`ped — it is a
navigation, not a write, same as `PlanBadge`'s "Go Plus". "Unlock with Plus" is mutually
non-containing with the header badge's "Go Plus"/"Plus" (`frontend-core.md`), which sits in the same
DOM on this screen.

### Profile's People list is ONE list: people and their logins together

`components/profile/PeopleSection.jsx`. It replaced two sections, People (rename/remove) and Logins
(invite/trust/unlock/remove login), that listed the same people twice. Both were already shown to
exactly the same viewers (owner + trusted member), so merging changed no permission; every control
is still decided per control, in `permissionsFor`.

- **Each row says, without opening anything, how that person signs in and what they may do**: a
  detail line (`Signs in as …` / `Invite sent to …` / `No login`) and tags (You, Owner/Primary,
  Trusted, Invited, Locked). Everything that CHANGES is in that person's sheet. Don't move a fact
  back behind the sheet; that is what the merge was for.
- **The roster renders from `people` (the auth snapshot), never from `listLogins`.** The login
  read is live and fails offline; when it does, the rows lose only their login line and the intro
  says "Login details need a connection." The old Logins section rendered nothing on a failed read,
  which is fine for a feature section and wrong for the household's only roster.
- **⚠️ "Remove login" and "Remove {name}" now share a sheet.** They used to be in different sections
  precisely because one deletes nothing and the other deletes every session, set and routine the
  person has. What keeps them apart now is the sheet's separate blocks (Login vs Danger zone), the
  sentence beside each, and their confirms. Never shorten either label to bare "Remove".
- **The add button is "Add a person", not "+ Add person".** The person bar keeps that label and is
  on this same screen for 2+ people; ~20 specs click it by name and Playwright matches by substring.
  An optional email in `AddPersonModal` (`offerLogin`) turns the add into `addAndInviteLogin` — one
  request, same orphan-person reason as before.
- e2e drives it through `e2e/tests/support/peopleList.ts` (`openPersonSheet`, `signedInRows`,
  `personTag`), always scoped to `people-list` because the person bar repeats every name.

### The offline limit that has no fix, only honesty

An offline member's device cannot be revoked. On reconnect their token resolves to no membership,
the session tears down, and their queued writes can never land. There is no server-side mechanism
that recovers this — grace periods and drain-before-revoke were both considered and rejected
(unenforceable from the server, and one is a security hole).

So the revoke confirmation **says so before the owner acts**, and the handbook repeats it. Do not
"fix" this by silently dropping the warning; the honesty is the mitigation.

## ⚠️ An unmapped column is not a harmless column — the contract half of an expand/contract is a fix

`users.account_id` was unmapped in phase 2 (V65 made it nullable) and was meant to be dropped "a
release later" as V72. That number went to an unrelated migration and the drop was forgotten for
over two months, during which **its live FK to `accounts` made a household undeletable** whenever a
login created before phase 2 also belonged to another household: the deletion correctly kept that
login, and `DELETE FROM accounts` then hit `FK_users_account` — a 503 on every attempt
(`docs/incidents/2026-11-19-legacy-users-account-id-blocked-account-deletion.md`). V106 dropped it.

- **No test could see it**, because every login a test creates is post-phase-2 and carries NULL.
  Data only production holds is exactly where an "unread" column keeps biting.
  `AccountDeletionTest#deletingOneHouseholdKeepsALoginThatStillBelongsToAnother` reproduced it
  (503) only by writing the legacy value by hand.
- **When you unmap a column, the drop is part of the same piece of work** — write it down as a
  tracked follow-up with its gate (a production release without the read), not as a migration
  number reserved in a comment.
- **Never backfill memberships from a legacy column before dropping it.** A revoked login still
  carried its old `account_id`; recreating its membership would silently undo the revocation.
