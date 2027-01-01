---
name: deploy-to-lower
description: Ship the current worktree's branch to the lower environment — document, test (incl. e2e), open+merge PR, then monitor the automated lower deploy to green.
---

# /deploy-to-lower

Ship the change on the **current worktree's branch** all the way to the **lower**
environment. Run this only when the user explicitly invokes it (after their own local
testing). A yes in Duet's brief doesn't count. Once invoked, run **fully autonomously** through all steps below and **auto-fix**
failures — subject to the guardrails.

Four steps have their detail in a file beside this one. Read it when you reach the step, not before:

| Step | File |
|---|---|
| 1. Document requirements | [documenting.md](documenting.md) |
| 3. Local e2e and the service-worker suite | [local-e2e.md](local-e2e.md) |
| 12. A red `e2e-tests` on lower | [lower-failures.md](lower-failures.md) |
| 13. Removing the worktree | [cleanup.md](cleanup.md) |

If the session was compacted partway through, read this file again before carrying on: only the
start of a long skill is kept.

## Guardrails (always apply)

- **Bounded retries:** at any gate, attempt an auto-fix at most **3 times**; if still failing,
  **stop and report** with the error, the run/PR links, and what you tried. Never loop forever.
- **Never force-push. Never bypass branch protection.** Every path to `main` — including any
  automated fix after merge — goes through a PR with `backend-ci` + `frontend-ci` green.
- **Never run a destructive git command on a dirty tree.** `git reset --hard`, `git checkout -- .`
  and `git clean -fd` all destroy uncommitted work **permanently** — `git reflog` recovers
  commits, not edits that were never committed. Run `git status --short` first; if it is not
  empty, `git commit` or `git stash` before doing anything that moves the branch. This bit a real
  run on 2026-08-08: three finished fix edits were wiped by a `git reset --hard origin/main` used
  to re-point the worktree after a squash merge — see [lower-failures.md](lower-failures.md) for what to do instead.
- **Code failures → auto-fix. Infra/secret/config failures → stop and report** (e.g. Azure
  auth, missing GitHub secret, container-app not found, GHCR pull creds). You cannot fix those.
- Operate on the **current branch only**. Confirm you are in the intended worktree/branch and
  that `gh auth status` is authenticated before starting. Abort if the branch is `main`.
- Resolve repo owner dynamically: `OWNER=$(gh repo view --json owner -q .owner.login)`. The
  deploy repo is `$OWNER/worktrac-deploy` (same owner as this source repo).

## Pipeline facts (so the steps below are accurate)

- **A PR runs `ci.yml`; a push to a branch without one runs nothing**, so open a draft PR to get CI.
  Jobs: `backend-ci` (every backend test, split over three `backend-tests` runners; skipped when that
  exact backend passed in the last 7 days) + `frontend-ci`
  (Vitest + build). On a PR that ships anything, `docker-build-pr` also builds and scans the backend
  image and keeps it, with the frontend and marketing builds, as artifacts for main to promote. **Playwright e2e does NOT run in branch/PR CI** — step 3's local e2e run
  is the only pre-merge e2e gate.
- `main` is **branch-protected**: merge requires a PR with required checks `backend-ci` +
  `frontend-ci` green. You cannot push to `main` directly.
- On merge to `main`, `resolve-tested-build` (`scripts/resolve-tested-build.sh`) checks whether
  the merged code is byte-for-byte what the PR's CI built and tested. If so (the normal case:
  "Protect main" requires up-to-date branches), the test jobs skip their work and `docker-build`
  pushes the **PR's** image (still Trivy-scanned, still blocking), ~1.5–2 min. If not, the run
  log says why and it builds and tests from scratch as before (~10 min). Either way it then runs
  `promote-to-lower`, which **pushes the image tag + frontend build to the `worktrac-deploy`
  repo's `lower` branch**.
- That push triggers `worktrac-deploy`'s **`deploy-lower.yml`** → jobs
  `deploy-backend-lower`, `deploy-frontend-lower`, `smoke-tests`, `e2e-critical` (2 shards),
  `e2e-changed` (every new or changed test, burned in), `e2e-tests` (merges the shards; the gate
  for both). This is where the lower deploy + lower smoke/`@critical`/new-test e2e actually happen (expect **~5 min**, more on an Azure cold start). The whole suite runs on
  lower nightly instead (`lower-e2e-nightly.yml`; `e2e-tests.md`, "Tiers").
- Lower URLs: frontend `https://app.dev.huddle.fitness`
  (`https://black-flower-0c9bf9d0f.7.azurestaticapps.net`), backend health
  `https://api.dev.huddle.fitness/actuator/health`.
