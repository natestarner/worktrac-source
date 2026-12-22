# Loop 5: look fixes before release

Branch: `worktree-feat-look-fixes-before-release` · PR: (draft, to come) · Worktree:
`.claude/worktrees/feat-look-fixes-before-release`
Brief allows /deploy-to-lower after a clean round: no (the brief doesn't say so; stop at green CI
and ask Nate)
Migration approved by Nate: none needed (the plan expects none; stop and ask if one turns up)

## Plan (as received)

Claude Doc "Loop 5: look fixes before release":
https://claude.ai/artifact/JohtaVNmTGCz4RacojNKVf (mockups:
https://claude.ai/artifact/UoHMzZgWw3uiYjnGwZDFpf). Base: main at 557464f.

35 fixes: N1-N12, N14, N15, N17-N32 (Dec 21 fix list) plus L1, L2, P1, P2, P4 (Dec 21 regression
report). Out of scope: N13 (bottom tabs, side rail) and N16 (drill-in top bars), both moved to the
bottom-tabs hand-off.

Rules from the brief: no sync or retry timing changes (L1 is a finding first). Keep it simple.
Compile-only during rounds. Stop after three failed rounds.

## Decisions and pushback

- (critique pending Duet's pasted plan)

## Out of scope (flagged, not built)

- N13, N16 (bottom-tabs work).

## Seeded for testing

- (to come)

## Rounds

(none yet)

## Status

Worktree and notes file created 2026-12-21; waiting for Duet's pasted plan before the critique.
