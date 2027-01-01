# Coaching tiers: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `coaching.md`. Change a rule there
first, then record the story here.


Pro sells a trainer three things a family account does not need: **clients who cannot see each
other**, an **assistant** who can see all of them, and (later) a roster, programs and check-ins.
Team will sell a club the near-opposite — everyone visible, a leaderboard, approved results.

**Both are the same shape with different switch positions.** This file is what keeps that true, so
Team is an addition rather than a second retrofit.

## The role ladder

| Role | Sees | Writes | Account settings & billing |
|---|---|---|---|
| `OWNER` | everyone | everyone | yes |
| `MANAGER` | everyone | everyone **except the owner's own person** | **no** |
| `MEMBER` | self, or everyone — decided by `members_see_everyone` | self only | no |

- **A private client is not a new role.** It is `MEMBER` in an account with
  `members_see_everyone = false`, which is exercised code rather than a new branch.
- **The assistant is `MANAGER`, deliberately not `COACH`.** Team's OWNER is the one a club calls
  "coach", so that word has to stay free — `AccountVocab` is where it will be spent, as display
  vocabulary, not as a role name. Owner / Manager / Member also reads correctly for a practice, a
  club **and** a second parent on a family account, which no domain-specific ladder does.
- ⚠️ **`MANAGER` IS ASSIGNABLE (2026-11), on Plus AND Pro, and only by the owner.** An invitation
  still always creates a `MEMBER`; the owner then turns the role on for an ACTIVE login with
  `PUT /api/account/logins/{personId}/role` (`ASSIGN_ROLES`, `MembershipInviteService.setRole`),
  which the client shows as the **"Trusted"** toggle on a family account and **"Assistant"** on Pro
  (`managerLabel(vocab)`). Promoting needs `PlanFeature.MANAGER_ROLE` (409 otherwise); demoting
  never does. Pinned end to end by `TrustedLoginTest` and `e2e/tests/member-trusted.spec.ts`.
- ⚠️ **Three owner-only permissions came with making it assignable, and a manager holds none:**
  `WRITE_ACCOUNT_OWNER` (the owner's own person stays the owner's — enforced in
  `PersonService.requireWritablePerson` / `mayWrite`, the only place that may combine it with "is
  this the owner's person?"), `REMOVE_PEOPLE` (deleting a person's whole history, split off
  `MANAGE_PEOPLE`), and `ASSIGN_ROLES` (who is trusted, including removing a trusted login).
  `MembershipDto.ownerPersonId` carries the owner's person to non-owners so the client's
  `canWritePerson` shows that log read-only instead of offering doomed writes.
- **An assistant is NOT free.** Seats count people, and the owner's is the only one that doesn't
  spend one — an assistant with a training profile takes a client place like anybody else. The
  marketing, Terms and Help copy all said the opposite for a while; the gate never did. See
  `billing.md` for the one subtraction and the two places that must agree on it.
- ⚠️ **`MANAGER` does not inherit new permissions the way `OWNER` does.** `OWNER_PERMISSIONS` is
  `EnumSet.allOf`; `MANAGER`'s set is enumerated. That fails closed, which is the right direction,
  but it is silent — the symptom is "the assistant cannot do the new thing", with nothing throwing.
  **When you add a `Permission`, decide in `PermissionMappingTest` whether a manager holds it.**
- ⚠️ **`MANAGER` is excluded from `EXPORT_ACCOUNT_DATA` on purpose.** That permission was split off
  from per-person export precisely so "can see everyone" could not silently become "can walk out
  with the whole roster in one click" — an argument that applies with *more* force to an assistant
  than to a family member. A manager can still export any one client, which is what the job needs.

### The client's mirror of that ladder

`useAccountAccess` answers "what may this login do here?" and its `isOwner` is written as
**`!isMember && !isManager`**, never `=== 'OWNER'`. The negative form is what preserves the hook's
fail-open contract: an unknown role (a v1 snapshot, a still-booting render) must answer TRUE, or an
offline owner is told they may not manage their own household.

⚠️ It was `!isMember` until `MANAGER` existed, which silently made every assistant an owner in the
client's eyes and offered them billing and account deletion the server refuses. **Any role added
later is owner-shaped by default for that same reason, so a new non-owning role must be subtracted
there in the commit that adds it.**

## Member visibility

`accounts.members_see_everyone` (V66) shipped with no endpoint and no UI, so that Free and Plus were
forced to "everyone sees everyone" by construction rather than by a check somebody could flip.

