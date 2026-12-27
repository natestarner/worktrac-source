---
paths:
  - "backend/src/main/java/com/worktrac/backend/aiconnect/**"
  - "backend/src/main/java/com/worktrac/backend/ratelimit/AiConnectRateLimiter.java"
  - "backend/src/main/resources/db/migration/V12[1-6]__*ai*"
  - "frontend/src/routes/ConnectPage.jsx"
  - "frontend/src/components/settings/AiConnectionsSection.jsx"
  - "frontend/src/components/shared/AiAppLogo.jsx"
  - "frontend/src/api/aiConnect.js"
  - "frontend/src/lib/afterSignIn.js"
  - "e2e/tests/ai-connector.spec.ts"
  - "backend/src/main/resources/help/**"
  - "frontend/src/components/help/helpExport.test.jsx"
---

# The AI connector (Claude, ChatGPT and Grok over MCP)

Full narrative and the reasoning: `docs/architecture/ai-connector.md`.

- **Nothing is kept in a server session or in one replica's memory that a later request needs.**
  The authorize request, codes, refresh tokens and connections are rows; each state change is ONE
  atomic `UPDATE … WHERE still-unused … OUTPUT` (`AiConnectStore`). Never add a read-then-write in
  Java for a code or refresh token: two replicas would both accept it.
- **A token is never trusted on its own.** `AiCallerFilter` re-reads the connection row and
  re-resolves `AccountAccess` on EVERY /mcp call. Caching either would let Disconnect, a removed
  login or a password change lag behind on other replicas. `AiConnectFlowTest`'s Disconnect, revoke
  and code-replay tests fail if the connection check goes (verified red).
- **The two token kinds never meet.** /mcp has its own filter chain at `@Order(1)` accepting only
  ES256 `at+jwt` tokens from `AiTokenSigner`; the app's `JwtAuthenticationFilter` never runs there,
  and AI tokens fail the app's HS256 check. Don't add the Boot resource-server STARTER (it would put
  a bearer filter on every route) and don't share a key between them.
- **Who can be shared is `AiSharing`, asked per call: exactly the people the login can log for**
  (`PersonService.mayWrite`), narrowed to yourself without `PlanFeature.AI_HOUSEHOLD_SHARING` (Pro,
  v1). Never cache it in the connection: the grant table is necessary, not sufficient.
  `aMemberLoginCanShareOnlyThemselves` fails if the rule goes (verified red).
- **Whoever connects confirms "I'm 18 or older", and the SERVER refuses without it**
  (`AiOAuthService.approve`), for every app and role. The Claude directory appeal, terms and privacy
  policy say so. `connectingNeedsTheEighteenOrOlderConfirmationAndTheRequestSurvivesWithoutIt`.
- **Registration refuses any callback that is not a named app's (Claude, ChatGPT, Grok) or
  loopback** (`AiClientRegistry`). That one rule IS "named apps only". Adding an app is a product
  decision made one app at a time with its exact published callback, a `Kind`, a mark and copy
  (`docs/architecture/ai-connector.md`, "Adding an AI app"); accepting any https callback would need
  the consent page's "unverified" label. Never match a callback by prefix or host:
  `grokRegistersWithItsExactCallbackAndIsNamedGrok` refuses the near misses.
- **Refusals inside tools are tool results (`isError`), never HTTP errors**, and carry no upgrade
  pitch (ChatGPT forbids it). A lapsed plan PAUSES (`AiToolGuard.NO_PLAN`), never revokes.
- **Every tool is read-only and closed-world, and its annotations say so** (`readOnlyHint` true,
  `destructiveHint` false, `openWorldHint` false). Both directories check they match behaviour.
- **Tool names and inputs are a public contract** once listed: add, never rename or remove.
- **A tool's description says what it returns, never what the model should do.** No "start here",
  no "use X instead", no other tool's name: Anthropic's directory review reads those as prompt
  injection. Steering ("call get_household first", "check get_help") belongs in the server's
  `instructions` in `application.yml`, which exist for it. Input descriptions may name the tool an
  id comes from. `HuddleMcpToolDescriptionsTest` guards both this and the annotations above.
