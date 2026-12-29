---
paths:
  - "e2e/**"
---

# E2E (Playwright) rules

Each rule's full story, measurements and reproductions are in `docs/architecture/e2e-reference.md`
(same headings): **read it before changing harness code or diagnosing a flake.** Narrative:
`docs/architecture/testing.md`.

## Tiers

| Tier | What | When | Blocks? |
|---|---|---|---|
| Pre-merge | Whole suite (`bash scripts/e2e.sh`) + `npm run test:pwa` | before every merge | Yes |
| Per merge on lower | **`@critical`** + every new or changed spec file | every lower deploy | **Yes** |
| Nightly on lower | Whole suite, Chromium then WebKit | `lower-e2e-nightly.yml`, 09:00 UTC | Reports |
| On demand | Barrage, mobile flows | by hand | No |

- **`@critical` means "if this breaks, the app is broken for people".** Keep it small; new specs are
  untagged. Parity specs take `critical: true` or a list of modes.
- Changed specs are selected by FILE (`select-changed-e2e.sh`), never `--only-changed`, and burn in 3
  times. Fix a burn-in flake warning then. No "new" tag; never `--grep-invert @critical`.
- E2E never runs in this repo's PR CI.

## Running

- **Always `bash scripts/e2e.sh`, by RELATIVE path from the worktree you mean**, never
  `npx playwright test`. Prefer `up.sh` and `e2e.sh` as two invocations. Pass `--restart` after backend
  changes.
- Scale with `E2E_WORKERS=<n>`, not `--workers`. Sharded jobs set `E2E_LOAD_WORKERS`.
- **Before believing a failure**, look for the "died during this run" banner, then run
  `bash scripts/deaths.sh`. Scattered unrelated failures, `smoke.spec.ts` included, mean the stack.
- Don't run anything heavy beside a full suite. `rc=127` tells you nothing; read `mem-at-exit`.
- **Don't change how the frontend launches** (`scripts/detach-launch.js`); `nohup` was the bug.
- An overloaded backend presents as "offline" (15s aborts). Suspect load first when a connectivity
  assertion fails in an unrelated spec.
- Don't use `--workers=1` to decide whether a failure is real. Read the failure.
- Keep `READ_COMMITTED_SNAPSHOT`, the pool of 40 and the raised local limits.
- Service-worker specs run only in `playwright.pwa.config.ts`.

## Flakes

- **Attribute before fixing**: lower is shared (`.claude/skills/deploy-to-lower/lower-failures.md`).
- A green lower run isn't proof of stability (`retries: 2`). Read `stats.flaky` in the
  `e2e-results-json*` artifacts, not the HTML report. Download before they expire.
- Group parity flakes by TITLE; they all share one location.
- "Pre-existing" and "server-side" need evidence: ask the server directly, and compare enough runs on
  one stack.
- **A helper that polls around a product behavior is a bug report** against the app.

## WebKit (`E2E_ENGINE=webkit`, iPhone size)

- Never both projects at once. Service workers stay blocked there.
- A failure is engine OR layout: try Chrome at that size first.
- A real WebKit bug gets an issue, named by `test.fail` (always) or `test.fixme` (intermittent).

## Connectivity

- `failNetwork` (rejected fetch) is the only thing that drives lie-fi; `failWithStatus` doesn't.
  `setOffline` can't.
- **`setOffline` doesn't reach a document created after it.** Reloading offline? Use
  `keepHardOfflineAcrossReload(page)`; it can't be undone. Probe the harness before blaming the app.

## Parity specs (`forEachConnectivityMode`)

Use for any user-visible flow. `setup` runs online; `navigate`, `act`, `assert` in the mode;
`afterReconnect` after the drain.

- **`assert` never branches on `ctx.mode`**: a real difference goes on `resilience.md`'s register.
- Assert the result, not the sync chrome. No restore in a `finally`.
- **Prove a new one fails when you break a single mode.** Verify all modes, online included.
- **A retrying matcher can't prove "never shown"**: sample frames for a fixed TIME, read after it, and
  read `textContent`, not `innerText`. Don't judge a transition by frame counts; hold it with
  `getAnimations()`.
- Bound every read inside `expect.poll` and catch its errors.
- **`waitForOutboxDrain` is the only "it reached the server" gate**, not the banner or "Saving…". Wait
  on writes, not all `/api/` traffic. A spec that asks the server itself right after a tap calls `watchWrites(page)`
  before the first tap.
- A setup that writes then reads back drains first and guards on a value only the SERVER can produce
  (the Last time card, not Best). `delayNetwork(page, API_ONLY, 750)` imitates lower.

## Plan changes take ~2s to reach every replica

For a signed-in MEMBER, reload until the new state shows (`reloadUntil`). Wait for a positive signal
before asserting an absence.

## ⚠️ The test email pattern is copied, not shared

`registerHousehold`'s `huddle+e2e-…@starner.co` and `TestDataCleanupService`'s patterns **change
together**. `EmailProperties.e2eNoopRecipientPattern` skips real sends for that prefix. Only
`live-email-canary.spec.ts` sends for real or uses `emailOverride`.

## Households

**`registerHousehold` signs up over the API, then opens the app and waits for its first load.** Pass
`throughScreens: true` when the spec is about signing up, or holds a request the app sends on opening.
`household-setup.spec.ts` keeps the two ways equal; `log-workout.spec.ts` keeps the screens `@critical`.

## Logging sets

**`logSetAt` is the only way to log a set at a given weight and reps.** No hand-driven steppers or local
copies. Logging at the prefill without a weight logs a bodyweight set.

## Locators

- `getByText` with `exact: true`. Put repeated names in an `aria-label`. Escape `+` in emails.
- `expect(await read())` and `locator.count()` don't retry: use `expect.poll`.
- Wait ~150ms after a dnd-kit drag: the next click is swallowed. A test artifact, not an app bug.
- In mobile WebKit, scroll from inside the page and wait for it to hold still before tapping far down.
- Before measuring in a Modal, wait for its animations AND the scrim's to finish.

## Looking around by hand

`node e2e/tools/test-windows.mjs start --target lower` opens seven signed-in people (family, trainer and
client, Plus, Free), each in their own window. Never ask Nate for windows or passwords. Always `stop` it.

Cleanup runs after local runs only; lower deletes test data older than 14 days.