- **Lower is a single, shared, mutable environment — deploys serialize but don't gate on
  green.** `deploy-lower.yml` has a `concurrency` group, so if another worktree's deploy is
  already running, this one **queues** rather than overlapping (no two `e2e-tests` runs ever
  hit the same lower DB at once). But the slot releases the instant a run finishes, **pass or
  fail** — a red run is never held open waiting for a fix, and merges to `main` are never
  blocked by it. Since `main` is linear, lower always converges to the latest merged commit
  regardless. This means: **treat a lower e2e failure as possibly not yours** — see step 12's
  attribution protocol before fixing anything.

## Runbook

### 1. Document requirements
Ensure the change is summarized where it belongs before shipping:
- If this change makes or alters a decision, record it where `CLAUDE.md`'s "Where new documentation
  goes" says. Looks and wording go in `docs/brand/standard.md`, "Decided".
- Document the change to the narrowest place that fits, and review the end-user handbook. **Read
  [documenting.md](documenting.md)**: it has the routing, and the two handbook questions the PR body
  must answer.
- Draft the PR body now (what changed + why + how verified) — reuse it in step 9.

### 2. Add / update tests (including e2e)
- Backend JUnit, frontend Vitest, **and Playwright e2e** under `e2e/tests/`.
- Any new endpoint or user-facing feature needs coverage (CLAUDE.md testing rule). Add e2e
  for user-visible flows; update specs whose assertions the change breaks.

### 3. Run all tests locally

`bash scripts/test-backend.sh related` and `cd frontend && npm run lint && npm test` first — both are cheap and catch most
things before you spend minutes on a stack. **Don't run the whole backend suite here**: it takes ~20
minutes on this machine, and the PR runs all of it in a few and must pass before merging.

#### e2e — the only pre-merge e2e gate

**Already passed on this exact code?** If the whole suite passed on this same commit, with a clean tree
and nothing merged in since, don't run it again: say when it passed and go on. The same goes for the
service-worker suite.

**Read [local-e2e.md](local-e2e.md) and follow it exactly.** In short: never run
`npx playwright test` directly, start the stack and run the suite in two separate calls, run the
service-worker suite when the change touches `frontend/src/lib/**`, `frontend/src/hooks/**`, the
service worker or anything persisted, and check whether the stack died before believing a failure.

```bash
bash scripts/up.sh      # call 1
bash scripts/e2e.sh     # call 2
```

### 4. Resolve issues
Fix any failures from step 3; re-run until green (bounded retries). If a failure is
environmental (e.g. Docker/SQL not available locally) and not a code defect, report it.

### 5. Commit to the branch (never main)
Commit on the current worktree branch with a Conventional Commit message
(`feat(scope):` / `fix(scope):` / `refactor:` / `docs:` / `test:`). Never commit to `main`.

### 6. Push the branch to remote
Before pushing, confirm the branch name is clean (`git branch --show-current`) —
`EnterWorktree`'s auto-generated names (e.g. `worktree-fix+scope-description` when a
`/`-containing name was requested) aren't suitable as the PR's branch; rename first if
needed: `git branch -m <old> <new>`.

`git push -u origin <branch>`, then open the PR as a draft if there isn't one (step 9's `gh pr create`
with `--draft`) — the PR is what triggers `ci.yml` (`backend-ci` + `frontend-ci`).

**Then check for overlap with your other open PRs** — the one case the tiers leave thin. Your
step-3 e2e run tested this branch WITHOUT another in-flight change; once both merge, lower runs
only `@critical` on the combination until that night's full suites.

```bash
gh pr list --author @me --state open --json number,title,headRefName,files \
  -q '.[] | select(.headRefName != "<branch>") | {number, title, files: [.files[].path]}'
git diff --name-only origin/main...HEAD
```

No shared files: carry on, say nothing. Shared files: name the other PR and the files, and ask
whether to wait for it to merge, or to go ahead and, once it lands, update this branch and re-run
the e2e specs that cover those files locally. **Never wait on your own** — it's the user's call.

### 7. Ensure branch CI passes
Watch that run to completion, e.g. `gh run watch <run-id> --exit-status` (find it with
`gh run list --branch <branch> --limit 1`). Confirm both jobs are green.

### 8. Resolve CI issues
On failure: read logs (`gh run view <run-id> --log-failed`), fix, commit, re-push, re-watch
(bounded retries).

### 9. Merge to main (via PR — required)
- `gh pr create --base main --head <branch> --title "<conventional title>" --body "<from step 1>"`
  (skip create if a PR already exists; `gh pr ready <pr>` if it is a draft).
