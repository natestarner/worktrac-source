# E2E (Playwright) rules: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `e2e-tests.md`. Change a rule there
first, then record the story here.


Full narrative: `docs/architecture/testing.md`.

## Tiers: where each test runs, and what green means

| Tier | What | When | Blocks? |
|---|---|---|---|
| Pre-merge | The **whole** suite (`bash scripts/e2e.sh`), plus `npm run test:pwa` | `/deploy-to-lower` step 3, every change | Yes |
| Per-merge on lower | **`@critical`** (`--grep @critical`, 2 shards) **+ every new or changed test** (`e2e-changed`), Chromium | Every lower deploy (`deploy-lower.yml`'s `e2e-tests`) | **Yes: lower is green when both pass** |
| Nightly on lower | The whole suite in Chromium, then the whole suite in WebKit | This repo's `lower-e2e-nightly.yml`, 09:00 UTC + "Run workflow" | No: reports |
| On demand | Barrage, mobile flows | You run them | No |

- **`@critical` means "if this breaks, the app is broken for people"**: the deploy boots, people
  can sign up / sign in / recover, the workout loop works in every connectivity mode, nothing
  logged offline is lost, History/PRs/Trends arrive, each person's data stays separate, and paid
  plans are entitled. Chosen 2026-10-30 by functionality, NOT by "it once failed on lower" -- a
  fixed bug doesn't make its test critical.
- **Tag a test**: `test('title', { tag: '@critical' }, async (...) => ...)`. A parity spec takes
  `critical: true` (every mode) or `critical: ['online', ...]` in its `forEachConnectivityMode`
  spec. Keep the tier small: it is ~50 tests and ~1-1.5 min on lower, and every addition is paid
  on every merge. A new feature's spec is untagged by default; it is still covered before merge
  (locally) and nightly (on lower).
- **New and changed tests run on their FIRST lower deploy, automatically -- there is no tag for
  it.** `scripts/select-changed-e2e.sh` (deploy-lower's `e2e-changed` job) selects every spec FILE
  changed since the last GREEN lower deploy (`e2e/scripts/changed-specs.mjs`), and runs those files
  whole. A changed Playwright config or e2e package runs everything. **A changed helper does not select
  the specs that import it** (Nate, 2026-12-23): 150 of 156 specs import `auth.ts`, so 11 of 77 deploys
  re-ran most of the suite and took ~17 min instead of ~4. The local full run and the nightly cover
  those specs; a problem only lower shows, in a spec nobody edited, now surfaces that night. A deploy that went red, or was superseded while queued,
  never proved its tests, so they stay selected until one passes. It gates green beside `@critical`.
  - **Never Playwright's `--only-changed` for this.** It attributes a test to the file where
    `test()` is CALLED, which for every parity spec is `support/parity.ts`, so a changed parity
    spec's parity tests were silently left out (2 of the file's 6 on the first real run). Run by
    file, which includes every test a file defines.
  - **Burn-in:** 20 tests or fewer run 3 times each (`--repeat-each=3`); more than that run once.
    Retries stay on, so a burn-in flake doesn't block the deploy -- it's a **warning** on the run
    ("flaked during burn-in"), naming the test. Fix it then, before it becomes nightly noise.
  - Its limit: it selects by the TEST's files, not the app code a test exercises. Changing app code
    without touching a spec selects nothing extra; that is what the local full run and the nightly
    are for.
  - Its own artifacts: `playwright-report-changed` / `e2e-results-json-changed`.
  - Don't add a "new" tag: a tag has to be removed later, and forgotten ones would grow the gate
    back into the full suite.
- **Never add a `--grep-invert @critical` anywhere**: the untagged specs must keep running in
  full locally and nightly. The tier only decides what blocks a lower deploy.
- **A `--grep` that matches nothing fails the run** ("No tests found"), so the tag cannot quietly
  disappear from the gate.

## Running

- **Never run `npx playwright test` directly — always `bash scripts/e2e.sh`.** Raw Playwright
  defaults to `http://localhost:3000`, which for any worktree other than the primary `main`
  checkout is either nothing or **a sibling session's stack**, and it has no idea when the dev
  server dies mid-run. Both failure modes present as a screenful of unrelated red specs that read
  like a code regression; chasing one of them as such cost about an hour on 2026-08-09.
- Prefer **two separate shell invocations** for a full suite — `bash scripts/up.sh`, then
  `bash scripts/e2e.sh`. e2e.sh says so when it had to start the stack itself. (The Vite dev server's
  mid-run deaths, once blamed on sharing one invocation, were a Node bug:
  `docs/incidents/2026-09-01-vite-dev-server-node-stack-corruption.md`.)
- `bash scripts/e2e.sh` runs the suite against **this worktree's own stack**. It **reuses** that
  stack when it's already serving, and otherwise brings it up via `scripts/up.sh` — which is
  **readiness-gated**, so it doesn't return until both ports actually answer (and exits non-zero,
  dumping the relevant `.dev-logs/` tail, if they don't).
- **Before believing any failure**, check whether e2e.sh printed its "⚠️ The frontend/backend died
  during this run" banner. If it did, the results above it are meaningless. The `[[<name> exited
  rc=...]]` line it points at answers the next question: present = the server exited on its own
  (rc says why); absent = something killed it.
- **The backend does not hot-reload.** A reused stack still serves the code it booted with, so pass
  `--restart` (or `E2E_RESTART=1`) after changing backend code. Vite hot-reloads, so frontend edits
  need nothing.
- **Do not "rerun it at `--workers=1`" to decide whether a failure is real.** That ritual used to
  be the standing advice here and it was answering the wrong question — see
  `docs/incidents/2026-08-13-e2e-parallel-flakiness.md`. Two of the four things making the suite
  flaky scaled with *run duration* or *machine load*, not with test independence, so `--workers=1`
  "fixing" a failure was never evidence of a parallelism bug. Every spec is independent by
  construction (own household, own context, account-scoped schema). Read the failure instead.
- **Scale parallelism with `E2E_WORKERS=<n>`, not `--workers`.** Both work — `playwright.config.ts`
  reads the CLI flag too — but `E2E_WORKERS` is the documented knob, and the per-test/assertion
  time budgets are derived from whichever one you use, so the budget always matches the contention.
  The local default is `cores/4` (capped at 8), deliberately below Playwright's own `cores/2` so a
  sibling worktree's suite still has room; a deployed target ignores local cores entirely and
  defaults to 8 in `playwright.config.ts` -- raised from 2 to 8 on 2026-09-08 as a watched
  experiment against lower's real, fixed constraint (a single Container App replica, Basic-tier/5-DTU
  SQL; the replica went 0.5 -> 1 vCPU on 2026-10-30). See that file's comment before touching it,
  and revert to 2 if `e2e-tests` starts failing with connectivity-shaped errors on specs that
  aren't about connectivity -- that's the environment saturating, not a code regression.
- **Split across runners, budget by the TOTAL.** Lower's jobs run 2 shards (`--shard=n/2`) with
  `E2E_WORKERS=4` each, plus `e2e-changed`'s 4 beside them, and all three set
  `E2E_LOAD_WORKERS=12` so the time budgets match the real contention instead of one job's 4. `E2E_BLOB=1` adds the blob reporter;
  a merge job joins the shards with `playwright.merge.config.ts`, which writes the same html report
  and `test-results/results.json` a single run does.
- **The local stack is configured to absorb that parallelism — don't undo it.** `scripts/db.sh`
  sets `READ_COMMITTED_SNAPSHOT ON` (Azure SQL's default, a SQL Server container's non-default;
  without it `logLiveSet` deadlocks against itself under concurrency), `application-local.yml`
  sizes HikariCP at 40 and lifts the registration rate limits far above suite volume, and
  `show-sql` is off by default (`SHOW_SQL=true` to opt back in).
- **An overloaded local backend does not present as "slow" — it presents as "offline".** A
  saturated pool queues requests past `api/client.js`'s 15s `REQUEST_TIMEOUT_MS`, and an aborted
  fetch is a *rejected* fetch, which is the one thing that trips lie-fi detection. So a spec that
  arranged "online" can fail asserting connectivity chrome it never asked for. If a connectivity
  assertion fails in a spec that isn't about connectivity, suspect load before suspecting the app.
- **Invoke `scripts/e2e.sh` by RELATIVE path from the worktree you mean.** An absolute path to
  another checkout's copy runs *that* tree's specs and `node_modules` against *this* worktree's
  ports and database — `worktree-env.sh` answers "which repo" from `$PWD` while each script answers
  from its own location. It presents as the stack-death signature below, so it disguises itself as
  the very thing you're about to rule out. `worktree-env.sh` now refuses this, but only for trees
  that already carry that guard.
- **Scattered failures across unrelated specs — especially if `smoke.spec.ts` is among them — mean
  the stack, not the code.** Check `.dev-logs/frontend.log` for
  `http proxy error … ECONNREFUSED` (backend wasn't up) and confirm both ports answer before
  reading anything into the results. `up.sh` used to return before the stack was listening, which
  produced exactly this signature; the readiness gate above is what closed it.
- **A dev server that dies mid-run has two known causes, one fixed and one not.**
  1. *Fixed:* a sibling worktree. `up.sh`/`down.sh` act by port, so two worktrees sharing ports
     kill each other's stacks. `worktree-env.sh` now refuses to allocate a port another
     worktree's `.env.worktree` has claimed and warns on a pre-existing overlap — **heed that
     warning**: delete the offending `.env.worktree` and re-run to move onto free ports.
  2. *Still open, but no longer a mystery about WHICH server:* Vite dies partway through long
     runs, silently, with nothing in its log. Ruled out earlier: OOM, the dev proxy, a spec killing
     processes. `setsid` is **absent from stock Git-for-Windows bash**, so `up.sh` warns and falls
     back to `nohup`; a PowerShell `Start-Process` launcher was tried as a substitute and reverted
     (couldn't be shown to start the backend reliably).

     **2026-08-13 — it is ALWAYS the frontend, never the backend.** Across repeated full-suite
     runs that failed this way, every single one ended `backend=UP frontend=DOWN` (probed live,
     before and after each run). Don't spend time suspecting the backend.

     **The exit marker below is now trustworthy; before 2026-08-13 it was not.** `up.sh` opened
     these logs with `>`, so the restart that `e2e.sh` performs after a death truncated the very
     marker written by that death — guaranteed, every time, because `e2e.sh` auto-restarts a dead
     stack. The marker had never actually been read, and "no marker, so it was killed" was
     concluded from a log written *after* the event. `up.sh` now appends with a per-start banner
     and `e2e.sh` scopes its search to the last session, so **exit-vs-killed is an open question
     the next occurrence will answer** — read it, don't assume it.

     **2026-08-16 — `rc=127` does NOT mean "it exited on its own". Measured, not argued.**
     Killing the Vite process directly (`Stop-Process -Force`, a Windows `TerminateProcess` that
     touches nothing else) leaves the wrapper alive and records exactly `[[frontend exited
     rc=127]]` — reproduced three times, including via `down.sh`'s own kill. So an external kill
     of the child produces the identical marker a self-exit would. The same 127 also appears with
     **npm removed from the launch path entirely** (`up.sh` now runs `node
     node_modules/vite/bin/vite.js` directly), so the old "npm shim lost its console" reading
     cannot be right either. Treat `rc=127` as *no information* on exit-vs-killed; read the
     `mem-at-exit` line beside it instead.

     **2026-09-01 — the real cause was a bug in Node v24.15.0 on Windows, not the console**
     (`docs/incidents/2026-09-01-vite-dev-server-node-stack-corruption.md`). The 2026-08-18 entry
     below is history: its launch change stays, its explanation of the deaths is wrong.

     **2026-08-18 — believed solved, and the two readings above it are both wrong.** The process-group
     hypothesis was dismissed here on the grounds that "the wrapper surviving proves the group was
     never signalled". That inference does not hold: the wrapper writes its marker *after* npm
     returns, so it survives long enough to record a death it is itself about to share. And the
     memory reading is disproven outright — Windows has logged **zero**
     `Microsoft-Windows-Resource-Exhaustion-Detector` events *ever* on this host, commit sat at
     **49–60%** at every recorded death, and there were **zero** Application Error / Windows Error
     Reporting events in the death window (so node was terminated, not faulted, and not starved).

     What it actually is: **`setsid` is absent from stock Git-for-Windows, so `up.sh`'s `_detach`
     degraded to bare `nohup` — which leaves the child on the SAME CONSOLE as the shell that
     started it.** A console-wide CTRL event reaches every process attached to that console.
     Measured with a 1-second poll: `bash <- bash <- npm(node) <- cmd <- vite(node)` all vanished
     inside a single tick, which is what one console event delivered to all of them looks like.

     Note ancestry does NOT show this — the chain root is orphaned under *both* launch methods, so
     a parent walk cannot tell them apart. The discriminating property is console membership,
     measured directly via `AttachConsole`:
       - old `nohup` path  -> **HAS a console**  (shares console CTRL events)
       - `detach-launch.js` -> **NO console**    (`spawn({detached:true})` =
         `DETACHED_PROCESS` + `CREATE_NEW_PROCESS_GROUP`)

     **Fix: the frontend launches through `scripts/detach-launch.js`.** Three full suites then ran
     back to back with the *same* Vite pid still serving, against three deaths in the previous four
     runs. The backend is deliberately left on the old path — it already survives, and changing its
     launch is what got the PowerShell `Start-Process` attempt reverted twice.

     **Do not "simplify" the frontend back to `_detach`/`nohup`.** That is the bug, and it is
     invisible in a parent-process listing.

     It is **load-dependent, not deterministic**: the same stack survived several full runs and
     then died three in a row, and the surviving runs were the fastest. Concurrent CPU load
     (another suite, a lint, a vitest run) makes it markedly more likely — so **don't run
     anything else while a full suite is going**, and re-run a death before reading anything
     into the results.

     **You will not have to guess if it happens again.** `up.sh` wraps each server so its exit is
     recorded in its own log, and `e2e.sh` checks both ports *after* the run:
     - `[[frontend exited rc=N ...]]` present → the wrapper outlived the child. That is all it
       means — see the 2026-08-16 note above; `rc=127` in particular is produced by an external
       kill just as readily as by a self-exit.
     - `[[frontend mem-at-exit]] commit=…%` on the next line is the informative one. Commit charge
       at or near 100% points at host memory exhaustion (the leading candidate); a comfortable
       number there means look elsewhere. Free RAM on that line is deliberately shown alongside
       to make the divergence visible — it stays healthy while commit runs out.
     - Line absent and the process is gone → the wrapper died too, so something took out the whole
       tree; suspect another worktree or an external `taskkill`.

     **`bash scripts/deaths.sh` is the first thing to run when this happens.** Every exit from
     every worktree is appended to one shared ledger in the common git dir, with the memory state
     at that moment — so the question "it keeps dying, what do the occurrences have in common?" is
     answerable in one command instead of by hunting through per-worktree `.dev-logs/` that
     `worktree-cleanup.sh` may already have deleted. It prints a verdict: exits at ≥95% commit
     point at the host memory ceiling; comfortable commit means look elsewhere.

     `e2e.sh` fails the run with a loud message in that case, so a mid-run death can never again be
     mistaken for a batch of code regressions.
- Service-worker-dependent specs (cold boot, reload-while-offline) live in
  `offline-durability.spec.ts`, plus `history-full-refresh.spec.ts` in the `webkit-pwa` project
  (Safari's engine WITH the worker -- the default WebKit project blocks workers, so only here can a
  worker-only Safari bug like #431 show). They run via `cd e2e && npm run test:pwa`
  (`playwright.pwa.config.ts`, which builds + previews on port 3000 — needed for local CORS, since
  `vite preview`'s proxy forwards the browser's real `Origin`). They're excluded from the fast
  default project.

## Flakiness — where the record lives

- **`parity-active-loop` "correcting a just-logged set applies immediately" — FIXED 2026-08-18, and
  the lesson is about attribution, not the bug.** It failed ~3 of 8 runs in `lie-fi` and
  `hard-offline` at `afterReconnect`, showing the pre-edit value. It was recorded here as a *known
  open, pre-existing, server-side* data-loss bug. **All three of those were wrong**, and each wrong
  one came from stopping at the first plausible reading:
  - Not server-side. Querying the API directly (rather than reloading the page, which cannot
    distinguish "lost" from "not applied yet") showed `weight: 10` on the server in **every** run,
    including every failing one. The write always landed; only the client's cache was stale.
  - Not pre-existing. Measured like-for-like on one stack: **0/32 failures** with #181's two
    frontend files reverted, **13/32** with them restored. The earlier "identical rate on `main`"
    finding compared 8 runs against 8 and could not have resolved that.
  - Do not conclude "pre-existing" from a spec that predates the change, or "server-side" from a
    reload. Ask the server directly, and measure both sides on the same stack with enough runs to
    tell 0% from 40%.

  Root cause and the fix: `docs/incidents/2026-07-30-editing-queued-offline-set.md`. The durable
  guard is `queryClient.test.js`'s "EDIT_SET reconciles against the session the server reports" —
  this e2e is a race by construction, so it detects the bug but must not be the only thing pinning
  it.

- **E2E never runs in this repo's PR or branch CI.** `ci.yml` is `backend-ci` + `frontend-ci` only. The suite
  runs in GitHub in two places (see "Tiers" above): `worktrac-deploy`'s `deploy-lower.yml`
  (`e2e-critical` + `e2e-tests`) on every push to `lower` (`@critical`, Chrome), and THIS repo's
  `lower-e2e-nightly.yml` (everything, Chrome then WebKit -- here because scheduled workflows run
  from the default branch, and worktrac-deploy's is `production`, where any push deploys prod). Locally it runs via `scripts/e2e.sh`.

- **A green lower run is not evidence the suite is stable.** CI sets `retries: 2`, so a test that
  fails and then passes is recorded `flaky` while the run still reports success — the run-level
  conclusion carries no flake signal at all. Measured 2026-08-14 across the 51 runs then retained:
  **42 were green, and 38 of those 42 contained at least one flaky test.** Do not infer "the suite
  is fine" from a row of green checks.
- **Group parity flakes by test TITLE, never by location.** Every parity test reports its location
  as `support/parity.ts:124`, the line that creates it, so "parity.ts:124 flaked five nights" can be
  several different tests. It was, on 2026-11-22: four nights of `parity-exercise-create` in WebKit
  and one night of `parity-pr-celebration` in Chromium, with unrelated causes.
- **Per-test outcomes come from the `e2e-results-json` artifacts** (`results.json`, written by the
  `json` reporter — see `playwright.config.ts`). **Which one depends on the tier**: a lower deploy's
  `e2e-results-json` holds only `@critical`; the whole suite's history is the nightly's
  `e2e-results-json-nightly` (Chrome) and `e2e-results-json-webkit`. Before 2026-10-30 the per-deploy
  artifact held everything, so older flake history mixes the two. Read `stats.flaky` for the run, and each test's
  `status` / `retry` for which ones. `outcome: flaky` means "needed a retry", `unexpected` means
  "failed all attempts".
- **Don't scrape `playwright-report/index.html`.** The same data is in there, but only as a
  base64'd zip in an internal format with no compatibility promise. That is what had to be done
  before the `json` reporter existed; it is not the supported path.
- **Artifacts expire.** Once they do, that history is unrecoverable — there is no other copy. If
  you are investigating a flake, pull the artifacts you need *first*, before they age out.
- **Attribute before fixing.** Lower is shared and deploys queue, so a failure in a given run may
  belong to an earlier-queued merge. The specs are the deployed release's own (since 2026-12-23,
  worktrac-deploy PR 128; before that they were `main`'s, and could be newer than the image they ran
  against). See the attribution protocol in `.claude/skills/deploy-to-lower/lower-failures.md`.

## WebKit: the same suite in Safari's engine, at iPhone size

`E2E_ENGINE=webkit` swaps the one project for `webkit` (`devices['iPhone 15']`): the engine the App
Store app's WKWebView and Safari both run. **Never both projects at once** -- the lower Chrome job
runs a bare `npx playwright test`, so an unconditional second project would silently double it.

- **On lower it runs NIGHTLY** (`lower-e2e-nightly.yml`), after that night's full Chrome suite and
  never beside it, so lower's 5-DTU database never takes two suites at once. It moved there from
  every deploy on 2026-10-30; it was always non-blocking, so no gate changed. Its artifacts are
  `playwright-report-webkit` / `e2e-results-json-webkit`, as before.
- **Locally: `E2E_ENGINE=webkit bash scripts/e2e.sh`.** Playwright's Windows WebKit build needs a
  `zlib1.dll` this machine lacks; copying Git's (`C:\Program Files\Git\mingw64\bin\zlib1.dll`) into
  `%LOCALAPPDATA%\ms-playwright\webkit-<rev>\` fixes "Host system is missing dependencies".
- **Service workers are blocked in the WebKit project, and must stay blocked.** In WebKit,
  `page.route` cannot see a request that passes through a service worker, even one the worker
  doesn't answer (every `/api` call). Lower serves the production build, which registers one, so the
  first lower WebKit run had 8 "failures" that were all the real request slipping past a fault the
  spec thought it had injected (queued-write banners never appearing, mocked checkout and people
  responses ignored). Blocking matches local `vite dev` and the App Store app, neither of which has a
  worker. **What the worker changes in Safari is tested in `playwright.pwa.config.ts`, not here** --
  #431 (a reload on History never re-downloads it in Safari, because the worker-served page's
  navigation entry is named `/index.html`) is exactly the kind of bug only a worker shows.
- **It is phone-sized, so a failure is engine OR layout.** Before calling one a Safari bug, run it
  in Chrome at the same size (a temporary `chromium` project with `devices['iPhone 15']`): the help
  contents and the Trends "?" spec failed in both, so they were layout.
- **Specs it cannot drive skip on `isMobile`/`browserName`, each with its reason:** a mouse-driven
  dnd-kit drag (touch emulation doesn't deliver it), Tab to a link (Safari skips links by default),
  and two desktop-layout specs. `parity-best-volume-card` pages the strip by scrolling it on phones,
  since mobile WebKit has no wheel. `dialog-scroll-lock` checks the lock itself in both engines
  (body `overflow` from `body:has([data-scroll-lock])`) and keeps its real-wheel checks Chromium
  only: a `mouse.wheel` there failed every WebKit nightly attempt (2026-12-02). **A real WebKit bug gets its issue, and the annotation names it:**
  `test.fail(browserName === 'webkit')` when it fails every time (the job then flags the day it
  starts passing), `test.fixme` when it is intermittent -- a `test.fail` on an intermittent bug is a
  flaky test by construction. `history-sync`'s double download (#429) is the second kind: most local
  runs, never yet against lower.

## Connectivity helpers — use these, not ad hoc calls

`tests/support/offline.ts` (banner/outbox locators, `goHardOffline`/`goOnline`) and
`tests/support/faults.ts`:

- **`failNetwork`** — a rejected fetch. The **only** thing that drives lie-fi detection.
- **`failWithStatus`** — fulfils a real 4xx/5xx, so the server "answered" and the
  consecutive-failure counter resets. Does **not** trip lie-fi.

`context.setOffline()` cannot drive lie-fi at all — it needs request-level fault injection.

### `setOffline` does NOT survive into a document created after it

Measured 2026-08-14, both sides of one reload:

| Document | `navigator.onLine` | Event |
|---|---|---|
| Live, right after `setOffline(true)` | `false` | `offline` fired |
| Created by the reload that follows | **`true`, forever** | none |

CDP's `Network.emulateNetworkConditions` flips the renderer's network state and fires the
transition on documents that **already exist**; a document created afterwards starts life reading
`true`, and since nothing transitioned there is no event to correct it. Requests still genuinely
fail — so **a spec that reloads while offline is testing lie-fi, not hard offline**, and the app
correctly shows the connection-trouble banner rather than the offline one.

**Reloading while offline? Use `keepHardOfflineAcrossReload(page)`** (`support/offline.ts`)
alongside `setOffline(true)`. It pins `navigator.onLine` false for later documents, which is what a
genuinely offline device reports and what `applyPersistedPin()` seeds `onlineManager` from. It
**cannot be undone**, so don't use it in a spec that reconnects and reloads again.

This cost four days: the cold-boot spec was recorded as a known pre-existing failure, then
diagnosed a second time as a product bug in `offlineMode.js` — a coherent theory that fit every
piece of static evidence and was refuted by twenty seconds of in-page measurement. **Probe the
harness with `addInitScript` before concluding the app is wrong.** See
`docs/incidents/2026-08-14-cold-boot-offline-spec-measured-liefi.md`.

## Parity specs: one assertion body, every connectivity mode

`tests/support/parity.ts`'s **`forEachConnectivityMode`** emits one test per mode (online,
lie-fi, hard-offline, pinned-offline) from a single spec, so "this behaves the same regardless of
connectivity" is a test result rather than a comment. Use it for any user-visible flow.

Phases, in order — `setup` runs **online**, everything after runs **in the mode**:

| Phase | Runs | For |
|---|---|---|
| `setup(page, request)` | online | `registerHousehold`, server-side seeding. Returns state passed to every later phase |
| `navigate(page, state, ctx)` | in-mode | Screen navigation. **Not `setup`** — entering pinned-offline routes through App Settings, so `setup`'s screen is gone |
| `act` / `assert` | in-mode | The action, then the parity claim |
| `afterReconnect` | after restore + outbox drain | That the write actually reached the server |

- **The restore runs after `assert`, never in a `finally`.** A failure ends the test and its context,
  so there is nothing to restore — and a restore that runs anyway can hang (pinned-offline leaves
  through the banner, which an open dialog covers) and REPLACE the real error with its own
  (`docs/incidents/2026-11-02-late-live-session-answer-splits-workout.md`).
- **`assert` must not branch on `ctx.mode`.** If it needs to, that is a real divergence and belongs
  on the register in `.claude/rules/resilience.md`, not in an `if`.
- **Assert the *result*, not the sync chrome.** The outbox badge, "Saving…" and the offline banner
  legitimately differ by mode — those belong in `offline-outbox` / `offline-mode` /
  `intermittent-errors`, not a parity spec.
- **`pinned-offline` is arranged via the App Settings toggle** (`pinOfflineViaSettings`), not the
  trouble banner, because the banner needs three consecutive request failures to appear — i.e. a
  write, the very thing under test. The banner's own path stays covered by `intermittent-errors`
  and `connectivity-transitions`.
- **A parity test that could pass vacuously guards nothing.** Verify a new one fails when you break
  a single mode, before trusting it.
- **A retrying matcher cannot assert "this was never shown".** `toHaveValue('')` and friends poll
  until they pass, so a wrong value that self-corrects is simply waited out. The exercise-switch
  parity spec passed against the unfixed code for exactly this reason; it now samples the field on
  every animation frame and asserts the bad value was never among them. Reach for frame sampling
  whenever the claim is about a transient rather than a settled state — it also needs no per-mode
  timing knowledge, which a short fixed timeout would.
  - **Sample for a fixed TIME, and read only after it has passed.** Read the moment the screen it
    watches appears, a sampler may hold one frame or none: WebKit drew a frame every ~60ms locally
    and slower on a loaded runner, and in a degraded mode the screen is instant. That is how
    `parity-exercise-create`'s "> 0 samples" guard failed in the nightly WebKit run most nights
    from 2026-11-18, and how its "never painted" claim had covered a single frame. It now watches
    `PICKER_WATCH_MS` after the dialog closes and the assert waits for the watch to finish. To
    test a sampler against a slow runner, slow `requestAnimationFrame` with an init script (each
    callback behind a 300ms `setTimeout`): the old read failed 12/16 that way, the fixed one 0/16.
  - **Never judge a CSS transition by counting frames or by its largest per-frame step.** Both are
    the runner's frame rate, not the app's: lower's WebKit runner drew ~25 frames a second, and the
    one slow frame that is the resize itself carried 80% of a correctly easing 280ms glide.
    Frames are fine for "never moved the wrong way"; to prove "a glide, not a jump", catch the
    transition (`transitionrun` + `getAnimations()`), hold it at `currentTime` 0 and halfway, and
    measure there (`modal-keyboard-hold.spec.ts`'s `catchGlide`).
    `docs/incidents/2026-11-26-modal-glide-counted-frames-in-webkit.md`.
- **Inside `expect.poll`, bound every read and catch its errors.** A callback that THROWS ends the
  poll at once (Playwright doesn't retry it); one that never returns uses up the whole window and
  leaves nothing to report. `historyConvergence.ts` had both: lower answered one GET /history in
  41s, the 20s check timed out with an empty reason, and its bare `catch` would have swallowed a
  thrown error too. It now gives each read 6s, treats a failed read as one failed attempt, and
  names what an attempt was still waiting on.
- **Verify in every mode, not just the degraded ones.** A stale-paint bug can be invisible
  offline (where `derivedSummary` resolves synchronously from the warmed cache) and very visible
  online (where it lasts a round trip). Checking only the offline modes would have concluded there
  was no bug.
- **`waitForOutboxDrain` is the only sanctioned "the write reached the server" gate, and neither UI
  signal alone is one.** `useOutboxCount` stops counting a write once it is a plain in-flight first
  attempt, which also fires the instant a paused write resumes — so gating on the banner text by
  hand lets a reload land with the write still in the outbox, and whatever renders next came from
  `restoreOutbox`'s replay, not the server. That made three of four parity modes pass vacuously
  (`docs/incidents/2026-08-12-provisional-live-session-restored-as-fresh.md`). Pairing it with
  "Saving…" was then assumed to close that gap and **does not**: that row state exists only for
  optimistic LOG_SET rows, so an in-flight EDIT_SET/DELETE_SET/note/favorite is invisible to both.
  The helper now also waits for backend **writes** to go quiet, measured from Playwright's request
  events.
- **Wait on writes, not on all `/api/` traffic.** The first cut of the above waited for any API
  request to settle, which meant waiting out `offlineCacheWarm`'s prefetch fan-out on every call —
  it roughly doubled suite wall-clock, and two consecutive full runs then died to the
  load-dependent Vite death. Reads say nothing about whether the outbox drained; filter to
  non-GET/HEAD.
- **A setup that writes online and then reads it back must drain first, and must guard on a value
  only the SERVER can produce.** On lower a write takes ~800ms and later writes (an End) queue
  behind it serially, so a setup that just clicks on can return with its baseline still in the
  outbox. Locally that never shows (~5ms round trips). The trap is that the obvious guard passes
  anyway: the Log screen's **Best card** folds in still-saving sets (`effectiveBest` over
  `pendingBeforeSession`, which includes a create from an already-ended workout), so
  `getByText(/\(135 lb × 5\)/)` is satisfied by the in-flight write itself and proves nothing. The
  **Last time** card is only ever filled by a server summary. `waitForOutboxDrain` after the
  writes, then a Last-time guard — this cost `parity-pr-celebration`'s bodyweight spec 14 of 68
  lower runs. To reproduce lower's timing locally, `delayNetwork(page, API_ONLY, 750)` in setup
  (400ms was not enough).
- **A `fixmeModes` entry is a hypothesis, not a diagnosis.** Recording a found divergence instead of
  blind-patching is right, but confirm the reproduction measures what it claims before reasoning
  from *which* modes it names — the 2026-08-12 entry's mode list was an artifact of how long each
  mode's run happened to take relative to the persister's 1s throttle.

## A plan change reaches every backend replica within ~2s — not on the next request

Each replica caches who-may-do-what per login. The replica that changes a plan evicts its own
cache at once; the others replay the change from the access invalidation log on their next poll
(`AccessInvalidationPoller`, every 2s). So **a reload straight after `setBillingPlan` can be
answered by a replica still holding the old status**, and the app asks `/me` only during a load, so
that answer stands until the next reload. Lower ran two replicas for the 2026-11-02 test window and
`member-login-pause` failed in both engines on exactly this. A single local replica never shows it.

- **After a plan change that a signed-in MEMBER must see** (paused / resumed), reload until the new
  state shows: `member-login-pause.spec.ts`'s `reloadUntil`. Asserting on the first answer tests
  which replica the load balancer picked.
- **Wait for a positive signal before asserting an absence.** `toHaveCount(0)` passes on a page
  that hasn't drawn anything yet, which is how the paused screen arriving a beat later got past
  the old spec.
- An OWNER is never paused, and a plan set before the member logs in is not cached yet, so most
  `setBillingPlan` callers need none of this.
- To reproduce it locally, answer every `/me` for 3s after the change with the body from before it
  (`page.route`). The old spec failed 6/6 that way; it passes with `reloadUntil`.

## Households: signed up over the API, not through the screens

`registerHousehold` runs before nearly every test. Since 2026-12-23 it sends the sign-up requests the
screens send (register, the emailed code, confirm) straight to the API, saves the session, and opens
the app. The household is the same because the same server code makes it. That saves about a second a
test on a busy machine.

- **It waits for every `/api` request the app sends on opening.** Without that, the picture parity spec
  failed 4 of 24 runs with no connection: it went offline while the exercise library was still
  coming. The screens had hidden that, because answering the welcome took longer than the requests.
  All nine were still unanswered, or not even sent, when the first version returned.
- **So a spec that holds or changes one of those requests before registering passes
  `throughScreens: true`** (`search-library-loading`, `parity-session-recap`,
  `routines-save-during-first-load`), or the wait never ends.
- **Two specs need the time the screens take, and also use them:** `offline-durability` reloads and needs
  the service worker already installed; `boot-watchdog` needs the once-a-second watchdog to have seen the
  app painted. The second only fails against a production build, so try a helper change against
  `npm run preview` as well as the dev server.
- A second sign-up in one browser uses the screens by itself: clearing the first household's saved data
  is the app's job, not the helper's.
- `household-setup.spec.ts` compares what the two ways leave on the server and on the device.
- The screens stay covered by `log-workout` (`@critical`), `onboarding-tour`, `new-user-polish`,
  `verification-code-paste`, `billing-onboarding-order`, `password-signing-in` and `live-email-canary`.

## ⚠️ Cross-file coupling: the test email pattern

`tests/support/auth.ts`'s `registerHousehold` generates
`huddle+e2e-<timestamp>-<random>@starner.co`. The backend's `TestDataCleanupService`
(`CURRENT_EMAIL_PATTERN` = `huddle+%@starner.co`, `LEGACY_EMAIL_PATTERN` = `e2e-%@example.com`)
holds **independently-maintained copies of that literal** — they are not derived from a shared
constant. **They must always change together.**

Switched from `e2e-<...>@example.com` on 2026-08-02: that IANA-reserved domain could never resolve,
so every e2e registration bounced and counted against the sending domain's ACS reputation.

- `EmailProperties.e2eNoopRecipientPattern` (set only in local/lower, inert in production) makes
  `EmailService.send()` skip the real ACS call for addresses matching the **`huddle+e2e-` prefix**,
  returning a synthetic `"noop-<uuid>"` messageId. Everything above that one network call still
  runs for real, so the send is still fully visible in the audit trail.
- **`live-email-canary.spec.ts` is the one spec that triggers a real ACS send** — its
  `huddle+livewiretest-...` address deliberately falls outside the no-op pattern. It can't just
  assert the UI reached `/app/log` (the code is cached synchronously, independent of the async
  send); it polls `GET /api/auth/test/email-outcome` to read the real
  `VERIFICATION_EMAIL_SENT`/`FAILED` event back.
- `registerHousehold`'s optional `emailOverride` exists for that spec only — **every other call
  site keeps the default-generated address**.

## Never drive the weight/reps steppers by hand — use `logSetAt`

**The race this used to guard against is fixed in the app** (2026-08-12): the draft is stamped
`source: 'user'` once typed, and only an exercise change or a set actually being added may re-seed
over it, so a settling summary can no longer stomp a typed value between `setStepper` and the "Log
set" click. `logSetAt`'s polling is now **defensive, not load-bearing**.

It stays the sanctioned helper anyway — **don't hand-roll stepper driving and don't reintroduce a
spec-local copy.** It still commits both fields together and waits for the new `Set N` row before
returning, which keeps specs deterministic, and it is the single place to change if this ever
regresses.

The history is worth knowing, because it is how a product bug hid inside test infrastructure for
four days: `computePrefillDraft` re-seeded whenever the summary / today's sets changed, which could
land after `setStepper` verified its value and before the click, logging the set at the prefill
instead of the target. Locally the queries return in milliseconds so the race was almost never
lost — a full green local suite, red only against a deployed backend, which is how it took lower
red on 2026-08-08. It surfaced **somewhere other than where it went wrong**: a 315×2 deadlift
logged as 0×2 is no longer a PR, so what you saw was a missing "New PR!" celebration.

**A helper that polls around a product behaviour is a bug report.** File it against the app rather
than hardening the helper and moving on. See
`docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`.

**A spec that logs at the prefill without setting a weight is logging a *bodyweight* set** (weight
0), because `comparableLb` switches to comparing reps at zero. That is fine where the number is
incidental (`parity-active-loop`) and wrong where it isn't — `offline-reads` sets 45 explicitly for
exactly this reason. Decide which you are before leaning on the default.

`support/exercises.ts`'s **`logSetAt`** is the only sanctioned way to log a set at a specific
weight/reps. It re-verifies both steppers together before submitting (a re-seed stomps both, so a
drifted reps value also catches a drifted weight) and waits for the new `Set N` row afterwards, so
the re-seed that write triggers has fired before the next call types anything. **Don't call
`setStepper` directly to log a set**, and don't reintroduce a spec-local copy of this helper.

## Locator gotchas

- **The first click after a dnd-kit drag is swallowed — wait ~150ms.**
  `AbstractPointerSensor.handleStart` adds a document-level capture-phase `click` →
  `stopPropagation` listener, and `detach()` removes it on a **50ms `setTimeout`** (so the drag's
  own synthetic click can't be read as a tap). Playwright can drop and click again well inside
  that window, and the click is eaten **with no error**: actionability passes, the click
  "succeeds", and the handler never runs. It presents as "my onClick broke after a drag". A real
  person cannot drop and reach another control in 50ms, so **this is a test-timing artifact, not a
  product defect — don't "fix" it in the app.** `routine-reorder.spec.ts` waits it out; this is one
  of the few places a fixed `waitForTimeout` is the honest tool, because what is being waited out
  is a fixed timer in a dependency with no observable signal to poll.
- **`expect(await someAsyncRead()).toEqual(...)` does not retry.** A gated write commits and then
  refetches, so a list re-renders a beat after the action — a one-shot `toEqual` over a plain array
  captures the pre-refetch order and fails with correct data read too early. Use
  `expect.poll(() => read()).toEqual(...)`. (`locator.count()` doesn't auto-wait either, which
  fails the same way but quieter: it reports a short or empty list rather than throwing.)
- **In mobile WebKit, Playwright's scroll does not reach the page until the next input event.**
  After `scrollIntoViewIfNeeded()` (or the scroll inside `click()`) the page's own
  `getBoundingClientRect()` still reads the old position, and stays there until something is
  pressed, which is usually the click itself. So whatever the scroll causes happens DURING the
  press. On History that is `content-visibility: auto` blocks being drawn for the first time and
  swapping their estimated height for their real one; Safari has no scroll anchoring, so the button
  slid 60px between press and release, the click went to the card around it, and its handler never
  ran (#440, 4/40 locally). To tap something far down a list in WebKit: scroll from INSIDE the page
  (`el.scrollIntoView({ block: 'center' })`), wait for it to keep its position for a few frames
  (`history-long-list.spec.ts`'s `holdsStill`), check it is wholly on screen, then click. Not
  polling around a product bug: a person's tap arrives after the scroll, not with it.
  `docs/incidents/2026-11-21-history-tap-slid-away-in-webkit.md`.
- **Use `exact: true` with `getByText`.** Toast and confirm-dialog text embeds item names, so
  substring matches collide and throw strict-mode violations.
- New visible UI text that repeats an existing name (e.g. a link containing an exercise name) can
  break unrelated specs elsewhere on the same screen. Put the repeated name in an `aria-label`,
  not visible text.
- `new RegExp(email)` breaks on the `+` in `huddle+e2e-...` addresses — escape it.
- **Before measuring pixels inside a Modal, ask the browser whether its entrance animation is
  done — two `boundingBox()` reads that agree prove nothing.** Until the first frame paints, a
  CSS animation holds the element at its `from` keyframe (a sheet: a full sheet-height below where
  it settles), and on a slow runner back-to-back reads both land there. The date-picker header
  spec took that as "settled" and flaked on lower with a ~490px "jump" on its first page. Poll
  `el.getAnimations().length === 0 && getComputedStyle(el).transform === 'none'` on the dialog
  instead (the transform check also covers an animation that hasn't started yet). **Also poll the
  scrim (`dialog.parentElement`) for `getAnimations().length === 0`**: a dialog that outgrows the
  space below where it opened (rows added, a smaller window) glides up by a `padding-top`
  transition, and a drag started mid-glide used stale handle positions (`routines.spec.ts`). To reproduce a
  suspected case, hold the clock with CDP `Animation.setPlaybackRate({ playbackRate: 0 })` across
  the open and release it a few hundred ms later.
- **An in-page frame sampler must read `textContent`, never `innerText`.** `innerText` applies CSS,
  and the Log screen's card labels are `text-transform: uppercase` — so it reads "LAST TIME", a
  match on "Last time" never fires, and the sampler reports "never saw it" against the unfixed
  code. `parity-stale-summary-record.spec.ts`'s Last-time sampler passed vacuously for exactly this
  reason until it was run red-first. (Playwright's own `getByText` matches the DOM text, so it is
  unaffected — this bites only hand-written `page.evaluate` checks.)

## Cleanup

A global teardown (`tests/support/globalTeardown.ts`) calls `DELETE /api/admin/test-data` after
every **local** run, calling again while the reply says `complete: false` (one call works for at
most ~40s). It's deliberately a no-op against any non-`localhost` `baseURL`, and never fails the
run — cleanup is hygiene, not a correctness gate. Lower cleans itself instead: `TestDataRetention`
deletes test data older than **14 days**, so a household a lower run (or the barrage) needs for
longer than that will not be there (`admin-portal.md`).
