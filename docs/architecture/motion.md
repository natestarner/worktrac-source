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
| Finishing a program | `programs/programFinishMotion.js` | The weeks land on each other, ticked off, and open into the card; or a barbell gets its plates, week by week, and goes overhead with the card under it. Nate liked both (2027-01-01): a program with a barbell exercise gets either at random, any other gets the weeks. Four boxes or plates at most, so a long program groups its weeks. Then the numbers count up and each lift climbs from where it started. On a phone on its side, and for the second person of two, only that last part |
| Logging a set | `log/openSetRow.js` | The list makes room and the set slides into it |
| Trends | `trends/chartMotion.js` | The line draws to today, the weeks grow |
| A program's week | `programs/tickMotion.js` | The last workout ticks itself off |
| Adding a shared routine or program | `routines/addedMotion.js` | The dark cover settles into the page of your copy, its pictures moving to their new places |
| Right after registering: "Day 1" | `onboarding/dayOneMotion.js` | The 1 falls from the top of the screen and lands with its weight, the three exercise drawings hop, the light comes on behind it, and on either button the card flies into Log. The tour offer is on the same card |
| Right after upgrading: "Unlocks" | `billing/unlockMotion.js` | Six padlocks snap open, the first ones with time to look and the rest in a run, and each tile lights up; the plan's name in the logo stays gray until the last. Done lifts the screen away |
| Switching people | `layout/usePillGlide.js` | The raised pill glides over in a fifth of a second. Their screen is there at once and never fades: this happens many times in a workout |

## The two special ones

Nate called the welcome and the upgrade "two of the most special moments", and turned down several versions of each:
circles that turn, "too jerky", confetti, little stories. They chose these from ten rough sketches (2026-12-30), and asked
that both carry the Huddle logo. So, for both:

- **The finished screen is what React draws** (`WelcomeModal.jsx`, `PlusCelebration.jsx`). The motion puts the padlocks on
  and takes them off, so with Reduce Motion nobody sees a lock.
- **Unlocks names everything the plan turns on** (Nate: "I want them to feel like it was worth it"). The tiles are in
  `planCopy.js`, each with the features behind it, and `PlusCelebration.test.jsx` holds them against `planFeatures.js`: a
  feature added to a plan fails there until it is said. Nothing that is free anyway, or not released, is on it.
- **Every picture has several colors** (Nate: "Only one image has color though and I like that. Could you liven the others
  up as well"). They are in `UnlockPictures.jsx`, in the people's colors, a shade lighter.
- **The AI tile shows the logos of Claude, ChatGPT and Grok**, from `AiAppLogo.jsx`, unaltered: Nate's call on 2026-12-30,
  knowing that OpenAI's and Anthropic's brand pages ask for permission first. Nothing on it suggests a partnership.
- **A tile says one short line** ("Client reminders"), so the picture has the room.
- **They look like the PR card**: its charcoal, its soft button (never a solid orange block on dark), Huddle's drawings on
  cream.
- **A tile's words never go away.** The light comes on behind them; only the padlock and the picture change places.
- **Their buttons are there from the first frame, dimmed, and work.** A tap anywhere else only finishes the movement.
- **Focus lands on the dialog, not on a button** (`hooks/useDialogFocus.js`). Coming from a typed code or a payment page,
  the browser would otherwise draw a focus ring around that button through the whole moment.
- They fit a 320 by 568 phone, a phone on its side and an iPad with the way out on the screen: `motion.spec.ts`.

## Easy to get wrong

- **A set's row is keyed by `setRowKey` (`lib/setIdMap.js`), not by its id.** The id changes when the server answers,
  and a row drawn anew cuts its own opening short.
- **Adding crosses two routes.** `leaveCover` copies the cover on the way out and `useSettledIn` picks it up on the page
  that opens, if that is at once. The page's own photo is still being read from the cache then, so the one already drawn
  on the cover stands in. A cover whose photo never came shows drawings: those aren't matched to a photo.
- **The pill under the glide has a background transition.** Put back without switching it off, the pill would fade in
  from nothing after the glide.
- **Judge it on a build** (`vite build`, `vite preview`). The dev server drops frames.

Tests: `motion.test.js`, `prMotions.test.js`, `huddleMotion.test.js`, `tickMotion.test.js`, `WelcomeModal.test.jsx`, `PlusCelebration.test.jsx`, `e2e/tests/motion.spec.ts`.
