# How the app moves at its key moments

Nate asked on 2026-12-29 whether the app could look and feel more premium by moving well. They picked every moment
below from playable samples before it was built. What a press, a hover and a sheet do is in `design-system.md`, "Motion".

## The rules

1. **Never in the way.** A button works from the first frame, and the next tap never waits. A moment that is
   interrupted simply ends.
2. **It ends as the page React drew.** Nothing is left behind: no node, no style, no changed text. So a moment that
   fails, or can't play, shows the finished screen.
3. **Reduce Motion, or no Web Animations: nothing runs**, and the finished screen is there at once.
4. **It moves the app's own things**: the number, the weights, the card. Not something made up for the occasion.
5. **One curve from start to end for each thing that moves.** A chain of eased pieces stops at every joint, which reads
   as jerky (Nate, on the first welcome).
6. **Only transform, opacity and clip-path, on plain elements.** Safari repaints an SVG's own circles on every frame.
7. **Once.** A page opened again, or scrolled past again, is still.

## One mechanism: `lib/motion.js`

`playMotion(compose, { slower })` gives `compose` a `Play`: several movements on one clock. `play.move`, `play.from`,
`play.tween` (a counting number), `play.when`, `play.add` (a node that is gone at the end), `play.undo`. It returns the
way to stop it. `useArrival` plays one when something is first shown. `settle()` ends whatever is playing, for code that
needs the page as it will be. `animate` is the same
for a single movement that must outlive its moment. Don't call `element.animate` anywhere else.

`slower` stretches a whole moment. Nate asked for the first samples "a couple ticks longer", so most run at 1.25 to 1.35.

## The moments

| Moment | Where | What it does |
|---|---|---|
| A new PR | `shared/prMotions.js` | Each kind of PR has two or three versions of its own, one at random, never the same twice in a row. A best that stood `STOOD_DAYS` (60) gets the big one, kept for that. With no old best to compare with, or the phone on its side, the number only counts up. The number is cream until it passes the old best |
| A first set ever | `shared/huddleMotion.js` | The mark's four circles come straight in. No turning, and no confetti: the card promises that for next time |
| Finishing a workout | `shared/finishMotion.js` | The card builds, a family's cards are dealt, and End files the card into History |
| Finishing a program | `shared/finishMotion.js` | The workouts count up, and each lift climbs from where it started |
| Logging a set | `log/openSetRow.js` | The list makes room and the set slides into it |
| Trends | `trends/chartMotion.js` | The line draws to today, the weeks grow |
| A program's week | `programs/tickMotion.js` | The last workout ticks itself off |
| Adding a shared routine or program | `routines/addedMotion.js` | The dark cover settles into the page of your copy, its pictures moving to their new places |
| Switching people | `layout/usePillGlide.js` | The raised pill glides over in a fifth of a second. Their screen is there at once and never fades: this happens many times in a workout |

## Easy to get wrong

- **A set's row is keyed by `setRowKey` (`lib/setIdMap.js`), not by its id.** The id changes when the server answers,
  and a row drawn anew cuts its own opening short.
- **Adding crosses two routes.** `leaveCover` copies the cover on the way out and `useSettledIn` picks it up on the page
  that opens, if that is at once. The page's own photo is still being read from the cache then, so the one already drawn
  on the cover stands in. A cover whose photo never came shows drawings: those aren't matched to a photo.
- **The pill under the glide has a background transition.** Put back without switching it off, the pill would fade in
  from nothing after the glide.
- **Judge it on a build** (`vite build`, `vite preview`). The dev server drops frames.

Tests: `motion.test.js`, `prMotions.test.js`, `huddleMotion.test.js`, `tickMotion.test.js`, `e2e/tests/motion.spec.ts`.