- **Tools read through the app's services with the caller's `AccountAccess`**, never a repository
  directly with a bare person id, so every existing guard (visibility, coach-only check-ins, the
  Free window) applies. Free text goes back in labelled, capped fields.
- **No SQL is built from tool arguments.** `AiStatsQuery` folds `WorkoutSetRepository`'s
  whole-person load in Java; a new query here needs `StatsCostTest`-style cost coverage first.
- **Every published URL comes from `app.ai-connect.public-base-url`**, never the request's Host.
- **The signing key is identical on every replica** (a secret); `dev-generate-key` is for local and
  tests only.
- **Consent and Disconnect are online-only (Tier-3)** and the consent page is gated on a live
  lookup that says "Couldn't reach Huddle" rather than "expired" when it could not check
  (`resilience.md`'s register).
- **`lib/afterSignIn.js` accepts only two exact shapes**, read and written: `/connect?request=…` and
  the follow page (`/app/follow/<group>?person=<id>`, phase 6, so an invitation opened while signed
  out comes back to it). Each is a full-string regex over the server's own key alphabet; it must
  never become a general return-to (an open redirect). `afterSignIn.test.js` refuses the near misses.
- **`help/huddle-help.json` is GENERATED; never edit it by hand.** `helpExport.test.jsx` renders the
  handbook and reads the family safety and privacy pages, and fails `frontend-ci` until the file
  matches (`UPDATE_HELP_EXPORT=1` regenerates). A hand-written AI copy of the help would drift.
- **A local (loopback) app's name always carries "(on this computer)"** (`Kind.LOCAL.displayName`):
  it names itself, and must never pass as a hosted app (Claude, ChatGPT, Grok). The label comes from the
  callback the REQUEST uses, never from everything the app registered (an app listing Claude's
  callback beside a loopback one read as "Claude"; security review 2026-12-01, red-checked).
- **Every endpoint that writes a row with nobody signed in is capped** (`AiConnectRateLimiter`):
  `/oauth/register` per IP, `/oauth/authorize` per IP AND per `client_id`, before anything is read.
  Don't add a per-IP cap to `/oauth/token` or `/oauth/revoke`: their callers are the AI providers'
  shared servers, so it would throttle every household on that app at once.
  `signInRequestsForOneAppAreCappedPerHour`.
- **A re-sent refresh token ends the connection only when it must.** Within 30 s it is a parallel
  refresh; within `lost-refresh-grace` (1 h) with its replacement never used, the client lost its
  new token and keeps the connection (`AiConnectStore.replacementWasUsed`); otherwise it ends
  (`token_reuse`). Don't drop the "replacement used" check to "simplify" it into a longer window,
  and don't remove the bound: each half is pinned
  (`aClientThatLostItsNewRefreshTokenKeepsItsConnection`,
  `aUsedRefreshTokenBackAfterItsReplacementWasUsedStillEndsTheConnection`,
  `aUsedRefreshTokenBackPastTheGraceEndsTheConnection`, all red-checked). Why: Claude did this on
  lower, 2026-12-02 (`docs/architecture/ai-connector.md`).
- **Never `|=` a comparison that can throw.** `recent |= date != null && !date.isBefore(since)`
  evaluated `isBefore(null)` whenever `since` was omitted (the usual "what are my PRs?") and failed
  the whole call. Every tool has a test with its optional inputs left out
  (`personalRecordsAnswerWithoutASinceDateAndFilterWithOne`, red-checked).
- **A Free household is told connecting is Plus BEFORE it sets up a connector** (Settings shows the
  `PlusUpsell`, not the address, gated on `planIncludes(plan, 'AI_CONNECTIONS')`), the way Import
  is: each app's row reads "Included with Plus" with no Set up button. Its paused connections are
  still listed so they can be disconnected.
- **`query_training_stats` never answers with a bare empty list.** It names what an exercise name
  or id matched (`matched_exercises`), adds a `note` when no sets match, refuses an unknown
  exercise id, and names the exercises a muscle grouping or filter met with no muscles set
  (`exercises_without_muscles`, the "unspecified" bucket). Without these the AI couldn't tell "no
  such exercise" from "never done it" ("RDL", 2026-12-02), or say which custom exercise to fix.
  `anEmptyStatsAnswerSaysWhichExerciseTheNameMatched`, `statsByMuscleNameTheExercisesThatHaveNoMusclesSet`.
- **Every weight a tool returns is in the household's unit and says so.** The stats services hold
  pounds; `AiStatsQuery.inUnit` / `weightUnit` is the one conversion, and a count (reps, seconds)
  is labelled and passed through. `get_personal_records` sent kg households unlabelled pound values
  (`personalRecordsAnswerInAKgHouseholdsUnit`).
- **An id list is read once per id** (`AiToolArgs.ids`): `people: [5, 5]` summed that person
  twice (`aPersonNamedTwiceIsCountedOnce`).
- **`get_help`'s search is capped** (`AiHelpLibrary.MAX_SEARCH_CHARS` / `MAX_SEARCH_WORDS`): every
  word is matched against all the help, so an unbounded string held a thread. The caps (1,000
  chars / 100 words) sit far above a whole question passed along, and a cut search says so in its
  `note`. Don't lower them to a "query-sized" 20 words: an AI often passes the person's question
  whole, and its subject comes last (`aLongNaturalQuestionIsSearchedToItsLastWord`, red at 20).
  Words are weighted by how few sections mention them, so filler doesn't outvote the subject.
- **An exercise is found by name the way the app's search finds it** (`ExerciseSearch`):
  `search_exercises`, every `exercise_name(s)` input, and the History/PRs name filters. Never go
  back to matching the whole phrase: "barbell squat" found nothing while the app found "Barbell Back
  Squat" (`exerciseNamesAreFoundTheWayTheAppsSearchFindsThem`, red-checked). **Hiding a library
  exercise behind the household's own of the same name is for LISTS** (a text search, browsing
  everything), never a person's favourites or tags and never a lookup by name (`ExerciseSearch.ranked`):
  hidden there, a favourite vanished and the library row's sets left the stats
  (`aFavouredLibraryExerciseStaysInFavouritesBesideTheHouseholdsOwnTwin`, both halves red-checked).
