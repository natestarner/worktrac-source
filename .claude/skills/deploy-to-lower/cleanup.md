# Step 13: removing the worktree

- Cleanup: the remote branch was already deleted explicitly in step 9; remove the local
  worktree (`ExitWorktree` with `action: remove`, or `git worktree remove`) now that it's
  merged, and leave the primary working directory on a clean, up-to-date `main`
  (`git -C <primary> pull --ff-only`).
- If worktree removal fails with a "busy"/"in use"/"resource busy" error, a local process
  from step 3.4 is still holding a file handle open in the worktree — find the orphaned
  `java`/`node` process rooted at the worktree's path (e.g. inspect running processes'
  command lines) and kill it before retrying the removal.
- **`ExitWorktree`/`git worktree remove` routinely half-succeeds on Windows**: it unregisters the
  worktree (so `git worktree list` looks clean and a retry says *"is not a working tree"*) while
  leaving the directory — and its ~180 MB of `node_modules` — on disk. Always confirm with
  `ls .claude/worktrees/`, and `rm -rf` the leftover directory if it's still there.
- `ExitWorktree` may also refuse with *"has N commits"* and name the branch by its **original**
  name if you renamed it in step 6. That count is the squash-merge false positive above — verify
  with `git diff origin/main --stat` (empty = merged), then pass `discard_changes: true`.
- Local branches from this run won't delete with `git branch -d` after a squash merge for the same
  reason; use `git branch -D` once the diff check confirms they're merged. Leave any branch you
  did not create alone — a sibling session may be mid-task on it.