| Tier | Default | Can change it? |
|---|---|---|
| Free / Plus | `true` | **No** — 409, and that is a promise to the family |
| Pro | `false` (private) | Yes, `OWNER` only |
| Team *(next)* | `true` | Yes |

- ⚠️ **Pro STARTS Private.** The column defaults to `1`, so `Subscription.setPlan` turns it off on
  the transition INTO a tier with `PRIVATE_MEMBERS` (every billing path goes through it). Only on
  the transition, so a trainer's chosen Shared survives renewals; a lapse and return lands on
  Private again. It never turns sharing ON. Before this, a new Pro account started Shared, against
  billing's "Clients can't see each other" (test pass 2026-12-05). Pinned by `MemberPermissionsTest.ProStartsPrivate`.
- **`PUT /api/account/member-visibility` is the ONLY way to turn sharing ON.** A profile-gated test-support route
  used to write the column directly; it was deleted rather than kept beside this one, because it
  skipped the plan gate and could therefore put a household into a state the product cannot reach.
  Two writers for one setting is the bug.
- **The plan gate lives in the SERVICE, not the controller**, because it answers **409** ("you
  could, on Pro") rather than **403** ("not you"), and an interceptor cannot tell those apart.
- **`MANAGE_HOUSEHOLD`, so not a `MANAGER`.** Whether the clients can see each other is a promise
  the account made to the people in it, and it belongs to whoever made it.
- ⚠️ **A downgrade does NOT restore `true`.** Flipping visibility back on when Pro lapses would
  expose every client's training to every other client as a side effect of a billing lapse. The
  logins pause (`MembershipStatus.PAUSED_PLAN`); the setting waits.

## ⚠️ The exercise catalogue is the one place the privacy claim can be quietly false

`exercises` and `tags` are **account**-scoped, not person-scoped. So hiding a sibling's sessions
says nothing about the exercise NAMES they created — a client entering *"Rehab — post-op shoulder"*
had it surface in every other client's picker, which is a medical disclosure the account promised
not to make.

- **Filter the READ; never refuse the write.** `CREATE_SHARED_RESOURCE` stays granted to every
  member regardless of visibility, because creating an exercise is a durable offline write and a
  403 on one of those is **terminal** — it would discard the create *and* every set queued behind
  its temp id.
- **Scope the dedup lookup identically.** `ExerciseService.add` resolves an existing row before
  creating; against the account-wide set it can return a row the caller cannot see, and the client
  is told they created something that never appears.
- `seesWholeCatalogue(access)` is `membersSeeEveryone || has(VIEW_OTHER_PEOPLE)` — one predicate, so
  a role added later is covered without a second place branching on roles.
- **Filtering the LIST is not enough: every route that takes an exercise id applies the same rule**
  (`ExerciseVisibility`, `backend-core.md`), or a client could read a sibling's exercise name, and
  who made it, by guessing ids (Duet loop 3, P1). Outside the rule is a 404, never a 403. "Added by"
  names only staff and yourself to a private client.
- **Any new account-scoped collection must answer this question before it ships.** Ask: *can a
  private client's own text reach a sibling through this?*
- **Whoever can see a routine or an exercise sees its tags, and a private client is offered no others**
  (Nate, 2026-12-27). `TagService.list` uses `findVisibleToMember` when the login doesn't see everyone: the
  tags they made, the ones on their own exercises and on the routines in their list, and Huddle's workout
  types. A trainer's tag shows once it is on something of theirs, and goes when it comes off.
  - `getOrCreate` stays account-wide (names are unique per account) and never refuses, so typing a name
    that is in use works like any other.
  - A client's App settings > Tags has no box for a new one: a tag is made on the exercise or routine.
  - Copy to still carries only the workout types to a private client (`RoutineTags.copyWithin`). A trainer
    adds others on the client's own copy. The screens where a trainer adds tags say who sees them
    (`utils/tagWords.js`).
- Pinned by `pro-private-clients.spec.ts` and `MemberPermissionsTest`. Note the person-switcher test
  stays green with the catalogue wide open — **the catalogue needs its own coverage** and cannot be
  assumed covered by person-level privacy.

## Vocabulary

`AccountVocab.forPlan` is the only place a tier becomes a NOUN, carried on `AccountDto.vocab` and
read by `frontend/src/utils/accountVocab.js`.

| Plan | account | owner | member | manager | group |
|---|---|---|---|---|---|
| Free / Plus | household | household owner | family member | trusted member | family |
| **Pro** | **practice** | **trainer** | **client** | **assistant** | **group** |
| Team *(next)* | team | coach | athlete | assistant coach | *(undecided)* |

- `group` is a modifier, not a person: what a routine shared with everyone is called ("Family" switch
  and tag; "Group" on Pro, Nate Dec 13: a trainer's clients are not a family).
- **It is presentation, never authority.** Tiers become capability in `BillingPlan.features()` and
  roles become authority in `AccountRole.permissions()`. `AccountVocabTest` asserts the record can
  hold nothing but `String`s, specifically so it cannot grow into a third answer to "what may they
  do".
- **Derived server-side** so it survives a cold offline boot in the auth snapshot and the email
  templates can share the same map.
- **Absence falls back to the family nouns, per key.** A snapshot written before `vocab` existed is
  the normal case for the first load after a deploy.
- `forPlan` is an exhaustive switch with **no default**, so adding `TEAM` fails the build until
  somebody maps it. A default would silently call a sports team a household.

## Check-ins — one table, two uses, and the naming is the risk

`check_ins` is a dated entry about a PERSON (not a set, not an exercise). One column tells the two
uses apart:

| `visible_to_person` | What it is | Who reads it |
|---|---|---|
| `0` | a manager's private observation | staff only |
| `1` | a check-in the person can see, including every one they wrote | the person, staff, and anyone who can view them |

- ⚠️ **"Staff" means `WRITE_OTHER_PEOPLE`, never `VIEW_OTHER_PEOPLE`.** The names look
  interchangeable and are not: on a family account with visibility ON, **every MEMBER holds
  `VIEW_OTHER_PEOPLE`**, so gating on it would show a teenager whatever their parent wrote
  privately about their sibling. Only OWNER and MANAGER hold `WRITE_OTHER_PEOPLE`.
- **The filter lives in ONE repository query** (`findVisibleTo(personId, includePrivate)`), taking
  the answer as a parameter. There is deliberately **no "find all for person" method** for a new
  call site to reach for — the choice between two methods is the dangerous part.
- **A person can never make an entry invisible to themselves.** Meaningless, and it would create a
  place in the app their trainer can read but they cannot un-write. Forced, not refused: this is a
  durable write and a 4xx would discard it.
- **An empty entry (no weight, no note) is a 400, refused in the service.** Left to
  `CK_check_ins_has_content` it would be a 500 — which `shouldRetryWrite` treats as transient, so
  a durable write of nothing would retry forever and **wedge the single serial outbox scope** behind
  it. Discarding an entry that records nothing loses nothing.
- **Deleting somebody else's entry answers 404, not 403.** Being refused *differently* would tell a
  client that a private entry about them exists.
- **The account-menu ENTRY POINT is Pro-only (`PlanFeature.CHECK_INS`); the route and
  `CheckInController` are not gated by plan at all.** Same ENTRY-POINT-ONLY shape as `ROSTER`
  above: Free and Plus households used to see a "Check-ins" menu item that made sense only once
  this is a coaching workflow rather than one family member's private habit tracker, and hiding it
  is a discovery decision, not an access one. Shown to **every role** the plan is granted to,
  including the OWNER — a trainer tracking their own bodyweight is the same feature turned on
  themselves, not a different one, so this must not also become a role gate.

### ⚠️ This is the THIRD note concept. Keep the labels mutually non-containing.

Two already exist and the person can see both:

| Concept | Table | Its label |
|---|---|---|
| a standing note on one exercise | `person_exercise.note` (V35) | "standing note" |
| a note for one workout | `session_exercise_notes` (V36) | "Note for this session" |
| **a dated entry about a person** | **`check_ins` (V78)** | **"Check-ins"** |
| a shared note on one step of a routine (phase 3) | `routine_exercises.note` (V143) | "Step note" |

Neither of the first two is about a person and neither is ever private. **The check-in surface never
uses the word "note" as a label** — Playwright matches accessible names as a case-insensitive
substring and "Notes" already exists on the same screens, so a "Private note" control would break
unrelated specs and read as a fourth concept. Visibility is a property of a check-in, not a
different kind of thing.

## Reminders (2026-12-23)

Two messages a trainer can send between sessions, both Pro (`PlanFeature.CLIENT_REMINDERS`): a reminder to
train, from the bell on the roster, and "you have a new routine", from **Let them know** on Copy to and on starting a program for a client.
`reminder/ClientReminderService` decides, `ClientReminderDelivery` sends through the outbox.

- **A push, else an email, never both.** The routine invitation already worked that way, so its sending moved
  into `push/PushDelivery` and both use it. Clients aren't asked for push permission here: iOS has one
  notification permission, and a client is asked at their first rest timer.
- **⚠️ The limit is per client.** It protects the person receiving, so the trainer and an assistant share it.
  A reminder every 20 hours, not 24, or a trainer who sends one each morning is refused for being ten
  minutes earlier than yesterday. "New routine" once an hour, because building a program is several copies
  in a row.
- **Remembered on the membership (V174, approved by Nate 2026-12-23)**: `last_reminder_at`,
  `last_routine_notice_at` and `trainer_messages_off`. The first build kept the limit in memory, so a
  restart forgot it. One conditional UPDATE claims a turn, so two sends at once can't both win, and it rolls
  back with a failed copy. On the membership, not the person or user: someone with two trainers can silence
  one.
- **The client's off switch** is App settings, Trainer reminders, linked from both emails. It covers both
  messages, and only that login can set it. The trainer is told it's off (a crossed-out bell), because a
  reminder that silently goes nowhere is worse than a refusal.
- **The roster says "Reminded 2 days ago"**, to staff only: on a Shared practice clients read the roster too.
- **"Let them know" never fails a copy.** No login, switched off, over the limit or on the wrong plan: the copy still lands
  and nobody is told. A request without `letThemKnow` (an older app) tells nobody, since its trainer was
  never shown the choice.
- **The roster asks first.** The bell opens a preview, because it reaches another person, can't be taken
  back, and sits in a list people scroll with a thumb.
- **No typed words.** A free-text nudge is messaging: replies, reporting and moderation come with it.
- Online-only: a reminder queued offline would arrive after the moment it was about.

Pinned by `ClientReminderTest`, `RemindClientModal.test.jsx`, `CopyRoutineModal.test.jsx` and
`e2e/tests/pro-reminders.spec.ts`.

## The promises that do not move

- **The password promise is verbatim on every surface** — *"They cannot see or set your password."*
  Only the surrounding NOUN changes with the tier ("owns this household" / "owns this practice").
  There is no `CHANGE_ANY_PASSWORD`; a trainer must not be able to impersonate a client any more
  than a parent may impersonate a teenager. Same sentence in the Profile, the invite email, the
  handbook and the privacy policy — see `member-access.md`.
- **Export is free on every tier and must stay so.** It is what makes "your data lives in your
  trainer's account" acceptable rather than lock-in. Import remains Plus-gated, so the honest round
  trip is *export free → import needs a paid plan*. **Never write copy promising a client can
  "take it with them"** — that implies a free landing spot which does not exist.
- **Revoking a login is not destructive** to training data (a login left in no household is
  deleted; the person and workouts never are: `member-access.md`), and deleting the trainer's account deletes the clients'
  data. Under Pro that is *other people's* data, so the confirm names the client count.

## What Team still needs

Verified as unblocked, not built. Each is a pure addition:

| Team needs | Reuses |
|---|---|
| `BillingPlan.TEAM` + its `features()` row | the tier map |
| visibility default `true` + the toggle | the setting above, unchanged |
| "assistant coach" | `MANAGER`, displayed through `AccountVocab` |
| the squad view | the roster |
| group assignment | program templates |
| athlete count | the seat machinery |
| `/for-teams` | the audience-page shape |

**The only genuinely new mechanism Team needs is result approval** — a `verified_by_user_id` on
whatever feeds the leaderboard. Nothing in the Pro build may foreclose it.

### Adding TEAM: what will stop you, and that is by design

Verified by actually adding the constant and compiling, not by reading the code. **Two files refuse
to build until somebody decides**, in this order:

1. `BillingPlan.features()` — what Team grants.
2. `AccountVocab.forPlan()` — what a club calls its people (`team` / `coach` / `athlete` /
   `assistant coach`).

Both are exhaustive switches with **no default**, which is the whole point: a default would silently
hand a sports team the word household and an empty feature set, and the failure would surface as a
screenshot in a bug report rather than at build time. **Do not add a default to either.**

On the client there is no compiler, so the equivalent is a test: `planCopy.test.js` asserts
`Object.keys(PLANS)` matches `Object.keys(PLAN_FEATURES)`, so adding a tier to one and not the
other goes red. `PLAN_ORDER` deliberately names only tiers somebody can actually buy.

Everything else is additive: the visibility toggle, `MANAGER`, the roster, programs, check-ins and
the seat machinery all take Team without modification.