- **History paging breaks ties on (start, id).** Imported workouts share a start time; an exclusive
  time-only cursor skipped them (`historyPagingNeverSkipsAWorkoutThatSharesItsStartTime`, red-checked).
- **Approving a connection emails the approving login, once, and nothing else does**
  (`AiAppConnectedEvent`, published in `AiOAuthService.approve`'s transaction after every check).
  Never publish it earlier or send it outside the outbox: a refused or rolled-back request must
  send nothing (`AiConnectFlowTest#aDeniedRefusedOrExpiredRequestEmailsNobody`, verified red). Its
  "not you" remedy is a password reset because a reset ends the login's AI connections too (token
  version); if that ever stops being true, the email's advice is wrong
  (`#aPasswordResetEndsTheConnectionsThatLoginMade`). A local app's self-chosen name never stands
  alone as the subject.
- **An app's mark comes from `appKind`, never its name** (`components/shared/AiAppLogo.jsx`). A
  local app names itself, so `local` draws a laptop and never Claude's spark or OpenAI's blossom;
  both brand marks are drawn as published (Claude's terracotta, OpenAI in one colour), never
  recoloured. Grok's mark is the two `mark` paths grok.com serves in its own header logo, unaltered,
  in one colour (Nate's choice, 2026-12-03; its maker's brand download lists only SpaceX marks).
  Take any mark from its maker's own files, never from memory or a traced screenshot. `ConnectPage.test.jsx` and `AiConnectionsSection.test.jsx` pin the local case.
- **Settings' "Connected AI apps" is for every login, not only the owner**, and its list is read
  with `staleTime: 0`: a connection is made in another app and the person comes straight back. At
  the global 60s (persisted, so across a reload too) it kept saying "Not connected" (red-checked).
  The member half is pinned by `ai-connector.spec.ts`.
