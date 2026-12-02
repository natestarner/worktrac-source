---
paths:
  - "backend/src/main/java/com/worktrac/backend/aiconnect/**"
  - "backend/src/main/java/com/worktrac/backend/ratelimit/AiConnectRateLimiter.java"
  - "backend/src/main/resources/db/migration/V12[1-6]__*ai*"
  - "frontend/src/routes/ConnectPage.jsx"
  - "frontend/src/components/settings/AiConnectionsSection.jsx"
  - "frontend/src/api/aiConnect.js"
  - "frontend/src/lib/afterSignIn.js"
  - "e2e/tests/ai-connector.spec.ts"
  - "backend/src/main/resources/help/**"
  - "frontend/src/components/help/helpExport.test.jsx"
---

# The AI connector (Claude and ChatGPT over MCP)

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
- **Registration refuses any callback that is not Claude's, ChatGPT's or loopback**
  (`AiClientRegistry`). That one rule IS "Claude and ChatGPT only"; widening it is a product
  decision with a consent-page change ("unverified" label), not a config tweak.
- **Refusals inside tools are tool results (`isError`), never HTTP errors**, and carry no upgrade
  pitch (ChatGPT forbids it). A lapsed plan PAUSES (`AiToolGuard.NO_PLAN`), never revokes.
- **Every tool is read-only and closed-world, and its annotations say so** (`readOnlyHint` true,
  `destructiveHint` false, `openWorldHint` false). Both directories check they match behaviour.
- **Tool names and inputs are a public contract** once listed: add, never rename or remove.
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
- **`lib/afterSignIn.js` accepts only `/connect?request=…` paths**, read and written: it must never
  become a general return-to (an open redirect).
- **`help/huddle-help.json` is GENERATED; never edit it by hand.** `helpExport.test.jsx` renders the
  handbook and reads the family safety and privacy pages, and fails `frontend-ci` until the file
  matches (`UPDATE_HELP_EXPORT=1` regenerates). A hand-written AI copy of the help would drift.
- **A local (loopback) app's name always carries "(on this computer)"** (`Kind.LOCAL.displayName`):
  it names itself, and must never pass as the hosted Claude or ChatGPT. The label comes from the
  callback the REQUEST uses, never from everything the app registered (an app listing Claude's
  callback beside a loopback one read as "Claude"; security review 2026-12-01, red-checked).
- **History paging breaks ties on (start, id).** Imported workouts share a start time; an exclusive
  time-only cursor skipped them (`historyPagingNeverSkipsAWorkoutThatSharesItsStartTime`, red-checked).
