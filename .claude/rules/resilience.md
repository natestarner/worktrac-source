---
paths:
  - "frontend/src/**"
  - "backend/src/main/java/**"
  - "e2e/**"
---

# The degraded-conditions contract

Broad `paths:` on purpose — this is the one invariant that applies to all product code. It stays
short and links out rather than restating `offline-internals.md`, `frontend-core.md` or
`backend-core.md`. Full narrative and the reasoning behind each row:
`docs/architecture/resilience.md`.

**The contract: the app behaves the same in every condition below. Degradation is the default
case, not an edge case.** A failure degrades to *queue and retry* or *show what's cached* — never
to signed-out, blank, silently-lost, or a spinner over a request that will never succeed.

## The four axes — consider a change against each

### A. Reachability — what the network does
| Condition | What makes it distinct |
|---|---|
| Online, healthy | The baseline every other row is compared against |
| **Slow but alive** | `api/client.js` aborts at `REQUEST_TIMEOUT_MS`; a merely-slow backend is indistinguishable from a dead one to the client |
| **Lie-fi** | Only a **rejected** fetch trips `reachabilityMonitor` (3 consecutive). Drives `ConnectionTroubleBanner` |
| **Hard offline** vs **user-pinned offline** | **Different states.** The pin (`lib/offlineMode.js`) suspends `onlineManager`'s event listener, survives reload, never auto-unpins. Something correct under `setOffline` can still be wrong under a pin |
| **Flapping** | Repeated online↔offline transitions. Has caused duplicate writes — `connectivity-transitions.spec.ts` |

### B. The server answers, but not with success
| Condition | What makes it distinct |
|---|---|
| **Cold start / scale-to-zero** | Lower runs `min-replicas=0`. The ingress **holds the connection ~35s** while a replica starts — it does not refuse and does not 503 (measured 2026-09-02). So the client's 15s abort fires FIRST: the first call after a scale-to-zero always fails, by arithmetic. **A simulated hang shorter than that abort proves nothing** — fourteen rounds of investigation came back clean for exactly this reason. A fulfilled 5xx, when one does arrive, resets the reachability counter, so this does _not_ trip lie-fi either |
| **DB down, backend up** | `GlobalExceptionHandler` → honest 503. Must degrade to "queue and retry", **never** "you are signed out" (`docs/incidents/2026-07-27-db-outage-forced-logout.md`) |
| **DB slow / pool exhausted** | Hikari max 10 per replica, `connection-timeout: 10000` everywhere (was 60s in lower/prod). A saturated pool answers an honest **503 at 10s**, inside the client's 15s abort, so a *busy* server reads as "reached, try again" rather than lie-fi. Raising that timeout back above 15s brings the lie-fi presentation back. **Neither probe checks the DB**: `/actuator/health/liveness` = JVM state, `/actuator/health/readiness` = JVM state + BCrypt warm-up. A shared-DB outage must not restart or de-route every replica at once; the replicas keep answering honest 503s. `/actuator/health` (every contributor, db included) is unchanged for the client and the deploy workflows |
| **Definitive 4xx** | One of only two things allowed to end a durable write's retries (`shouldRetryWrite`). The other is a **dead dependency** — a temp id whose create is gone or has itself terminally failed — which is a local check, never a network one. Both end RETRIES; neither discards. A write leaves the outbox only by succeeding or by an explicit human action, **never** because it failed (`offline-internals.md`) |

### C. Client lifecycle — what the device does
| Condition | What makes it distinct |
|---|---|
| **Reload / cold boot at an arbitrary instant** | The query persister is throttled at 1s — anything changed inside that window was never written |
| **Service-worker silent forced reload** | `swUpdate.js`'s `tryForceUpdate` reloads on ordinary navigation whenever a new build exists — i.e. **always just after a deploy**. Web only: the iOS app has no service worker (register below) |
| **App suspended, or killed while suspended** (iOS app) | JS is frozen in the background and in-flight fetches die, which presents as a network error, so the outbox retries — correct. A kill is a reload at an arbitrary instant (the row above). The flush on `visibilitychange: hidden` is what saves the last second; confirm it fires in WKWebView on a device |
| **Storage unavailable / evicted** | Private mode, quota, disabled storage. Persistence modules swallow this and degrade to in-memory |
| **Multi-tab / multi-device** | One shared `worktrac-outbox:<accountId>:<userId>` IndexedDB key |
| **Person, LOGIN or account switch mid-outage** | `adoptOutboxScope()`'s ordering is load-bearing (flip the pointer, *then* evict); per-person isolation must hold while writes are queued, and two members of one household on one device must not inherit each other's queue |