- Wait for required checks: `gh pr checks <pr> --watch` until `backend-ci` + `frontend-ci` pass.
- Merge: `gh pr merge <pr> --squash` (squash keeps conventional-commit history clean).
  **Do NOT pass `--delete-branch`**: that flag makes `gh` try to check out the base
  branch (`main`) locally afterward, which fails with
  `fatal: 'main' is already used by worktree at ...` every time, since this project's
  workflow always keeps `main` checked out in the primary working directory while you
  work from a worktree. If you see that error, don't retry the merge command — check
  `gh pr view <pr> --json state,mergedAt` first; the merge itself likely already
  succeeded via the API before the local git operation failed, and retrying just
  reports "already merged."
- Delete the remote branch explicitly instead: `git push origin --delete <branch>`.

### 10. Ensure post-merge CI/CD completes
Watch the `main`-push run (`gh run list --branch main --limit 1`): `resolve-tested-build`,
`backend-ci`, `frontend-ci`, `docker-build` (image + Trivy scan), `promote-to-lower` — all green.
`resolve-tested-build`'s notice says which path it took; a "Full build" notice is not a failure,
only slower. If it
fails on a code issue, auto-fix via a **new branch → PR → merge** (bounded); you cannot push
`main` directly. If Trivy fails on a real HIGH/CRITICAL, patch/upgrade the flagged dependency
(don't narrow scan scope).

### 11. Ensure the deploy repo was invoked
Confirm `promote-to-lower` pushed to `worktrac-deploy`'s `lower` branch and that the deploy
workflow started:
`gh run list -R $OWNER/worktrac-deploy --workflow=deploy-lower.yml --limit 1`.

### 12. Ensure lower deploy + smoke/e2e pass

**Fast path — one call to watch, one call to triage.** `gh run watch` streams a lot of output for
little signal; prefer polling the job rollup, which is what you actually need:

```bash
# Watch to completion, then print just the job verdicts.
gh run watch -R $OWNER/worktrac-deploy <run-id> > /dev/null 2>&1
gh run view -R $OWNER/worktrac-deploy <run-id> \
  --json status,conclusion,jobs \
  -q '{status, conclusion, jobs: [.jobs[] | {name, conclusion}]}'
```

All must be green: `deploy-backend-lower`, `deploy-frontend-lower`, `smoke-tests`, the two
`e2e-critical` shards, `e2e-changed`, and `e2e-tests` (which merges the shards and is the gate).
This run tests the `@critical` tier (~50 tests) plus every test this change added or modified
(`e2e-tests.md`, "Tiers"), so it is done in a few minutes. **Report any "flaked during burn-in"
warning on the run** -- a new test that needed a retry passed the gate, but it isn't stable yet.

**The whole suite, in Chrome and in WebKit, runs nightly** (`lower-e2e-nightly.yml`), not here.
Don't wait for it to call the deploy done. If the change is risky enough to want it now, dispatch it
after this run is green — it waits for any lower deploy to finish before it starts:

```bash
gh workflow run lower-e2e-nightly.yml   # in THIS repo (worktrac-source)
```

Its failures are triaged on their own (the morning after, or by the nightly Claude routine if one
is set up), not under this command.

If `e2e-tests` is red, get the failing spec names in **one** call before doing anything else —
that list is what the attribution protocol below operates on:

```bash
gh run view -R $OWNER/worktrac-deploy <run-id> --log-failed 2>/dev/null \
  | grep -oE '›[^›]+\.spec\.ts:[0-9]+:[0-9]+ › .*' | sort -u
```

Lower e2e runs against the **deployed** app, not a dev server, so the local dev-server death in
step 3 has no analogue here — a red `e2e-tests` is either a real regression or someone else's
(see attribution below). Do not port local-flake reasoning to it.

**On an `e2e-tests` failure, don't assume it's yours.** Lower is shared, so the failure can belong
to an earlier merge. **Read [lower-failures.md](lower-failures.md) before writing any fix**: it says
how to attribute the failure, claim it, and start the fix branch without losing work.

If the failure is infra/secret/config rather than code, stop and report regardless of
attribution — you can't fix those either way.

### 13. Report & clean up
- Report a summary of what shipped, with links: the source `main` Actions run, the
  `worktrac-deploy` `deploy-lower.yml` run, the `playwright-report` artifact, and the lower
  URLs above.
- Cleanup: remove the local worktree and leave the primary working directory on a clean, up-to-date
  `main`. **Read [cleanup.md](cleanup.md) first**: removal half-succeeds on Windows, and git reports
  squash-merged branches as unmerged.
