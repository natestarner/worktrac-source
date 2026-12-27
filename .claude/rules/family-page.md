---
paths:
  - "frontend/src/components/family/**"
  - "frontend/src/utils/familyPage.js"
  - "frontend/src/utils/familyPage.test.js"
  - "e2e/tests/parity-family-page.spec.ts"
---

# The Family page

What a household that trains together has done, on its own page in the account menu (Nate,
2026-12-27). The story, what Nate decided and what waits: `docs/architecture/family-page.md`.

- **Nobody is ranked.** People stay in the household's order. No count beside a name, no most or least,
  no streak one person can break for the rest, no zeros. A person's progress is against their own
  start, a PR against their own best; two people are never side by side on one exercise.
- **Never on it: body weight, check-ins, workout notes.** Nothing a sign-in couldn't already open by
  tapping each name (`visiblePeople`).
- **"Together" is certain or it isn't said.** Only routine runs sharing a group key
  (`HistoryRunDto.groupKey`, or a waiting set's `routineRun.groupKey`), with two or more of them among
  the people on this device. Never from two workouts at the same time.
- **Who gets it is `familyAccess.js#showsFamily`, asked by the menu item and the page both**: two or
  more people, a sign-in that sees everyone, not Pro. Don't add a second test.
- **A menu item only**, first in the account menu, with the house. No tab, no card on another screen, no
  widget, and never a cluster of circles (it competes with Huddle's mark).
- **It asks the server for nothing of its own.** Everything is worked out in `utils/familyPage.js` from
  each person's `useStatsFromHistory`, so it is the same page with no signal. A workout started
  together must read as together before it syncs (`runsIn`; `parity-family-page.spec.ts`).
- **On Free with earlier workouts saved** it is the same page over the window, said once by
  `HistoryWindowHeading`. First times, milestones and "a year ago" are left out there (`full`), because
  they would be guesses. No locked cards and no offer.
- **Words:** never "community", "train together" as a pitch, or "share". "A fresh week", not an empty
  state.
- A family goal, favorites, and a page for a trainer's clients are not built. Each needs Nate's yes,
  and the goal needs a table.