### D. State restored from an earlier world
| Condition | What makes it distinct |
|---|---|
| **Persisted slice predating a schema change** | Test the **upgrade** path (a slice missing the new key), never just a fresh profile |
| **Restored cache that looks fresh but isn't** | `dataUpdatedAt` survives the round trip, so a restored entry passes every staleness check |
| **Unresolved temp ids** | A dependent write whose `temp-exercise-…` / `optimistic-…` id hasn't mapped yet |
| **Render-time throw** | Must be contained by an error boundary, not white-screen the app |

## Reuse the mechanism — don't invent one

There is already exactly one way to do each of these. **Adding a second is the bug.**

| Need | Use | Not |
|---|---|---|
| Offline-capable write | `useDurableMutation` (component) / `dispatchDurableWrite`, `enqueueOutboxWrite` (non-component) | A bare `useMutation`, or calling `api/*` directly |
| Online-only (Tier-3) write | `useGatedMutation` (the **only** caller of `useRequireOnline`) | Calling `api/*` directly; an ad-hoc `try/catch` + toast per call site; `useRequireOnline` on its own |
| Surfacing a server refusal a person can act on | `useGatedMutation`'s `showServerMessage` opt-in | A second catch at the call site, or making it the default — backend 4xx text is not uniformly user-facing (`"Unknown tracking type: foo"`), so a blanket switch leaks developer copy across ~35 writes. Off, a 409 saying "ask Nate to rename it" is replaced by "check your connection", which sends someone hunting for signal over something no connection fixes |
| Disabling a Tier-3 entry point up front | `OfflineDisabledWrap` | Hand-rolled `disabled={!online}` |
| Disabling a control that belongs to someone else | `ReadOnlyWrap` (nested INSIDE `OfflineDisabledWrap`) | A hand-rolled permission check, or a second message about connectivity |
| "What may this login do here?" | `useAccountAccess` | Reading `membership` off `useAuth()` directly |
| Turning a token into a live session | `AuthContext`'s `establishSession` (login, the household picker, switching household, confirm-email **and changing your own password** all go through it) | Repeating its six ordered steps at a call site — `confirmEmail` had its own copy and would have silently missed the outbox re-scoping |
| "Am I online?" | `useOnlineStatus` (never reflects lie-fi — deliberate) | `navigator.onLine`, a second connectivity flag |
| "Is the backend struggling?" | `useConnectionTrouble` | Inspecting query error state by hand |
| Ordering queued writes | `byEnqueueOrder` / `enqueueSeq` | TanStack's `submittedAt` — re-stamped on every re-execute |
| Retry policy for a write | `shouldRetryWrite` | A per-mutation `retry` option |
| "Has this write not synced yet?" | `isUnsyncedWrite` | `status === 'pending'` |
| "Can this write never land?" | `isDeadWrite` — and pass it `errorCode`, not just `errorStatus` | Reading `status === 'error'` directly — that is also how a 401 and a still-retrying write look. Dropping `errorCode` at a call site silently re-breaks the paused-login carve-out, since a paused member's refusal is an ordinary-looking 403 |
| Discarding a queued write | `cancelQueuedWritesForSet` (one set's writes) / `discardOutboxItem` (one item) / `clearOutboxMutations` + `clearOutbox` (all) | Removing from the mutation cache without also clearing the persisted copy — a reload resurrects it |
| Deleting a set whose create hasn't been confirmed | `deleteQueuedSet` — cancels only a create that provably never left the device, otherwise queues a `DELETE_SET` against its tempId | Calling `cancelQueuedWritesForSet` from a delete path — a create already on the wire lands anyway, and the "deleted" set survives on the server (`2026-09-23`) |
| Data available offline | Add the key to `offlineCacheWarm.js` | A per-screen fallback fetch |
| HTTP | `api/client.js` | A raw `fetch` |
| An anonymous page count | `sendPageView` (`lib/native/pageViews.js`, a `sendBeacon`) | `api/client.js`: a count is fire-and-forget, and a dropped one must never feed `reachabilityMonitor` or the 401 handler. The one sanctioned non-`client.js` request, and it carries no token |
| Reachability check | `probeReachability` | A second health ping |

`scripts/check-resilience-invariants.sh` enforces the mechanical half of this table; CI and the
session `Stop` hook both run it.

**Deciding a PR client-side is deliberately NOT on the register below.** It reads values the
client already holds and runs one code path in every mode — that is the *opposite* of a
connectivity branch, and it is what removed one (the celebration used to exist only when the
server answered). Don't add a row for it, and don't reintroduce a server-driven celebration
beside it: two mechanisms answering one question is what the table above forbids.

## The register of sanctioned divergences

Behavior legitimately differs by condition **only** in the places below. Each is deliberate and
was expensive to arrive at. **A branch on connectivity that is not on this list is a bug until it
is added here with a reason** — and none of these may be "simplified" away.

| Where | Divergence | Why it must stay |
|---|---|---|
| `useRequireOnline` / `OfflineDisabledWrap` | Tier-3 writes refuse offline | Some (`createPastSession`) are **not idempotent** — queueing them would duplicate on replay |
| `useOnlineStatus` | Reflects hard-offline and the pin, **never lie-fi** | Lie-fi must not disable Tier-3 controls; the server may still be answering |
| `ReadOnlyWrap` vs `OfflineDisabledWrap` | When a control is **both** not-writable and offline, the read-only message wins | A control a member can *never* use must not claim it "needs a connection" — that sends someone hunting for signal in a basement over something no connection fixes. Not a connectivity branch: the precedence is structural (`ReadOnlyWrap` nests inside and ignores the offline props it is handed), so getting the nesting backwards fails loudly instead of producing the wrong message |
| `offlineCacheWarm.js` | No-ops when offline | Warming is meaningless with no network |
| `AuthContext` | `isOfflineError && snapshot` → degrade; real 4xx → sign out | The single highest-consequence branch in the app (`2026-07-27`) |
| `AuthContext.reconcileIdentity` | The background `/me` (on reconnect, and on return to the app) is asked only while `onlineManager.isOnline()` | Offline it can only fail, and the reconnect asks anyway. Nothing on screen differs: a failed or skipped check leaves the cached identity standing either way |
| `ExerciseDetail.jsx` | `summaryQuery.isPaused \|\| isError` → derived summary | Hard-offline pauses, lie-fi errors; both need the derived value |
| `ExerciseDetail.jsx` → `prDetection.js#summaryConfirmsNeverLogged` | A first-ever set gets the quiet "First <exercise>" card only when the summary query has settled this visit (success + idle) saying "never logged"; paused, errored or still revalidating → the full "New PR!" | "Nothing on this device" is not proof of a first: a Free device holds 90 days of History and a cached summary may be from another day or device, so a real PR could be shown as a "starting mark" -- and a missed PR is the one outcome a celebration may never have. The fallback is the card every first set showed before. Keyed on the READ's state, never on `useOnlineStatus`; the record maths is unchanged and identical in every mode. Pinned in `ExerciseDetail.test.jsx` ("quiet only when certain") and `first-time-celebration.spec.ts` |
| `TrendsTab.jsx`, `PRsTab.jsx`, `HistoryTab.jsx` | History never held here, and its fetch paused or failing → "Trends need a connection" / "PRs need a connection" / "History needs a connection", instead of a skeleton or an empty board | Both are derived on the device from History (`hooks/useStatsFromHistory.js`), so they work offline whenever History is here — which it is for anyone this device has shown before (`offlineCacheWarm`). What is left is a device that has NEVER held this person's History: a new device, or a trainer opening a client for the first time, with no connection. Paused and errored both present as `isLoading === false` with no data, so a skeleton would be a spinner over a request that will never succeed, and an empty board would tell someone with years of training they have none. Both screens point at what still works (logging). Keyed on History's status, not on connectivity: `status === 'unavailable'` (`useStatsFromHistory`); History itself reads `held === false && (isPaused \|\| isError)` from `useHistory`. History was the last of the three: it read "No workouts logged yet for Nate." to a 1,828-workout account on lower (2026-09-30) |
| `ExerciseSearchScreen.jsx` (the Log search) | No exercise library on this device and its fetch paused or failing (`useExercises`' `unavailable`) → "The exercise library needs a connection the first time. You can still add your own exercise." instead of a skeleton or "No exercises yet", with "+ Add your own exercise" still offered | The library is warmed offline (`offlineCacheWarm`), so this is only a device that has never held it. A skeleton would be a spinner over a request that will never succeed, and "No exercises yet" tells someone the library is empty. Adding your own exercise is a durable write, so it still works. Keyed on the READ's state, never on `useOnlineStatus`. Pinned by `ExerciseSearchScreen.test.jsx`, `LogTab.test.jsx` and `search-library-loading.spec.ts` (red against the old wiring, 2026-11-27) |
| `RoutinesTab.jsx`, `LogTab.jsx`'s routine prompt, `RoutineReport.jsx` | Routines never held on this device and their fetch paused or failing (`useRoutines`' `unavailable`) → "Routines need a connection the first time." instead of "No routines yet." (the Log page's prompt says the same instead of "create a routine"); a routine's report never opened here → "The report needs a connection the first time." | Routines are warmed for offline (`offlineCacheWarm`), and a report once opened is cached, so this is only a device that never held them. "No routines yet" tells somebody with a program they have none, and a skeleton would be a spinner over a request that will never succeed. Both point at what still works (logging, starting a routine already held). Keyed on the READ's state (`data === undefined && (isPaused \|\| isError)`), never on `useOnlineStatus`. Starting a routine itself is identical in every mode (`parity-routine-start.spec.ts`). Pinned by `RoutinesTab.test.jsx`, `LogTab.test.jsx`, `RoutineReport.test.jsx` and `routines-first-load-unavailable.spec.ts` |
| `ExerciseVideoCard.jsx` | Offline (`useOnlineStatus`), the how-to video's play button is replaced by "The video needs a connection." | The player is YouTube's own page: with no network it can only show YouTube's error screen, and a play button that leads there reads as broken. Nothing is lost or queued -- watching is not a write -- and the muscles, the credit line and the strip's play button itself are the same in every mode (`exercise-video.spec.ts`'s parity block). Lie-fi keeps the button on purpose: YouTube may answer when our backend does not |
| `ExerciseThumb.jsx` (exercise search's pictures, **web only**) | Offline, a picture this device has never shown draws the dumbbell placeholder instead of the drawing; one it has shown before draws as usual | The web app caches each picture as it is seen (`vite.config.js`'s `CacheFirst` entry) rather than precaching all of them (460 since 2026-12-04): precaching the 213 took the service worker's install from 36 files to 249 and ~0.3s to ~1.5s, and an install is all-or-nothing, so one picture failing on a weak signal held up the whole app's offline cold boot (`offline-durability.spec.ts`'s queued-set reload failed every time, 2026-11-29). Not a connectivity branch: it is the `<img>`'s `onError`, the same fallback as a key the build doesn't ship. Nothing is lost -- the name, the muscles line and the tap are identical in every mode (`parity-exercise-search-thumbnails.spec.ts`; the cold boot in `offline-durability.spec.ts`). The App Store app has every file on the device and never shows it |
| `PeopleSection.jsx` (Profile's People list) | When the live login read (`listLogins`) has failed, every row loses its login line and tags (`Signs in as …`, Trusted, Invited, Locked), the intro says "Login details need a connection.", and each sheet's Login block says the same | The roster is built from `people` (the auth snapshot), so everyone is listed, renamable entry points open and the sheet works in every mode (`people-list.spec.ts`'s parity block). Login facts exist only on the server and are not in the offline warm; showing a stale "Trusted" or "Locked" would be worse than saying it needs a connection. Keyed on the READ's failure, never on `useOnlineStatus` -- the old Logins section rendered nothing at all here, which hid the household's only roster |
| `offlineCacheWarm.js` | `refreshAfterRestore` is **opt-in per key** | Forcing a refetch destroys a key holding state that hasn't reached the server |
| Two PR predicates (`log-screen.md`) | Celebration vs. "was this a PR when recorded" | Not a connectivity branch at all, and no longer three: the Log pill's `\|Δ\| < 0.5` tie rule was **retired** (2026-09-20) and every record badge in the app now comes from one fold. The two that remain differ only in what "prior best" means, and share their maths through an exported `SET_MEASURE_VALUE` |
| `2026-07-30`'s two accepted UX costs | Revert-then-correct flicker; PR celebration reflects the pre-edit value | "Fixing" them reintroduces connectivity-mode special-casing, which is what the redesign exists to remove. Still true after the celebration moved to dispatch, and now for a simpler reason: it celebrates the values that were **submitted**, and a later `EDIT_SET` is a separate write it never sees |
| `LogTab.jsx`'s MutationCache subscriber | Calls `switchExercise` (a navigation, since the open exercise is a route) inline, unlike the three hooks | Deliberately left alone; see `offline-internals.md` |
| DB-down, backend-up | A *pinned* user can't unpin (health 503); an *unpinned* user stays "online" (a 503 is a fulfilled response, so lie-fi never trips) | Both degrade correctly by different routes. Do **not** "fix" one to match the other |
| `AddEditExerciseModal` | Three save paths: rename → gated, `requireSyncedExercise` → gated, everything else → durable outbox | Routines sends the new exercise's id straight into a non-idempotent `createRoutine`, which cannot replay against a temp id. All three now share **one** gate/error mechanism; only the branch itself is local |
| **The iOS app build** (`vite build --mode native`) | No service worker at all, so no precache, no update banner and no silent forced reload | Not a connectivity branch: it is a build mode. WKWebView won't run a service worker on `capacitor://`, and the app doesn't need one — its files are on the device, so offline cold boot cannot miss a precache. Updates arrive only through the store, which is why the version-skew rules exist. `.claude/rules/native-apps.md` |
| **Billing channel** (`useBillingChannel`: `embedded` / `store` / `none`) | The web sells in the embedded checkout; the App Store app sells through In-App Purchase; an app with no store plugin shows no purchase UI | Not a connectivity branch: store policy, fixed by the platform. Every billing write stays Tier-3 in every channel, so offline all three degrade the same way (`OfflineDisabledWrap`). A store purchase's retry is the **store's own unfinished-transaction queue** (`lib/storeSync`, swept by `useStoreTransactions`), never the outbox. The store catalog's "Plans need a connection" line is keyed on the catalog query's `fetchStatus`, not on connectivity. `billing.md`, "Billing channels in the client" |
| `lib/native/*` adapters | Each has a web branch (today's code) and a native branch (a Capacitor plugin) | Not a connectivity branch: it is the platform, fixed for the process's life. Confined to `lib/native/` by the guard (§5b) so no component branches on platform itself, and each web branch is pinned by a unit test |
| `ImportDataModal` | Branches on **file type** (`.xlsx` → lazy converter, else `file.text()`), never on connectivity | Not a connectivity branch at all; listed only so the `await import(...)` beside a gated write doesn't read as one |
| `SessionSummary` remove | The deletes are durable, but the entry point stays `OfflineDisabledWrap`ped whenever the session may hold server rows for the entry (`mayHaveServerRows`: a synced set in the row, **or** a succeeded create `history` may not reflect yet) | Enumerating which rows to delete needs a live `listSessionSets` read. The *write* is no longer the limitation — the *read* is. Gate on the row alone and a just-synced set that `history` hasn't caught up to is never deleted (`2026-09-23`) |
| `getRaw` (export) and `IMPORT_TIMEOUT_MS` (import) | 60s timeout vs `request`'s 15s | A full-history export — and an import of one, with thousands of inserts behind it — is legitimately slow; aborting a working transfer would be worse. Bounded is the point, not the number |
| **A paused member login** (`AccountAccess.status()`, `PausedLoginScreen`) | The whole app is replaced by one screen, and every request but three is refused (`/me`, the subscription, and the CSV export of the member's OWN profile). The screen offers that download (gated, like every export) and a switch to each OTHER household through `useHouseholdSwitch` | Not a connectivity branch — the client reads it from `/me`'s `membership.status`, which keeps answering 200 while paused precisely so being paused is never INFERRED from a failure (it cannot be told from a briefly-unhappy backend by status alone — `2026-07-27`). Offline it comes from the auth snapshot's last-known value, the only truth available. The refusal is a **Tier-2 stop, not a discard**: `isDeadWrite` carves out `MEMBER_LOGIN_PAUSED` so queued work survives and lands by itself on re-upgrade |
| **Changing your own password** (`ChangePasswordSection`) | Online-only, with no offline equivalent and no queueing | It MINTS a session token, so there is nothing to queue and nothing cached behind it — the same argument as switching household. It also bumps `token_version` server-side, invalidating the token that made the request, so the response's replacement token MUST go through `establishSession`: not doing so signs the person out as a direct result of succeeding |
| **Switching household** (`AuthContext.switchAccount`, the account menu's "Switch to …") | Online-only, with no offline equivalent and no queueing | It MINTS a session token, so there is nothing to queue and nothing cached behind it — the same reason `createPastSession` is Tier-3. Deliberately **not** parity-tested: asserting it "behaves the same in every mode" would assert something false. It also **suspends rather than discards** queued work — the outgoing household's writes stay on their own outbox key — so its confirm must never reuse logout's "will be lost" wording, which describes a genuine discard |
| **Signing in with Apple or Google, and connecting / disconnecting one** (`SocialSignIn`, `SignInMethodsSection`, `lib/native/socialSignIn.js`) | Online-only, with no offline equivalent and no queueing. Offline the provider's sheet or our request fails and the message says so; a provider whose script can't load simply offers no button | Each one MINTS (or, for connect, needs the provider's live answer for) a session -- the same argument as password sign-in and switching household. No `useOnlineStatus` branch: the failure IS the degradation, and the password form beside it is untouched. Disconnecting returns a replacement session that must go through `establishSession`, like changing your own password |
| **Accepting an invitation** (`JoinPage`, `AuthContext.acceptInvite`) | Online-only, with no offline equivalent and no queueing | It MINTS a session token — the same argument as switching household and changing your own password. `/join` also **gates its whole screen on a live `invite/preview`**, because the question it must ask (sign in vs. choose a password) is not answerable from anything cached, and there is nothing useful to render offline behind a link that cannot be redeemed offline anyway. ⚠️ That preview must branch on `isOfflineError` and say *"couldn't reach Huddle"*: reporting a link we could not CHECK as *"no longer valid"* sends somebody holding a perfectly good invitation to ask for another one, and against lower's ~35s cold start that is routine, not an edge case |
| **Connecting an AI app** (`ConnectPage`, `/connect`) | Online-only, with no offline equivalent and no queueing. The whole screen is gated on a live lookup of the AI app's request; a lookup that could not reach Huddle says "Couldn't reach Huddle" with Try again, and only a definitive 404 says the request expired | Approving MINTS a credential for the AI app (an OAuth code), the same argument as accepting an invitation, and the question the page asks (which app, which people) cannot be answered from anything cached. Keyed on the READ's state (`isOfflineError`), never on `useOnlineStatus`. Reporting a request we could not CHECK as expired would send somebody back to start over for one that is still good. Pinned by `ConnectPage.test.jsx`. `docs/architecture/ai-connector.md` |
| **Connected AI apps** (`AiConnectionsSection` in App Settings) | When its live read has failed with nothing loaded, the section says "Connected AI apps need a connection to show." instead of a list; Disconnect is a Tier-3 write | Who is connected exists only on the server and is not warmed for offline (it is a credential list, not training data). An empty "No AI apps connected" would be a lie about a household that has some. Keyed on the READ's failure, never on `useOnlineStatus`. Pinned by `AiConnectionsSection.test.jsx` |
| `AUTH_TIMEOUT_MS` (`login`, `confirm-email`, **`session`**, `accept-invite`, **`invite/preview`**, `user/password`, **`auth/oauth/*`**, **`user/password/initial`**, **`user/sign-in-methods/*` (connect, disconnect)**) | 45s timeout vs `request`'s 15s | 15s is right everywhere else *because something better waits behind it* — a read falls back to the cache, a write to the outbox, boot `/me` to the auth snapshot. Credentials have no fallback: an aborted sign-in is just a sign-in that didn't work. Lower's measured cold start is ~35s with the ingress **holding** the connection, so at 15s the first sign-in after a scale-to-zero was arithmetically certain to fail (`docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md`) |

## Prove it, don't argue it

- Any user-visible flow gets a parity test via `e2e/tests/support/parity.ts`'s
  `forEachConnectivityMode` — one assertion body, run across modes. Prose claiming a flow "behaves
  identically in every connectivity mode" is what we had before; it was wrong twice.
- A parity test that could pass vacuously guards nothing. Verify it fails when you break one mode.
- Service-worker-dependent behavior belongs in `offline-durability.spec.ts` (`npm run test:pwa`).
- Before changing any area with a `docs/incidents/` entry, **read that entry first.**
