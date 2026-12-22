# Step 3: local e2e

## e2e — the only pre-merge e2e gate. Follow this exactly.

**Never run `npx playwright test` directly. Always go through `scripts/e2e.sh`.** This is not a
style preference — it is the difference between a five-minute gate and an hour of chasing
phantom regressions, which has happened. Raw playwright:
- defaults to `http://localhost:3000`, which for **any worktree other than the primary `main`
  checkout** is either nothing or *a sibling session's stack* — you silently test the wrong app;
- has no idea the dev server died mid-run, so you get ~60 red specs across unrelated files
  (`smoke.spec.ts` among them) that read exactly like a code regression.

`scripts/e2e.sh` resolves this worktree's own ports, starts-or-reuses a readiness-gated stack,
and **after the run tells you if the stack didn't outlive it**.

**Use two separate tool calls.** The Vite dev server has a known, still-unresolved habit of dying
partway through a long suite, and the one surviving correlation is `up.sh` sharing a shell
invocation with the run (see the `KNOWN UNRESOLVED` block in `scripts/up.sh`):

```bash
bash scripts/up.sh      # call 1: starts this worktree's stack, waits until both answer
bash scripts/e2e.sh     # call 2: reuses that healthy stack and runs the suite
```

Pass extra args after `--`, e.g. `bash scripts/e2e.sh -- --grep "@smoke"`. Use
`bash scripts/e2e.sh --restart` after **backend** changes — `mvn spring-boot:run` has no
hot-reload, so a reused backend still serves the code it booted with. Vite does hot-reload, so
frontend edits are picked up by a reused stack.

Prerequisites:
- Local SQL Server up: `docker start worktrac-sqlserver` (host port **1434**, not 1433).
- `E2E_TEST_SUPPORT_KEY` exported (value is `app.email.test-support-key` in
  `backend/src/main/resources/application-local.yml`). `e2e.sh` fails fast if it's missing.
- `ACS_EMAIL_CONNECTION_STRING` / `ACS_EMAIL_SENDER_ADDRESS` set — local registration calls the
  real ACS email API even though the helper reads the code back via the test-support endpoint,
  so without them **every** spec that registers a household fails at registration.

## Then the service-worker suite — `offline-durability.spec.ts`

This one needs the **backend up but the frontend port free**, which no single script does — so
stop only the frontend, by PID:

```bash
bash scripts/up.sh                                       # both up; note the ports it prints
netstat -ano | grep ":<FRONTEND_PORT>" | grep LISTENING  # find the vite dev PID
powershell.exe -NoProfile -Command "Stop-Process -Id <pid> -Force"
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:<BACKEND_PORT>/actuator/health   # expect 200

cd e2e && FRONTEND_PORT=<FRONTEND_PORT> VITE_BACKEND_ORIGIN=http://localhost:<BACKEND_PORT> \
  npm run test:pwa
```

**Do not use `down.sh` here** — it stops the backend too, and these specs need it. And the preview
must take *that same* frontend port, not a free one: `worktree-env.sh` sets
`CORS_ALLOWED_ORIGINS` to exactly one origin, and `vite preview`'s proxy forwards the browser's
real `Origin`, so any other port is refused. `playwright.pwa.config.ts` starts its own
`vite preview` with `reuseExistingServer: false`, which is why the dev server has to be out of the
way first.

**All should pass (7, with 2 skipped: the Chrome-only touch specs in `history-full-refresh`).** Treat any failure here as yours. (One of them was recorded as a known
pre-existing failure from 2026-08-10 to 2026-08-14. It wasn't rot and it wasn't the app — the
harness was measuring lie-fi, because `context.setOffline` does not survive into the document a
reload creates. See `docs/incidents/2026-08-14-cold-boot-offline-spec-measured-liefi.md`.)

Specs that **cannot** run in the default project: they need the production service worker, which
`vite dev` does not provide, so `playwright.pwa.config.ts` builds + previews instead. Its
`chromium-pwa` project runs `offline-durability.spec.ts`, the regression tests for two of the most
expensive incidents in `docs/incidents/` -- an ended workout coming back to life, and a
create-then-log-set deadlocking the outbox across a reload mid-lie-fi. Its `webkit-pwa` project runs
`history-full-refresh.spec.ts` in Safari's engine WITH the worker, which is where #431 lived.

Until 2026-08-09 nothing ran them: not the default local gate, not branch CI (which has no
Playwright at all), and not this runbook. **Run them whenever the change touches
`frontend/src/lib/**`, `frontend/src/hooks/**`, the service worker, or anything persisted.**
They take a couple of minutes because of the production build.

**Reading the result — do this before believing any failure:**
1. If `e2e.sh` printed the "⚠️ The frontend/backend died during this run" banner, the failures
   above it are **not** yours. Re-run from a fresh `bash scripts/up.sh` in a separate call.
2. Many unrelated specs failing at once — especially if `smoke.spec.ts` is among them — is that
   same symptom even without the banner. Check `curl localhost:<FRONTEND_PORT>` before debugging.
3. A **single** spec failing, or a small set that **changes between runs**, is this repo's known
   local worker-contention flake (`offline-reads`, `multi-person`, `intermittent-errors` are the
   usual names). Confirm by re-running that spec alone before treating it as a regression.

**Leave the stack running** — step 12 may need it, and `/stop-local` is the teardown. If you do
tear down, use `bash scripts/down.sh`: killing the launching shell command is not enough, since
`mvn spring-boot:run` and `npm run dev` both fork processes that outlive their parent, and
leftovers hold file locks that block worktree removal in step 13.
