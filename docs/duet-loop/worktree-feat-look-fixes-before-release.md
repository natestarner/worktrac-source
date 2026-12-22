# Loop 5: look fixes before release

Branch: `worktree-feat-look-fixes-before-release` · PR: https://github.com/natestarner/worktrac-source/pull/732 · Worktree:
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

Critique sent 2026-12-21 (Duet's pasted plan arrived via Duet's session; this session has no tool
that posts to the "huddle" project, so Nate relays).

- **N15, the saving.** Web: computed from `planCopy.js`'s `PRO_BANDS` prices, the client's one copy
  of the configured prices (marketing specs pin them against for-trainers.html; Stripe holds price
  ids, not amounts). Every band is 16.7% today, so it reads "Save 17%", computed for the band
  selected. iPhone: the store channel only gets StoreKit's `displayPrice` STRING
  (`PurchasesPlugin.swift`), so a real saving can't be computed without a native change (expose
  `product.price`) and a new iOS build; parsing localized strings is fragile, and Apple's tiers give
  other storefronts other ratios. **Proposed: no saving badge in the store channel this loop**
  (fail closed, like the rest of the store UI); the native price field is a follow-up for the next
  iOS build. Store prices stay StoreKit's strings, no web prices, no link out, the auto-renew fine
  print stays. -> QUESTION for Duet/Nate.
- **N15, Plus.** `PRICING.YEAR.savings` ("Save 39%") is hard-coded today. Out of scope; flagged.
- **N17.** Recommend the two selects stay native `<select>` drawn as menu buttons (appearance off,
  chevron, our tokens): keeps the iOS wheel and native accessibility. A hand-built menu is a new
  focus/keyboard component for two filters. -> QUESTION.
- **N14.** `frontend-core.md` says every App Settings choice is `SegmentedToggle`. Switches need a
  new shared `Switch` primitive (`role="switch"`, 44px target); lb/kg and 3-way choices stay
  `SegmentedToggle`. Detail pages as routes (`/app/settings/<id>`) with the existing `BackLink` +
  `useGoBack`, so Back works; N16's top bars stay out of scope. Rule file updated to match. FYI.
- **N32.** A bodyweight exercise's added-weight field is named "Added (lb)" today, not
  "Weight (lb)"; it keeps that name when shown. Hidden, it logs 0 (bodyweight), as today's default.
  Shown when last time or this workout had added weight, or once tapped this visit. -> CONFIRM.
- **N27.** Google's own button has no "Connect" text; today "Connect" falls back to "Sign in with
  Google". `continue_with` is a Google-approved text, and "Continue with Apple" an Apple-approved
  title. "Connected" is drawn as our own row (logo + Connected), never as Google's button.
- **N7.** "No routines of their own" must not include "routines never loaded on this device"
  (register row: that state says "Routines need a connection the first time."). Derived each
  visit, no persisted state.
- **Merge permission.** Duet's text says squash-merge once Duet passes a round; Nate's brief for
  this loop doesn't grant `/deploy-to-lower`, and merging IS a lower deploy. I stop at green CI and
  ask Nate unless he says otherwise.
- **L1.** Read-only investigation of `logLiveSet`'s statements and the retry path; finding goes
  here, no code change.

## Out of scope (flagged, not built)

- N13, N16 (bottom-tabs work).

## Seeded for testing

- (to come)

## Rounds

(none yet)

## Status

Worktree and notes file created 2026-12-21; waiting for Duet's pasted plan before the critique.
