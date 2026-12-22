# Step 12: a red `e2e-tests` on lower

**On an `e2e-tests` failure, don't assume it's yours — another worktree's deploy may have
queued behind this one (or just ahead of it) and surfaced the same red first.** Because lower
is shared and deploys only serialize (see the pipeline fact above), a failure here can belong
to whichever merge *first* introduced it. Work through these three steps, in order, before
writing any fix:

1. **Attribute by diff against the previous run.** Pull this run's failing specs (`gh run
   download -R $OWNER/worktrac-deploy <run-id> -n playwright-report`, or `gh run view -R
   $OWNER/worktrac-deploy <run-id> --log-failed`) and the **immediately preceding**
   `deploy-lower.yml` run's failing specs (`gh run list -R $OWNER/worktrac-deploy
   --workflow=deploy-lower.yml --limit 2` to find its run-id, then the same commands against
   it). **A spec failing in both runs is pre-existing — it belongs to whatever merge is
   already ahead of yours on `main`; skip it, don't fix it here.** Only a spec that's newly
   failing (absent from the previous run's failures) is this deploy's to fix. If every failing
   spec here already failed in the previous run, there is nothing for this `/deploy-to-lower`
   invocation to fix — report that upstream and stop (don't re-fix someone else's in-flight
   failure).
2. **Claim ledger, for the case two deploys land too close together to diff cleanly** (the
   "previous run" was still green when both started). Run these `gh issue`/`gh label` commands
   with **no `-R`** — unlike the `worktrac-deploy` run/log commands above, these target the
   current source repo (this skill always runs from inside a source-repo worktree, which `gh`
   resolves automatically). Before starting a fix on a genuinely net-new failing spec: `gh
   issue list --label lower-red --search "<spec-file-name> in:title" --state open`. If an open
   issue already claims that spec, **skip it** — another session is already on it; don't
   duplicate the work. Otherwise claim it yourself: `gh label create lower-red --color d73a4a
   --force` (idempotent, creates the label the first time this is ever used, harmlessly no-ops
   after), then `gh issue create --title "lower-red: <spec-file-name>" --label lower-red --body
   "Claimed by an in-progress /deploy-to-lower run fixing this lower e2e failure."`. Reference
   that issue number in the fix PR's body (`Closes #<n>`) so it closes automatically on merge,
   releasing the claim.
3. **Fix only what step 1 attributed to you**, via a new PR to source `main` (bounded retries,
   same as step 10), which re-triggers the whole promote→deploy chain. A failure attributed to
   an earlier merge is not yours to fix here — if it's still red after that earlier merge's own
   fix should have landed, report it rather than fixing it yourself under this invocation.

   **Starting that fix branch — the exact sequence, because the obvious move is wrong.** Your
   worktree is still on the branch that was just *squash*-merged, so its commits are not
   ancestors of `main` even though their content is. `git log origin/main..HEAD` therefore looks
   like unmerged work, and `git status` may be dirty if you started editing before re-branching.
   Do this:

   ```bash
   git status --short                        # MUST be empty -- commit or `git stash` first
   git fetch origin main
   git checkout -b <fix-branch> origin/main  # safe: no-op on the tree when content already matches
   ```

   **Do not use `git reset --hard origin/main` for this.** It is the move that suggests itself
   (the branch "looks behind"), it is not needed — `checkout -b` from a clean tree does the whole
   job — and it silently and permanently destroys uncommitted edits. Sequence matters: re-branch
   **first**, then write the fix. If you already wrote the fix, commit or stash it before
   re-branching, then `git cherry-pick`/`git stash pop` onto the new branch.

   Verifying a squash-merged branch really is merged (before deleting it or removing the
   worktree): `git diff origin/main --stat` being empty is the check that works — `git log
   origin/main..HEAD` and `git branch -d` both report false positives after a squash merge.
