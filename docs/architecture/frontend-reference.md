# Frontend invariants: full reference

The complete reasoning behind the frontend rules: what was tried, what broke, who decided and which
test pins it. The short rules that load while editing are in `.claude/rules/`: `frontend-core.md`,
`frontend-styling.md`, `frontend-cache.md` and `frontend-boot.md`. Change a rule there first, then
record the story here.


Applies to all frontend source. Full narrative: `docs/architecture/frontend-state.md`,
`docs/architecture/offline-mode.md` and `docs/architecture/design-system.md`.

Style: JavaScript/React, **2-space** indentation, linted by oxlint (`npm run lint`).

## Styling: use the tokens and the primitives

Every value the UI draws with is a token in `frontend/src/index.css`. **A raw literal in a
component is the bug** — that's how 17 font sizes, 13 radii and 8 one-off shadows accumulated.
Full reasoning: `docs/architecture/design-system.md`.

- **Reach for a primitive before writing a style object.** `Button` (with `variant`/`size`), `Card`,
  `Input`, `IconButton`, `SectionLabel`, `EmptyState`, `BackLink` in `components/shared/`. At most
  **one** `variant="primary"` visible per screen.
- **Every search field is a `SearchInput`** (`Input` + a "Clear search" `IconButton` while there is
  text): the Log search, the routine builder's add screen, History/PRs' filter. The X never takes
  the focus (its mousedown is cancelled, so the keyboard stays up), and a Tab-focused X hands focus
  back to the field. Don't hand-roll another X, and don't lean on the browser's
  `::-webkit-search-cancel-button` (hidden app-wide in `index.css`).
- **A `Button` mid-action is `aria-disabled` + `aria-busy`, never natively `disabled`, and its
  label goes transparent, never `visibility: hidden`.** A focused button that becomes `disabled`
  drops the focus to `<body>`, outside the open Modal, and Modal hears Escape only on its dialog:
  Copy to... stopped closing on Escape (1.5 test pass). A hidden label took the button's
  accessible name away while it saved. The click guard is a ref in `Button.jsx`; Playwright counts
  `aria-disabled` as disabled, so e2e clicks still wait a save out. Every App Settings choice is
  `SegmentedToggle` (six hand-rolled copies, one of which told a screen reader what was selected),
  **except an on/off choice, which is the `Switch` primitive** (`role="switch"`, Duet loop 5, N14).
  App settings is a list (`/app/settings`) with a page per setting (`/app/settings/<id>`: units,
  privacy, muscles, offline, rest, steppers, tags, ai, data); the ids are addresses other screens
  link to, so don't rename them.
- **Every "← Back" link is a `BackLink`, and its `onClick` is `useGoBack()`**, never a bare
  `navigate(-1)`. That does nothing when the screen is the first entry in history (the App Store
  app relaunching on the screen iOS killed it on, a deep link in a fresh tab); `useGoBack` goes to
  Log then, reading React Router's `history.state.idx` (a second link on its row is its `aside`, a
  `ForwardLink`). There were four hand-rolled recipes — 13px and 15px, 12/16/22px below, three of
  them 17px tap targets. Its 40px target overhangs the text with a negative block margin so the row
  is only as tall as the words; don't "fix" that back into a plain 40px box, which reads as ~10px of
  extra margin above and below.
- **An account page is a full page with a `PageTopbar`** (`screenTitle.js#isAccountPage`: Profile, App settings and its
  settings, Plan & billing, Help, Contact us). Nate, 2026-12-30: with the row of names over it, Profile read as the
  picked person's, so these work like the routine builder: `app-shell--searching` hides the names, the tabs and the
  workout bar, and the sticky bar holds Back and the page's name. Three things follow. They are never kept as a person's
  last tab (a tap on a name would open App settings). `--sticky-chrome-clearance` is the bar's height there. And the
  sign-up pill has nowhere to land when a trainer's first page is billing, so it leaves with its page
  (`pillIntoApp.js#leaveWith`). Pages about people (Family, Body weight, Check-ins, Clients) keep the names and
  a `BackLink`.
- **Anything interactive should carry `className="pressable"`** for the hover treatment and the
  colour/shadow transitions, and it must reach the 44px touch target (`sm` variants and `.icon-btn`
  at 40px for dense rows). This app is used on an iPad mid-workout.
  - **Press feedback and the focus ring are global and need no class.** `button:not(.pressable)`
    gets the `:active` scale, and `:where(button, a, input, …):focus-visible` gets the ring. That
    asymmetry is deliberate: the rule *stripping* iOS's tap feedback
    (`-webkit-tap-highlight-color: transparent`) applies to every button, while `.pressable` reached
    only ~40 of ~100 — so sixty controls, including the exercise chips on the most-used screen,
    acknowledged a tap with nothing. A replacement for a browser default has to have the same
    reach as the thing it replaces. So a control that forgets `.pressable` is missing polish, not
    missing feedback.
- **Vertical gaps follow the rhythm table** in `design-system.md` ("Vertical rhythm"): heading →
  content `--space-2`, control → control `--space-3`, card → card in a list `--space-3`, controls
  block → content `--space-6`, content block → block `--space-5`. Shared components (`ExerciseFilterBar`) carry no outer margin, so each
  caller sets the gap around them.
- **Pick the right accent token.** `--color-accent` is 3.44:1 as small text and **fails AA** — use
  `--color-accent-text` for text, `--color-accent-strong` for small filled buttons, and
  `--color-accent` only for fills behind large bold text, borders, icons and the focus ring.
- **One set format per place, from `utils/formatSet.js`.** Set pills stay compact ("185lb×5",
  dense rows, and ~40 e2e selectors read them); every caption, title and record line is spaced
  (`formatSetSpaced`: "185 lb × 5"). One exception: the player's two-per-row tiles write a target tight
  (`formatTarget(..., { tight: true })`), or it doesn't fit beside its check at 320px. Whole-number totals go through `formatWhole` (a shared
  `Intl.NumberFormat`: "2,400 lb"), never a bare `Math.round`. The 1.5 test pass found all three
  mixed on one screen.
- **`--color-faint` is not a text colour.** Dividers, inactive glyphs and dashed borders only; body
  copy and empty states use `--color-muted`.
- **A person's circle is `PersonCircle`, by `personId`** (Duet loop 6). Its color is `people.color`, one
  of the 18 in `utils/personColors.js`, and `usePlayPeople` is where a screen that needs the hex itself
  asks. Never pick a color by someone's place in a list: it moved whenever somebody was removed. The
  place is only the fallback for a person saved with none. The keys are also `PersonColor.java`'s, in
  the same order; each hex clears 4.5:1 under white, so a new one must too.
- **Never recolour the mark's four circles** (`#E8734A` orange, `#F2A65A` amber, `#F2EDE1`
  cream, `#B5542D` rust). **Cream is one of them, not a surface token** — it was
  `var(--color-surface)` once and rendered a near-black hole in dark mode. The geometry lives once,
  in `huddleMarkGeometry.js`; `HuddleMark` (static) and the login screen's `AnimatedLockup` both
  draw from it, and `AnimatedLockup.test.jsx` pins it to the lockup asset. Don't draw a third copy.
- **`AnimatedLockup`'s wordmark is static; only the circles move**, and they pass *behind* it. Its
  first render is the finished logo (reduced motion, no rAF and a failed effect all leave that on
  screen), its box comes from the asset's own viewBox (`brand-lockup-size.spec.ts` measures it),
  and it ignores the pointer so a circle in flight can't eat a tap on the form. The one exception
  is a transparent rect over the resting box: a tap there replays the walk-in from frame 0. Keep
  the hit area to that box, never the overflowing SVG.
- **A screen-filling box uses `var(--viewport-min-height)`, never `100vh`.** In the App Store app
  the body is padded by the status bar (`--safe-top`), so `100vh` scrolls by exactly that much.
  `check-design-primitives.sh` (§6) fails the build on a bare `minHeight`/`height` of `100vh`.
- **The UI accent is deliberately NOT the mark's orange.** `#E8734A` is 2.93:1 on
  `--color-bg` and 3.01:1 under white, so it fails as a border, a focus ring and a button
  fill. `--color-accent` is that hue darkened until it passes. Don't "correct" it.
- **The mark's hairline follows the GROUND, not the theme.** `--brand-mark-hairline` is
  `#bdb6af` on light and `transparent` on dark, which is right for any ground that follows
  `prefers-color-scheme`. A ground that stays light in **both** schemes (today only
  `.plan-badge--plus`) must pass `HuddleMark`'s `hairline` prop explicitly, or the cream circle
  loses its outline in dark mode and dissolves into the pill.
- **The lockup SVGs in `assets/` carry a cropped `viewBox`** so the header keeps `height: 52`.
  Re-exporting them from the kit's own canvas silently shrinks the mark and grows the header
  — see `docs/brand/README.md` before touching them.
- **Inputs must stay at `--text-md` (16px)** or iOS Safari zooms the viewport on focus. Two e2e
  specs assert the computed value.
- **Pair shadows with the hairline**: `box-shadow: var(--shadow-3), var(--elevation-hairline)`. A
  black shadow alone is invisible on a dark surface.
- **Guard `:hover` with `@media (hover: hover)`** — without it iOS sticks the hover state after a tap.
- **New `position: fixed` chrome needs `env(safe-area-inset-*)`**, or it sits under the home
  indicator in the installed PWA.

### The sticky chrome: what's in the box decides what can paint over it

`AppShell` renders **one** `position: sticky` box (`.app-chrome`) and chooses what goes in it by
household size: the tab bar always; the person bar only at two or more people, where it's a
switcher rather than a label; the Huddle lockup never. All three used to travel together, which
spent 218px portrait / 178px landscape on permanent chrome — near half the viewport on a phone
held sideways mid-set.

- **Whatever is sticky must stay a contiguous run ending at the tab bar.** That's what keeps it a
  single element at `top: 0`. A stack of sticky siblings each needs the summed height of the ones
  above it as its own `top`, which no CSS token can know — it varies with orientation, the logo,
  and the safe-area insets.
- **`.refresh-indicator-slot` and the `::after` hairline are absolutely positioned on that box's
  bottom edge.** Anything that moves them outside it scrolls them away with the page and quietly
  breaks the zero-layout guarantee above.
- **Chrome that hangs *out* of the header must beat `--z-app-chrome`.** The header sits above the
  chrome in the document but has to paint *below* it while scrolling past, so it can't just be
  given a higher z-index. Its dropdown is a sibling of the chrome, not a child: at an equal
  z-index the later-in-DOM chrome wins the hit test and silently eats the clicks. That's
  `--z-header-menu`, and it's why `UserMenu`'s panel is the one overlay with a tokenised z-index.
  It surfaced as seven unrelated specs failing on `person-pill-bar … intercepts pointer events`.
- Crossing 1↔2 people **remounts `PersonPillBar`** (it changes tree position). Fine today — its
  only local state is `showAddPerson`, and `AddPersonModal` calls `onClose()` itself. Any new
  local state in that component needs to survive the move or not matter.

Covered by `AppShell.test.jsx` (structure) and `e2e/tests/sticky-chrome.spec.ts` (the actual
pixels — jsdom computes no layout, so only the e2e file can prove the behaviour).

### The phone layout: tabs at the bottom

Under 600px wide (Nate, 2026-12-24; review and pictures in the project's "moving the tabs to the bottom"
doc). Everything wider keeps the chrome above.

- **Why the logo row went too.** Moving only the tabs gave most of the disruption and half the gain: on a
  402x874 iPhone with three people the page's content starts at 272px with the old chrome, 200px with only
  the tabs moved, and 122px with the logo row gone.
- **Why people stay at the top.** A family switches after almost every set, and the row also shows whose
  screen it is and everyone's rest ring. It is the only place that exists in every state: there is no
  session bar between workouts, and no room in the mini player.
- **Why the tabs are words alone at 600px and up.** iPad's own top tab bar shows titles only, and five
  icons under the colored person circles read as noise.
- **The person bar always sticks here**, even for one person: it is the app's only top row and carries the
  account button, and the refresh line hangs from its box, which would otherwise be empty.
- **"Go Plus" and "Add a person" are in the account menu** on phones: the first lost its row, and the
  second's pill is scrolled out of sight with three or more people.
- **The look (Nate, 2026-12-25).** First try: "it feels like there is something missing". A floating
  rounded bar "looks unprofessional", and a tab that opened to show its name was "so cool" but every name
  showing is "most intuitive". So: full width, nearly solid with a soft blur, a gray block that slides to
  the chosen tab, its icon filled in with the accent. Never a solid accent block: "harsh".
- **The tabs are 62px but take 52 on a phone with a home indicator**: 10px of them sit in its 34px strip
  (`--tab-bar-dip`), over the indicator's own 13. Browsers have no strip, so there they take all 62, or 54
  in a window 560px tall or less.
- **The bar above laps the tabs by 1px**, and its rest line (or a timed routine's parts) lies on that seam
  as the divider. Without the lap a sliver of page showed there at some screen densities.
- **`--tab-bar-height` is 0 when there are no tabs on the page** (signed out, admin, the full-page
  screens), so nothing there makes room for tabs that aren't drawn.
- **Toasts sit at the top of the screen** (`.toast`), in the surface color (2.5). At the bottom they had to
  climb over the tabs, the workout bar, the rest strip and the routine page's bar, each a different height.
- **The bars hide while a field has focus.** In the app the page ends at the keyboard's top, so they would
  ride on it; in Safari, fixed bars have drifted around the keyboard in several iOS 26 versions (WebKit
  297779, 301857, 311821). The rule keys on focus, not the keyboard, which no browser reports the same way.
- **The open account menu lifts `.app-chrome` over the bottom bars** and scrolls inside itself, because the
  row it hangs from never scrolls away.

### A phone on its side

Nate, 2026-12-26 (it was first left as a wide window, with three rows on top): on a 844x390 phone the logo, the
people, the tabs and the workout bar took 222 of the 390px, and Log set and the timed player's clock were both
out of sight. Now it has the phone's chrome with the tabs down the left edge, so only the people row and the
workout bar take any height.

- **Why it asks about the device.** By its window alone it can't be told from an iPad's split window with the
  keyboard up (678x410) or a small browser window, and Nate wanted those left exactly as they were. So the
  query also needs a screen whose shorter side is under 600px. Two halves, because iOS always reports the
  upright screen (`device-width`) and Android the turned one (`device-height`).
- **`usePhoneLayout.js` and `index.css` hold the same query**; `usePhoneLayout.test.jsx` fails if they differ.
- **The notch.** iOS gives the same inset on both sides whichever way the phone is turned, so the layout is the
  same both ways. The tabs stand in front of the inset (8px of them in it, clear of the Dynamic Island), and
  `--page-inset-left` is 0 beside them and the inset on the full-page screens, which have no tabs.
- **The tabs stay while someone types**, unlike upright: they don't ride on the keyboard, and hiding them would
  leave an empty strip.
- **The exercise and the timed player**: `log-screen.md` and the block's own comments. Under 296px, the entry
  card has a smaller share-out of its own, so the weight and the reps still stand side by side on an iPhone SE.

### The bottom chrome: one fixed bar that reserves its own space

`SessionBar` is the counterpart to `.app-chrome` at the other edge — **one** `position: fixed` box
whose *contents* vary, mounted app-wide in `AppShell`, rendered only while the active person has a
live session. It replaced two things at once: an in-flow "Workout in progress" card at the top of
the Log tab (~66px, which shoved the primary button down out from under the thumb at the exact
moment a set was logged) and a floating rest-timer pill that hovered over whatever was at the
bottom of the scroll.

- **One box, never a stack of fixed siblings** (a phone's tabs, whose height is a constant, are the one
  exception) — `.app-chrome`'s rule pointed the other way.
  Siblings cannot know each other's height and no CSS token can supply it.
- **`fixed`, not `sticky`.** Sticky-to-bottom only works for an element in flow at the end of a
  scroll container; this has to hold its place over every tab.
- **Without a routine it shows the exercise logged last** (`layout/WorkoutBar.jsx`; Nate, 2026-12-26): its
  picture and name, "2 sets · since 8:54 AM", the rest clock and End workout ("End" on a phone, where the name
  needs the room). A tap or a swipe up goes back to it from any tab. It used to read "Workout in progress".
  - **Last LOGGED, not last started** (`hooks/useLastExercise.js`). History lists exercises in the order they
    were started and carries no set times, so someone alternating two would be told the wrong one. The newest
    set written on this device decides; after a reload, the persisted set lists; only then History's order.
  - It reads the caches only and folds unsynced sets (`confirmedAfter` covers the gap between a save and
    History's refresh; `session-bar-back-to-back.spec.ts` samples the name every frame).
  - Before the first set (a note opens a workout too) it still says "Workout in progress", with nothing to tap.
  - A long name ends in "…"; the time is dropped WHOLE when it doesn't fit (the second line is clipped by
    height, `.workout-bar-detail`), never cut in half.
  - The region is named "Workout in progress" for every kind of workout. In e2e, `workoutBar(page)` is this bar
    and not a routine's. The exercise's name is now on every tab mid-workout, so scope a bare name lookup to
    `#main-content`.
- **Past the target the rest readout says "0:22 over", in words.** It was "−0:22", which read as
  time LEFT. Colour reinforces it; the word carries it.
- **Its height must not change when the rest timer starts.** A bar that grew would move the same
  tap-jump from the top of the screen to the bottom, and desync the reserved padding.
- **It must RESERVE space, not float over content.** `.app-shell`'s `padding-bottom` adds
  `--bottom-chrome-height` (this bar, plus a phone's tabs) in both the portrait and landscape rules. Growing padding-bottom moves
  nothing on screen (it only extends the scroll range), which is why this placement has no
  tap-jump. Without it the end of every tab is unreachable — and the failure presents as pointer
  interception, which is how `c100a4f` (#176) surfaced as *seven unrelated specs* failing on
  `person-pill-bar … intercepts pointer events`.
- **`--bottom-bar-height` is set on `document.documentElement`, by the bar itself.** Custom
  properties only inherit downward and **`ServiceWorkerUpdater` is mounted in `App.jsx`, outside
  `.app-shell`** — at z-1000 it would paint straight over "End workout". `Toast` needs the same
  term: it sat at the same coordinates as the old rest timer and blanked it for 3.2s. The
  component that decides whether the bar is on screen owns the reservation, so the two cannot
  drift apart.
- **`e2e/tests/session-bar.spec.ts` must keep measuring a page long enough to scroll.** A first
  cut asserted on "Log set" and passed with the reserved padding deleted — that button sits
  mid-page, so scrolling to the bottom moves it off the *top*. What the padding guarantees is that
  the **end of the document** clears the bar; a fixed bottom bar necessarily overlaps mid-document
  content at some scroll position, and asserting otherwise fails against correct code.
- **While a timed routine plays, the bar IS the mini player** (`components/timed/PlayingBar.jsx`;
  slimmed in Duet loop 4): one row in the session bar's place and at its HEIGHT (52px), surface
  colored with a top border, the parts drawn as one thin unlabeled line along its top edge
  (`PartsBar labels={false}`; the part names stay in the player), a 36px picture, and ONE button
  for the moment (Pause/Play, Done, "1 of 3", Next, Start, Review). SessionBar renders it in place of
  its own row and reserves `--session-bar-height` either way: the reservation still belongs to the
  component that decides the bar is on screen, and there is no second height to drift. There is no
  handle and no tray: a tap or a swipe up opens the player, which holds End routine and a follower's
  Leave. In a family run "1 of 3 done" opens a sheet ABOVE the bar, over the page (reserves
  nothing), holding only each person's check. A follower's bar has no button. It is hidden on the
  player's own page (AppShell's `searching`), and it shows while the run waits for its review
  ("Legs", "Finished 4:12 PM · not saved yet" (or "Ended" when End stopped it early), Review). Don't
  add a second fixed bar for the player: one box, as above. The sheet keeps its tree position here
  too.
- **While a self-paced routine runs, the bar draws it** (`layout/RoutineBar.jsx`): the mini player's
  look with Next in place of Pause and the rest along its top edge. `log-screen.md`, "The routine card".
- **"End workout" opens ONE sheet (`EndWorkoutSheet`): the question and the workout's card
  together.** Titled "End this workout?" with Cancel / End workout; the End closes it and the card flies
  into History (Nate, 2027-01-02: "only ever have one card, which animates to history"; until 2.7 it could stay
  open as "Workout done", with "Beat these next time" and "Who else trains with you?", both dropped). A double tap's
  second half, which that second screen used to take, is ignored (`lib/secondTap.js`). It opens on "Workout done" only
  for a finish on the Apple Watch. It replaced a confirm dialog followed by a separate summary sheet, which read as the
  same popup twice; don't split it back into two. SessionBar owns what follows it. Its open state
  is UIContext's `endSheet` (`{ personId, ended, routine }`), not SessionBar's own, because the
  routine card's Finish/End routine opens the SAME sheet in its routine form (`routine` set:
  "End {name}?", three choices; `log-screen.md` has the rules). SessionBar still renders it and
  handles everything after it. The routine form is ONE sheet: it shows the whole workout's
  card while it asks, so nothing follows a choice (`log-screen.md`). Four rules:
  - **The card is live while asking and CAPTURED at the End tap, never recounted after.** The End
    nulls the live session, so a recount reports an empty workout; what flies is a picture taken at the
    tap, and the Watch's "Workout done" renders only the captured copy. A workout with no sets gets no card, and the plain toast after the End.
  - **The App Store rating ask and `tryForceUpdate` run when the sheet CLOSES after the End, not at
    the tap.** At the tap, the forced update reloads the page out from under the sheet and Apple's
    sheet covers it. The rating COUNT stays at the tap (`noteWorkoutEnded`, synchronous) so a reload
    with the sheet open cannot lose it. Every exit after the End (End itself; X, Escape and Done on
    the Watch's card; a finished program's page) is the one `onClose`; Cancel and every exit
    BEFORE the End are `onCancel`, which runs none of it.
  - **The sheet keeps one position in SessionBar's tree** (the fragment's second child, bar or no
    bar), because ending the workout is what removes the bar; a moved sheet remounts and drops its
    state. A sheet still ASKING when the workout ends elsewhere is closed by SessionBar. The card's
    `--brand-card-*` colours are deliberately not themed (like the home-screen icon).
  - **The card's headline (`utils/workoutHeadline.js`) is read from `useStatsFromHistory`'s fold
    while the workout is live, and captured with the numbers at the End tap.** After the End a
    finished workout's queued sets leave the live fold and History does not have them yet, so a
    headline computed after it misses the workout in every degraded mode -- verified: computed in
    the old post-End sheet, `parity-session-recap`'s "names a new best" failed lie-fi, hard-offline
    and pinned-offline and passed online. It only CHOOSES among the folds' answers
    (`exerciseTrend`, `trendsOverview`; and a "new best" is whatever the set's badge says,
    `historyPrFlags.js#workoutRecordExerciseIds`, so it matches the "New PR!" the set got); never
    give it arithmetic of its own, or it can disagree with the PRs board, Trends and the badges.

### Modals: `Modal` never closes on a backdrop tap

Every dialog goes through `components/shared/Modal.jsx`. The only exits are the header's X, a
footer button, and Escape — all deliberate. This app is used one-handed on an iPad mid-set, where a
stray thumb on the scrim discarded a half-built routine or an unsaved note with no confirmation and
no undo.

- **Do not reinstate an `onClick` on the scrim**, in the primitive or at a call site.
- **`onClose` is the single dismissal callback** and drives both the X and Escape. Pass `title` too
  and the header renders it and wires `aria-labelledby`; don't hand-roll a title `<div>`.
- **Every dialog has a title.** A headerless one reads as unfinished: a lone X over a paragraph.
  `openConfirm(message, onConfirm, { title })` — the **title asks the question** ("Delete this
  set?") and the **message states only the consequence**, so the two never repeat each other.
  Every caller passes one; the untitled fallback in `ConfirmDialog` is a safety net, not a style.
- **Escape stays.** `Modal` installs a focus trap, so it is the only keyboard exit.
- **The page behind is locked by CSS, not by the dialog** (`body:has([data-scroll-lock])` in
  `index.css`; the scrim carries the marker). A JavaScript lock that saved and restored the body's
  overflow froze the page whenever two stacked dialogs closed in the other order (deleting a
  person: TestFlight, 2026-11-30). Never write `overflow` onto the body from a dialog again.
- **Closing returns focus to the opener, or to `#main-content` when the opener has gone** (End
  workout removes the bar its button was in). `<main>` is `tabIndex={-1}` for that and for the
  skip link; never let focus fall to `<body>`.
- **Every modal must be closable** — an `onClose` or a footer button. Nothing enforces this
  mechanically.
- The header is `position: sticky` (with a `z-index`) because the panel is
  capped (`.modal-panel`: `min(80dvh, 100%)`) with its own scrollbar; a static X scrolls out of reach on the
  taller modals.
- **The scrim is sized to the VISIBLE viewport, not `inset: 0`** (`--visible-viewport-top` /
  `-height`, below). On an iPhone the keyboard covers the layout viewport without shrinking it and
  Safari pans to the focused field, so an `inset: 0` dialog went partly off the top of the screen
  with the page behind locked — Add exercise and New routine could not be scrolled back
  (2026-11-08). Don't put `inset: 0` back, and don't size a new overlay that holds a text field any
  other way.
- **A centred dialog is centred ONCE, then HELD.** Re-centring in a scrim that shrinks is what made
  every dialog jump when the keyboard opened (TestFlight 1.4: the App Store app shrinks the whole
  WebView, so the centre rose by half the keyboard's height), and when its own content grew (the top
  rose by half the growth). `Modal` measures the panel's top before the first paint (`restTop`) and
  switches the scrim to `flex-start` with that exact `padding-top`, so nothing visible changes; the
  top then moves only when the panel no longer fits above the bottom of the visible viewport, only as
  far as it must, never above `--safe-top`, as one `padding-top` transition. A width change (a
  rotation) re-centres. Sheets (`align="bottom"`) are untouched. Don't go back to
  `alignItems: center` for a dialog that is already open. Pinned by `modal-keyboard-hold.spec.ts`
  (frame-sampled; red against the old centring) and `Modal.test.jsx`.

### The keyboard and scrolling: one mechanism (`lib/visibleViewport.js`)

Every "where is the keyboard?" and "scroll the focused field into view" goes through it, on every
platform. A second way is the bug — this area had three before (a fixed 132px guess, a native-only
reveal that ignored the sticky chrome, and none at all for dialogs on the web).

- **`trackVisibleViewport(scrim)`** is started by each open `Modal` on its own scrim (a layout effect,
  before the rest-position measurement) and publishes `visualViewport` as `--visible-viewport-top` /
  `--visible-viewport-height` **on that scrim**, and reveals a focused field inside the dialog when
  the keyboard opens or focus moves. Without `visualViewport` (jsdom) nothing is published and the
  scrim falls back to the full viewport.
  - **⚠️ Never on the root element, and never app-wide (2026-11-27).** It ran from boot in
    `FocusedFieldKeeper` and published on the root; custom properties inherit, so every keyboard frame
    on every screen restyled the whole page, long after the Log search stopped reading them (#635).
    It was moved as the leading suspect for History flashing blank and losing its sticky chrome in
    Safari when the keyboard closed mid-scroll (`ExerciseFilterBar`'s dismiss-on-drag).
    `visibleViewport.test.js` and `keyboard-scroll.spec.ts` assert the root never gets them.
- **`revealFocusedField`** is the one reveal: inside a Modal it scrolls the panel
  (`[data-modal-panel]`) clear of its sticky header (`[data-modal-header]`); on the page it keeps
  clear of the MEASURED `.app-chrome` at the top and the keyboard + `SessionBar` at the bottom. On
  the page it runs only in the app (`lib/native/keyboard.js`) — Safari reveals page fields itself.
- **A screen that is all about one text field is a SCREEN, not an overlay.** The Log tab's exercise
  search tried a full-screen fixed layer, and every way of sizing one broke on an iPhone:
  `--visible-viewport-*` chased Safari's pans a frame late (flicker), and WKWebView left `inset: 0`
  at its pre-keyboard height after the app's window shrank; it also needed a touch guard and keyboard
  padding, which caused their own bugs. It is now an ordinary page (`log-screen.md`, "Search is its
  own SCREEN"; the full story in `docs/architecture/exercise-search-history.md`). Dialogs keep the
  visible-viewport scrim for the reason in "Modals" above.
- **History's and PRs' search field: the keyboard goes away on the Search key (or a tap outside),
  NEVER on a drag; the SessionBar is hidden while the field has focus** (`.app-shell:has(.exercise-filter-input:focus) .session-bar`,
  `display: none`, which removes everything in it; the bar is fixed, so that moves nothing).
  With `visibility: hidden`, "End workout" still showed, because Button's label span set an explicit
  `visibility: visible`. **A child never sets `visibility: visible`** (Button, ConfirmDialog,
  AppSettingsTab now pass `undefined`): it punches through any hidden ancestor. Safari keeps a fixed bottom bar just above the keyboard, so with
  the keyboard up the bar covered the matches (2026-11-26). The first fix closed the keyboard when a
  finger dragged the page, and closing it mid-scroll made Safari redraw History while it coasted:
  the list flashed blank and the sticky chrome vanished (2026-11-27). **Don't bring back
  dismiss-on-drag**.
  Pinned by `ExerciseFilterBar.test.jsx` and `history-filter.spec.ts`'s touch block (each half red
  against its regression).
- **`--sticky-chrome-clearance` is measured, not guessed.** `AppShell`'s `publishChromeHeight`
  publishes `.app-chrome`'s real height as `--app-chrome-height`; the clearance is that +
  `--space-3` + `--safe-top`. The old fixed 132px undershot the two-or-more-people chrome (~141px)
  and left a scrolled-to field's focus border under the tab bar.
- `e2e/tests/keyboard-scroll.spec.ts` stands in for the keyboard (a short window for the app, the
  two published values for Safari); its Safari dialog case was verified red against the
  old code.
- **The panel itself carries no padding.** The sticky header and the content wrapper around
  `{children}` each own their own padding instead. Don't put padding back on the panel or bleed
  the header to the edges with a negative margin to "simplify" this — a negative top margin
  conflicts with the header's sticky "stuck" offset math and silently clips the first field below
  it (`docs/incidents/2026-08-10-sticky-modal-header-clips-first-field.md`).
- **Never let the visual gap between the header and the first field depend on an exact (0px)
  touching boundary.** A `position: sticky` + `z-index` element paints above ordinary flow content
  regardless of DOM order, so a real browser's sub-pixel rasterization can paint a hairline of the
  header over content it's merely adjacent to — invisible in a headless-browser screenshot, very
  visible on a real screen. Keep the gap on the plain, non-positioned wrapper below the header,
  not the header's own bottom padding.
- The X's accessible name is **"Close"**, so no other control in the same dialog may contain that
  string (`OutboxModal`'s footer button is "Done" for this reason).

`PRCelebration` is deliberately **not** a `Modal`, and eight e2e specs dismiss it with a scrim
click. It is no longer *transient*, though — it **persists until dismissed** (the 2800ms
auto-dismiss is gone, so a record set mid-conversation is not missed), which is why it now installs
the shared `lib/focusTrap.js` and carries `role="dialog"` + `aria-modal`. A persistent full-screen
scrim is an app-bricking shape if it can ever fail to close, so it has four independent exits: its
own button, Escape, a scrim tap, and a reload (the state is in `UIContext` memory and is never
persisted). **Keep the scrim tap** — that is the one thing that makes it not-a-Modal, and it is
right here for the same reason it is wrong on a half-built routine: there is nothing to lose.

### Changing a control's visible text or label can break tests elsewhere

Both test layers select by accessible name, with **different matching rules**: Playwright's `name`
is a case-insensitive **substring** by default; RTL's is a **full string**. So adding a control
whose label contains an existing one on the same screen (`"Edit note…"` beside `"Edit"`) breaks
`toHaveCount` assertions elsewhere. Keep labels on one screen mutually non-containing.

When converting a text button to an icon button, the icon is `aria-hidden` and the **button keeps
the former text as its `aria-label`, verbatim** — ~40 e2e assertions select set-row controls by
`"Edit"` / `"Delete"`.

Also: **RTL's `getByText` concatenates only DIRECT text-node children.** Splitting a string into
spans to style part of it silently breaks every `getByText` on it. Don't do it to a string a test
looks rows up by.

## Every person has their own independent client-side state

Whatever a person is currently doing or viewing — tab/screen, selected exercise, routine position,
draft weight/reps, an in-progress past-session edit, an active rest timer — **must
survive switching to another person and back**. Nothing representing "what this person is doing
right now" may live as a single global value. This is the client-side mirror of the backend's
per-person data separation.

Three mechanisms, pick the right one:

1. **Server data → a `personId`-keyed TanStack Query cache.** Every read is a `useQuery` whose key
   includes the `personId` (account-shared reads — exercise catalog, tags — deliberately omit it).
   **Never construct query keys inline — always go through the `queryKeys` factory**
   (`api/queryKeys.js`).
2. **Ephemeral per-person UI state → `AppStateContext`'s `byPerson[personId]` map.**
3. **`UIContext`** — keyed by personId directly, for state that must keep running in the
   background while a *different* person is active (e.g. one person's rest timer counting down
   while someone else logs a set).

**When adding new client-side state, ask:** "if two people traded off on this device, would one
person's state leak onto the other's screen, or get silently reset by the other's actions?" If
yes, it needs one of the three above — not a plain `useState` in a shared provider or component.

Exceptions that are genuinely global one-shot notifications: toasts, the destructive-action
confirm dialog, the PR celebration overlay.

**One action writes several people's slices: `START_ROUTINE_TOGETHER`** ("Who's doing this?",
phase 2b). Each person ticked gets their own run, position and pills in their own slice; nothing is
shared between slices but the run's `groupKey`. Anyone not holding the device gets `lastTab` /
`lastLogPath` set to the routine's first step, so AppShell's person switch opens it. A run it
replaces is ended by the ONE `END_ROUTINE_RUN` watcher, per person, like any other. Every start of
a routine goes through `components/routines/useRoutineStart.jsx` (the Routines tab and the Log
page's prompt); don't add a third. `activeRoutinesByPerson` is the cross-person projection the
question reads ("In Legs now. Starting ends it."), the same shape as `restTimersByPerson`.

**Handing a person's run to their own phone (`HAND_OFF_ROUTINE_RUN`, phase 6) is the one way a
routine leaves a slice WITHOUT ending.** It clears the routine fields and records the key in
`PERSON_DEFAULTS.handedOffRuns` (the last ten), which the `END_ROUTINE_RUN` watcher skips: the run
goes on, on the other phone. Clearing the fields by any other action would end it there too
(`workout-data-model.md`, "Following a family routine").

### Adding a field to `PERSON_DEFAULTS` is a persisted-schema change

`HYDRATE` underlays `PERSON_DEFAULTS` beneath every restored slice
(`{ ...PERSON_DEFAULTS, ...slice }`) so a field added *after* a slice was persisted hydrates as its
default rather than `undefined`. **Keep that merge.** Without it, every new field ships an
`undefined` to every existing user until they happen to touch the control that sets it — which is
how the Trends weekly-metric switcher blanked the page on hover for anyone who used the app before
it shipped (`docs/incidents/2026-08-08-trends-hover-blank-page.md`).

The merge does not cover changing what an *existing* field's values mean — that still needs a
`SCHEMA_VERSION` bump in `appStatePersistence.js`. And test the **upgrade** path (a slice missing
the new key), not just a fresh profile: a brand-new person never reproduces this class of bug.

### State that must survive a teardown has to be written SYNCHRONOUSLY

`AppStateContext`'s snapshot goes to **localStorage** (`appStatePersistence.js`), not IndexedDB,
and that is a durability requirement rather than a size or speed preference. **Don't move it back.**

The reload that matters is one nobody chose: `swUpdate.js` force-reloads on ordinary navigation
whenever a new build exists — *always just after a deploy*. An async store cannot promise the write
landed before the document died, and **no scheduling trick fixes it**: an unload handler cannot
await, so a `pagehide`/`visibilitychange` flush cannot finish an in-flight IndexedDB transaction.
Writing on every dispatch instead of debouncing narrows the window; it does not close it. That was
the previous design, and its own comment claimed it "closes the race" — it lost that race in 38 of
51 lower runs (`docs/incidents/2026-08-14-routine-position-lost-to-async-persist.md`).

**Ask of any new persisted state: if the document died the instant after this changed, would the
change still be there?**

| State | Store |
|---|---|
| In-progress UI state, auth snapshot, token | **localStorage** — must survive an uncontrolled teardown; small and JSON-serializable |
| Query cache, durable outbox | **IndexedDB** — large/structured-clone, and loss is already tolerated (the outbox replays, the cache refetches) |

Changing the backing store is a **persisted-schema change**: keep a one-time migration that adopts
the old location and only drops it once the new write is confirmed, or every existing install
silently loses that state once on upgrade.

**⚠️ Both persisted stores are keyed by (account, LOGIN), not by account.** `worktrac-appstate-`
holds `activePersonId` and every `byPerson` draft, so under an account-only key a member signing in
after a sibling on the same device would open on the SIBLING's person — one they may not be allowed
to write to — with the sibling's half-typed weight and reps in the fields. `outboxPersistence` has
the same shape with higher stakes (see `offline-internals.md`). Both migrations from the
per-account key are **tombstoned to run once per account per device**: that key is shared by the
whole household, so an unbounded fallback would hand it to whichever member signed in next,
reintroducing the leak through the migration meant to carry state across it.

**`AppStateContext`'s `hydrated` gate is scoped to the LOGIN for the same reason.** As an
account-only comparison it reports "already hydrated" the instant a second member signs in, letting
`<Outlet/>` through against the first member's restored state — the same one-frame-early render the
gate exists to prevent, one identity dimension over.

**⚠️ With nothing persisted, `AppShell` opens on the VIEWER's person, not the household's
primary.** `people.find((p) => p.isPrimary)` names the household's primary person, who for a member
is somebody else — so `selfPersonId` (from `useAccountAccess`) is tried first, with the primary as
the fallback. Nothing changes for an owner, whose membership points at the primary anyway.

That empty-state is not an edge case here: it is **every member's first sign-in**, and every one
after on a device where the app-state key is now per-login. Getting it wrong greys out every write
control on arrival, so the app reads as broken before it reads as read-only. A null `selfPersonId`
(a v1 snapshot, or a membership with no person) must keep falling through to the old expression
rather than to no person at all — `AppShell.test.jsx`'s "default active person" block pins all
three cases.

### `lastTab` is the one exception to "always restore where they left off"

A mid-session reload must resume the persisted tab, but an actual login/registration must land
every person on Log. `AuthContext.login`/`confirmEmail` set a `freshLogin` flag (never set by the
silent boot/reconnect paths); `HYDRATE` resets every restored person's `lastTab` to `/app/log`
when set. **Any future field that should behave like `lastTab` must key off the same
`resetTab`/`freshLogin` plumbing**, not a second signal. `lastLogPath` (the last Log screen, which an
open exercise is part of since it became a route) does; see `log-screen.md`.

Both `AuthContext` effects that call `apiMe()` in the background discard their response if the
current auth token no longer matches the one active when the call was made — a general "is this
response still relevant" guard. See `docs/incidents/2026-07-31-stale-me-clobbers-freshlogin.md`.

**`/me` is re-asked when the app comes back, not only at boot.** `reconcileIdentity` runs on a
reconnect **and** on `visibilitychange: visible` once the identity is `IDENTITY_STALE_AFTER_MS`
(5 min) old. The App Store app resumes a suspended process without reloading, sometimes days later,
so plan, people, membership and the minimum supported build otherwise stayed whatever the last boot
said. Every query already refetches on focus; `/me` is not a query, which is why it needs its own
trigger. Any `/me` that lands stamps `identityConfirmedAtRef` (boot, `establishSession`,
`refreshPeople`, the reconcile), and one in flight blocks another. Pinned by
`AuthContext.resume.test.jsx`, verified red against the boot-and-reconnect-only version.

**`/me` also renews the session.** A token over a day old gets `renewedToken` back (a fresh 30-day
one, `AuthService#renewalFor`; never for admins), so anyone who opens the app at least once every 30
days stays signed in. Sessions used to end exactly 30 days after sign-in however often the app was
used. Every `/me` caller adopts it through `takeRenewal`, **after** its own "is this answer still for
my token?" check. Swapping inside `apiMe()` would trip those checks and drop the boot's own answer.
The renewed token never goes into the snapshot or state. Pinned by `AuthContext.renewal.test.jsx` and
`SessionRenewalTest`, both verified red.

## A set write invalidates every view derived from sets

`queryClient.js`'s `LOG_SET` `onSettled` and `reconcileSetChange` must refresh **all** of
`sessionSets`, `exerciseSummary` and `history` (through `refreshHistory`). **The PRs board and
Trends have no keys of their own**: they are derived on the device from `history`
(`hooks/useStatsFromHistory.js`, below), so refreshing History IS refreshing them.

**When adding any new read that derives from logged sets, prefer deriving it from `history` too.**
If it must be its own server read, add it to those two handlers, and ask: "if someone logs a set
and opens this view five seconds later, is it right?" A prefix key is needed whenever the full key
carries something the writer can't know.

### The PRs board and Trends are derived from History — one fold, no requests

`hooks/useStatsFromHistory.js` + `utils/statsFromHistory.js`, proven equal to `StatsService` by
`shared/record-rules/stats-from-history-cases.json` (`.claude/rules/trends.md` has the rules of the
fold itself). What the hook owes the screens:

- **The workout in progress is folded in, queued sets included** (`useSessionEntries` with
  `liveOnly`), so a record logged with no signal is on the board at once. **Not gated on a live
  session existing**: online, the first set of a workout creates its session when its save lands, so
  for that whole round trip there is none — gating on it showed "No PRs yet" mid-save.
- **A saved set stays until History has caught up** (`confirmedAfter` + `lib/confirmedSets.js`): it
  leaves the queue the moment its save succeeds, but History holds it only once the refresh that save
  triggers lands. `LOG_SET`'s `onSettled` stamps the time before the mutation reports success, then
  `refreshHistory` cancels every older fetch — so the first History to land afterwards holds the set.
- **`status` is ready / loading / unavailable from History's own query**, and `unavailable` (never
  held, and paused or failing) must never render as "no workouts" — both tabs say they need a
  connection instead (`resilience.md`'s register). History itself does the same
  (`HistoryTab`'s `unavailable`, `history-first-load-unavailable.spec.ts`).
- **Not folded, by design** (they show once synced, as on History): a queued edit or delete of an
  already-synced set, and sets queued into a PAST workout being edited. `OfflineDataNotice` shows.
- `stats-while-saving.spec.ts` samples every frame through a held save and a held History refresh;
  `parity-stats-from-history.spec.ts` covers all four modes. Each was verified red against its gap.

### An invalidation during a FIRST load is swallowed — cancel first, where that is safe

TanStack v5's `Query#fetch` cancels an in-flight fetch on refetch **only when the query already has
data**. During a first load it joins the request already running. So a write's invalidation that
lands mid-first-load is absorbed: the load's answer — computed before the write existed — arrives,
marks the query fresh, and stands for the whole 60s `staleTime`. Trends hit it whenever a set
landed just after Trends was opened, while it was still its own server read ("No workouts logged
yet" mid-workout; `docs/incidents/2026-09-24-trends-first-load-swallows-invalidation.md`). The fix
was to **cancel, then invalidate**; the Trends and PRs keys that needed it are gone (both derive from
History now), and `refreshHistory` does the same for History.

- **Only where nothing writes into the key mid-fetch.** A cancel reverts the query to its state from
  *before* the fetch began, so on a key seeded during a fetch — `LOG_SET`'s `sessionSets` /
  `exerciseSummary` seeds — it throws that seed away. History has no optimistic writer, which is
  why `refreshHistory` may cancel first.
- **The invalidation is one microtask later** (it runs when the cancel settles). Assert on it with
  `vi.waitFor`, not synchronously after the write.
- **A warmed key hits it too — through the warm itself.** A warm's `prefetchQuery` *is* its first
  load: a set landing while a boot warm is in flight is absorbed the same way (it was, for the old
  `prs` key: "No PRs yet"). Ask of any key a write invalidates: can that write land during its first
  load, whether a mount or a warm started it?

### Invalidate the key the screen READS — a session id captured at dispatch may be null

Getting the key *list* right is only half of it. `sessionSets` and `exerciseSummary` are keyed on a
session id, and **a durable write cannot trust the one it captured when it was dispatched**: for a
set logged before any session existed, `contextSessionId` is `null` for the person's entire outage,
so the queued write carries `sessionId: null` forever while the row on screen is read from the real
session's key once the create syncs. Invalidating the null key marks an empty, unobserved query
stale and silently leaves the observed one fresh — the write lands on the server and the screen
never shows it (`docs/incidents/2026-07-30-editing-queued-offline-set.md`, follow-up).

**Take the id from the server's response**, which every one of these writes already gets:
`LOG_SET` uses `data?.session?.id`, `SAVE_NOTE` uses `data?.sessionId`, `EDIT_SET` uses
`data?.sessionId` (`WorkoutSetDto` carries it). `DELETE_SET` is the one exception and is commented
as such — it has no response body, and is unreachable for an unsynced set.

Assert this against a **real cache**, never a spy on `invalidateQueries`: a spy passes just as
happily on a key nothing observes, which is exactly the failure mode.

**The EXERCISE id has the same trap: resolve it, never use the one captured at dispatch.** A set,
edit or note written against a just-created exercise carries its `temp-exercise-…` id, and LogTab
moves the screen to the real id the moment the create lands — always before the dependent write
succeeds. So `LOG_SET`, `reconcileSetChange` and `SAVE_NOTE` key every seed and invalidation on
`resolveExerciseId(vars.exerciseId)`, and `ExerciseDetail`'s readers of queued writes
(`unsyncedLogSets`, `pendingLiveNote`) match on the resolved id (`isForThisExercise`), not the raw
mutation key. Keyed on the temp id, the set list kept only the sets that landed before it was
fetched ("Set 1" only, surviving a reload), and queued sets were drawn nowhere from the remap until
each landed (`docs/incidents/2026-11-24-new-exercise-sets-vanish-on-reconnect.md`). For an id with
no temp past, resolving is the identity — keep it that way, it is why library exercises are
untouched. **Any new write that can target a just-created exercise, or new reader of queued writes,
goes through `resolveExerciseId`.**

### History is cached a month at a time — read it through `flattenHistory`

`queryKeys.history(personId)` holds `{ format: 2, months: { 'yyyy-mm': { fp, sessions } },
checked: { 'yyyy-mm': ms }, fullSyncedAt }`, refreshed by `api/sessions.js#getHistory` through `POST /history/sync`: it sends
each held month's fingerprint and keeps every month the server does not resend
(`lib/historySync.js`; the server half and its invariants are in `backend-core.md`).

- **Every reader gets the flat, newest-first array through `select: flattenHistory`** (`useHistory`,
  `AppSettingsTab`). A raw `getQueryData(queryKeys.history(...))` is the synced shape, not a list —
  only `getHistory` itself reads it that way.
- **With nothing held, `useHistory` returns ONE frozen empty list (`NO_HISTORY`), never `?? []`.**
  Offline with no History, the fetch is paused and `isLoading` is false, so readers memoize over
  the empty list; a fresh one per render looped `ExerciseDetail`'s prefill effect and starved the
  page (`docs/incidents/2026-11-24-empty-history-render-loop-delayed-outbox-persist.md`). The same
  goes for any hook's default: a stable value, or every dependent effect runs every render.
- **`flattenHistory` passes a plain array through untouched.** That is a cache persisted by a build
  from before the sync (axis D): it must still render, and `heldForSync` treats it as holding
  nothing, so the first sync replaces it. Many unit tests seed History as an array for the same
  reason — keep that working.
- **Every history fetcher passes `readCached`** — `useHistory`, `offlineCacheWarm`, the
  ended-workout prefetch in `queryClient.js`, `AppSettingsTab`. One that doesn't is still correct,
  just always a full download.
- **A reply that lists a month it neither sent nor that is held THROWS** (`applyHistorySync`), so the
  query keeps what it had and retries. Never "tolerate" it by dropping the month.
- **The rolling check is the backstop** (`auditFor`, `AUDIT_MONTHS_PER_SYNC`). There is no periodic
  full download: each ordinary sync asks for the held month re-read longest ago (`checked`) in full,
  so every month is re-read in turn at the cost of one month. Don't remove it as redundant; it is
  the only thing that can catch a fingerprint or merge bug. `checked` lives beside `months`, not in
  them, so a sync that only moves a check time leaves `months` (and `flattenHistory`'s memo, keyed
  by that object) untouched. A scoped sync never audits.
- **The whole History is re-downloaded only when the person asks** (`lib/historyReload.js`): a
  reload whose document URL was `/app/history` -- `location.href` captured ONCE while the bundle
  evaluates (`LOADED_URL`), never `location.pathname` read later (a tab switch changes it) and never
  the navigation entry's `name`, which Safari sets to the worker's `/index.html` (#431) -- or a pull
  down on History in the installed app (`PullToRefresh.jsx`). The pull listens only in standalone
  display mode, because a browser's
  own pull down already reloads the page. Both call `refreshHistory(..., { full: true })` for the
  active person, after the persisted cache is restored. `full` is owed like a scope: a write refresh
  that cancels it carries it on. A second full request while one is in flight is dropped. Never add
  a timer-driven full download back; the rolling check is the backstop.
- **History still has no optimistic writer.** It holds only what the server sent, which is what keeps
  it on `offlineCacheWarm`'s `refreshAfterRestore` list — now nearly free, since a restored month
  whose fingerprint still matches comes back as nothing.
- **⚠️ Every write refreshes History through `refreshHistory(client, personId)`, never a bare
  `invalidateQueries`** (`lib/queryClient.js`). It cancels a History fetch still in flight, marks the
  query stale, then fetches **whether or not anything observes it**. A bare invalidation left
  History showing an ended workout as in progress in every degraded mode: after an End, the Log
  tab's History observer is disabled, TanStack does not cancel an inactive query's in-flight fetch,
  and that fetch — begun before the End reached the server — finished, stored its stale answer as
  fresh and cleared the invalidation. Found by the parity convergence check below; pinned by
  `queryClient.test.js`'s `refreshHistory` block (verified red against the old invalidation).
- **A write that touched a known workout passes `historyScopeFor(client, personId, sessionId, …)`**
  as `refreshHistory`'s scope, and the sync then checks only that workout's months. Pass the start
  time from the write's response when it has one. Anything whose workout can't be named (a temp id,
  a set still waiting for its session) passes nothing and gets the ordinary sync. **A scoped reply
  replaces only its `scope` months** (`applyHistorySync`); merging it as an ordinary reply would drop
  every other month the device holds, and `sessions.test.js` fails if it does. A change made on
  another device in another month then arrives at the next ordinary sync, which is the accepted cost
  (`docs/architecture/history-sync.md`, "Scoped syncs").
- **⚠️ A scope is owed until a refresh completes.** `refreshHistory` cancels the fetch before it, so
  each refresh sends the union of every scope not yet paid, read when the request goes out. Without
  that, an edit in an August workout followed a moment later by a set in September's (or both
  draining from the outbox together) left August showing the old set, marked fresh, until the next
  ordinary sync. An owed ordinary refresh, or a union past the server's bound of 8, makes the refresh
  ordinary. Don't "simplify" the debt away or capture the scope when the refresh is asked for; the
  `the scope a cancelled refresh was owed` tests fail if you do.
- **⚠️ An ordinary sync a refresh cancels makes that refresh ordinary**, and the warm refreshes
  History through `refreshHistory`, never `prefetchQuery`. The boot warm's sync is what brings in
  another device's change on app open. Two ways lost it on lower, both when the app opened with a
  set still queued offline. Either the drained set's scoped refresh cancelled the boot sync (whose
  answer arrived and was thrown away), or the warm's prefetch *joined* the scoped fetch in flight and
  never sent its own. `refreshHistory` tracks the fetch it started (`inFlight`); cancelling any other
  fetch, including one paused offline, owes an ordinary sync. Pinned by `an ordinary sync a refresh
  cancels`, `warmOfflineCache while a scoped History refresh is in flight`, and
  `history-refresh-owed-scope.spec.ts`'s app-open case.
- **The warm JOINS an ordinary sync already in flight; it replaces only a scoped one**
  (`scopedHistoryRefreshInFlight`). The server finishes a request the app abandons, so replacing an
  ordinary sync pays for two. That is what #357's first cut did: a fresh sign-in downloaded the whole
  History twice. Pinned by `history-sync.spec.ts`'s "a fresh sign-in downloads History once" and the
  two `joins ...` warm tests.
- **⚠️ History DRAWS a page at a time; it still HOLDS everything** (`useGrowingList.js`). The newest
  40 workouts are drawn, then 80 more each time the end of the list scrolls within 1,500px. Drawing
  all ~1,800 of a five-year History cost ~7s of script on a reload at phone speed (4x throttle) and
  ~232,000 elements; the first page paints in under 1s. Only the DOM is paged. Everything else reads
  the whole History: search, the date picker, counts, record badges, PRs and Trends.
  - **Anything that needs a workout on screen draws through it first.** A jump calls `showThrough`;
    e2e and the barrage scroll the `history-more` sentinel (`revealBlock`) instead of expecting every
    block to exist. Never go back to counting one Edit button per held workout.
  - **Find-in-page sees only what is drawn.** That is accepted; History's own search covers it all.
  - **`SessionBlock` is memoized and every prop it takes must stay stable** (`useCallback`, memoized
    maps, `usePersonExercises`'s shared empty list). One unstable prop re-renders every drawn block
    on each page, and a page's cost grows with how far down the list it is.
  - **Per-block styles are CSS classes** (index.css, "History's workout list"; `.set-pill` too).
    React applies an inline style one property at a time, which was ~40% of a page's script. Keep
    only per-workout values inline. The chevron's transform stays inline on purpose: as a class it
    loses to `.pressable:active`'s scale.
  - **Date labels go through `localeFormat`** (`utils/datetime.js`), never `toLocale*String` with
    options. The latter builds an Intl formatter per call, which was ~2.2s of that 7s.
- **⚠️ History's workout blocks carry `content-visibility: auto`** (`.history-block` in
  `index.css`). After a long scroll hundreds of blocks are drawn, and without it the browser styles
  and lays out all of them. Five years drawn at once took 13.7s to first paint on a throttled phone
  profile; with it, 5.4s. Two rules come with it:
  - **Jump to a workout instantly, never smoothly.** An off-screen block that was never drawn has
    only its estimated size (`estimatedSessionBlockHeight`). A smooth scroll draws the blocks it
    passes at their real size and missed a target far down by a whole workout. The scroll margin
    below now absorbs most of that miss, so the spec can't tell smooth from instant. An instant
    `scrollIntoView`, re-aimed every frame until the target holds still (`jumpAndSettle`), is exact
    even with a deliberately bad 20px estimate. **Not one correction: Safari has no scroll
    anchoring**, so each block that draws for the first time after the jump moves the target, and a
    single correction frame left it 117px under the tab bar in WebKit (Chrome's anchoring hid
    this). The loop stops on any scroll, tap or key, so it never fights the person. Keep it.
  - **Blocks keep `scroll-margin-top: var(--sticky-chrome-clearance)`** so a jump doesn't park the
    workout behind the tab bar.
  - **The estimate is fitted, and in Safari its error is how far the page moves.** A block's first
    draw swaps the estimate for its real height, and with no scroll anchoring everything below moves
    by the difference. `blockHeightEstimate.js` counts exercises, rows of set pills (from the
    measured pill-row width, so an iPad's wider rows count) and note/tag lines, fitted within 2px
    in WebKit at iPhone width. The old `80 + 72 per exercise` jumped the page 12-14 times per
    3,600px of scrolling up, up to 239px at once; the fitted one, never more than 2px. **Change a
    History block's layout (padding, pill size, the note clamp, a new line) → re-measure and re-fit**:
    `blockHeightEstimate.test.js` holds the measured heights, so update them from a real WebKit
    measurement, never by hand.

  `history-long-list.spec.ts` pins the outcome against a year of History: only the first page is
  drawn until the list is scrolled, the style is present, and
  the jump lands visible and uncovered. The uncovered check fails without the margin.
- **A write that changes EVERY person's History uses `refreshHistoryForEveryone`** — an exercise
  rename (History carries names; `LogTab.refreshPersonalization` is the live rename path) and a plan
  change (`BillingTab`, with `historyWindowForEveryone()`). Cheap: an unchanged month costs a
  fingerprint, not a download.
- **Every parity spec ends by asserting the app's persisted History equals `GET /history`**
  (`e2e/tests/support/historyConvergence.ts`, called from `parity.ts`). Don't opt a spec out of it —
  if it fails, History is behind after reconnecting, and its message says whether the app never
  asked or asked and was answered wrongly.
- **The rolling check is also a production canary** (`findAuditDrift`): a month whose fingerprint
  matched but whose content did not is reported to `POST /history/drift` and logged as
  `History drift:`. Best-effort, never awaited, month ids only.

## Writes: durable vs online-gated

| Feature | Offline? |
|---|---|
| Log/edit/delete a set, session start/end, session note, favorite/unfavorite, create a custom exercise | ✅ durable outbox |
| Add person, routine CRUD, tags, default unit, rest-timer preference, exercise rename/tags/custom fields, log a past workout, **change a past workout's date, start or end**, export, **import data and undo an import**, delete account, edit person, **send a Contact Us message**, **record a check-in** | ❌ gated — needs a connection |

- Offline-capable writes go through `useDurableMutation`. Tier-3 writes are gated because some
  (e.g. `createPastSession`) are **not idempotent** and would duplicate on replay.
- **Tier-3 writes go through `useGatedMutation`** — the Tier-3 counterpart to
  `useDurableMutation`. It composes `useRequireOnline` with a pending flag and, crucially, an
  error path. Before it existed every Tier-3 handler open-coded this, and most had
  `try { … } finally { setBusy(false) }` with **no catch**, so a failed write rejected into
  nothing and the person saw the spinner stop and nothing happen. A gated write has no outbox and
  no retry behind it — if it fails, saying so is the only option left.
- **A check-in is gated for the same reason, and needs the same pairing.** The POST carries no
  idempotency key, so a replay would record the same weigh-in twice — exactly `createPastSession`'s
  argument. It is over free text, so the draft is persisted per person
  (`PERSON_DEFAULTS.checkInDraft`) and cleared **only on a successful save**. A gate over free text
  without a preserved draft *is* the silently-lost outcome the contract forbids. Note the original
  plan called this a durable write; it is not, and the idempotency argument is why.
- **The Contact Us message is gated for the usual reason — sending is not idempotent on replay.**
  The outbox retries forever across reloads and deploys, so a queued submission could reach the
  inbox repeatedly with no way for the person to see or cancel it mid-outage. What makes that
  acceptable rather than lossy is that the draft is persisted per person
  (`PERSON_DEFAULTS.contactDraft`) and cleared **only on a successful send** — so refusing offline,
  or failing outright, never costs the person what they typed. Any future gated write over
  free text needs the same pairing; a gate without a preserved draft *is* the silently-lost
  outcome the contract forbids.
- **`ImportDataModal` answers that rule differently, and deliberately.** A `File` cannot go in
  localStorage, and a multi-megabyte CSV would blow the quota `appStatePersistence` and
  `outboxSequence` depend on. Instead the modal **stays open on failure** with the file, the person
  and the preview intact — re-picking a file still sitting on the person's disk is not the same
  loss as re-typing a bug report. If you change that, the gate becomes lossy.
- `useRequireOnline` (wraps a handler, calm toast) and `OfflineDisabledWrap` (greys out an
  entry-point button) are still the gate itself, and `OfflineDisabledWrap` is still how you
  disable the control up front. Both read `useOnlineStatus` only, so they deliberately do **not**
  react to lie-fi.

## Adding an exercise that already exists opens it, and that check lives on BOTH sides

`utils/exerciseDuplicates.js`'s `resolveExerciseCreate` is the single derivation behind the Add
modal's note, its primary button and its save handler — keep it that way, so those three cannot
disagree. `ExerciseService.add` applies the same rule server-side for what a cache cannot see (two
devices creating offline, a stale catalog). Full backend contract: `.claude/rules/workout-data-model.md`.

- **It is not a connectivity branch and must not become one.** It reads whatever
  `queryKeys.exercises()` holds, by one code path in every mode. What varies while degraded is the
  *content* of that cache: on a device that has never warmed it the resolver finds nothing and the
  create proceeds exactly as before. It degrades; it never blocks, and it never gates on
  `useOnlineStatus`.
- **Matching is case-insensitive**, because SQL Server's collation is. A case-sensitive client check
  would let "bench press" through and then silently resolve to the existing row on sync — so the
  picker would show one row for an exercise the person was told they had created.
- **Opening an existing exercise must put it in the picker optimistically.** `FAVORITE` has no
  `onMutate`, only an invalidation, and an invalidation is a no-op while paused — so without the
  local write "I added it and it isn't in my list" would be true offline and false online. It is an
  add-or-patch, since a preloaded exercise the person has never favorited is not in their list at
  all (`ExerciseDetail`'s `handleToggleFavorite` only maps over rows already there). It must not
  BUILD the list — see `offline-internals.md`.
- **`exercises.name` is `NVARCHAR(200)` and `ExerciseRequest` has no `@Size`.** An over-long name is
  a DB error → 500 → `shouldRetryWrite` retries forever, head-of-line-blocking the one serial outbox
  scope. So the disambiguating `(Time)`/`(Reps)` suffix is **dropped** rather than allowed to push a
  name over the limit, and the field carries `maxLength`. Two rows sharing a name is cosmetic; a
  wedged outbox is not.

## A durable write is not the same as a visible value

A per-session display value needs its own pending-mutation fallback. `contextSessionId` stays
`null` for a person's entire offline/lie-fi stretch, so any query keyed on it
(`enabled: !!contextSessionId`) never runs — the write is durably queued and guaranteed to sync,
while the value it produced stays invisible the whole time.

**When adding a new per-session display value, ask:** would it stay blank for a person whose
current session hasn't synced yet? If yes, either derive it from an already-warmed,
session-independent cache (`history`), or read it straight from the mutation's own variables via
`useMutationState` (filtered by `mutationKey` + the relevant ids, excluding `status === 'success'`
and definitive-4xx failures). Cache invalidation alone is a no-op while paused offline.

## Three error boundaries, and the outermost one must stay outermost

`App.jsx` renders **two**, `AppShell` a third, and their nesting is the whole point:

| Boundary | Wraps | Catches |
|---|---|---|
| **Boot** (`App.jsx`, outermost) | `PersistQueryClientProvider` and everything under it | A throw while the providers restore persisted state |
| Route (`App.jsx`, inside the providers) | `<Routes>` | A throw outside any tab — the shell, an unauthenticated route |
| Tab (`AppShell.jsx`) | The tab panel, with `resetKey={pathname}` | A throw in one tab, keeping navigation alive |

The boot boundary exists because the other two sit **inside** `AuthProvider` /
`AppStateProvider` / `UIProvider`, so a throw during hydration had nothing above it and blanked
the screen — the one outcome `resilience.md` forbids outright, and the exact shape axis D
produces (a slice predating a schema change, a cache entry that survived one, an identity
snapshot from an older build). It presents as **"the app paints, then goes white"**: the shell
renders, hydration throws a beat later, React unmounts everything.

- **Don't move it inside the providers, and don't merge it with the route boundary.** Those are
  the same position, and it is the position that failed.
- **It must never depend on what it protects.** `ErrorBoundary` is a class component with no
  hooks or context, and `CriticalErrorFallback` (its fallback here, and the route boundary's —
  see below) imports no context either — so it still renders when every provider below has
  thrown. A fallback that read `useAuth()` would throw inside the boundary and white-screen
  anyway.
- **No `resetKey` on this one**, unlike the tab boundary's. It would need `useLocation()` in
  `App`, re-rendering the entire provider tree on every navigation to reset an error that isn't
  route-scoped.
- The diagnostic half matters as much as the screen: `componentDidCatch` stashes the error via
  `lib/lastClientError.js`, so **after recovering, Contact Us offers it**. A boot throw previously
  reached us in no form whatsoever, which is why the first real occurrence could only be
  described as "it went white."

**The boot and route boundaries both use `CriticalErrorFallback`, not `ErrorBoundary`'s own
default fallback.** The default's only action is "Try again", which re-renders the SAME tree
against the SAME (possibly still-poisoned) restored state — for an axis-D throw that reliably
fails again immediately. `CriticalErrorFallback` makes a real `<a href="/login">` (not a
client-side `navigate()` — there may be no working router to hand it to) the PRIMARY action,
because that is the one thing that has twice now actually recovered a real occurrence:
`AuthContext.login()` calls `resetQueryCache()` before anything else, which "Try again" alone
never does. **Only these two boundaries** — the tab boundary keeps the plain default (a
crashed tab is not "is any of this still working", the person can just switch tabs).

### An empty `#root` is a failure mode — never `return null` from a routed component

The boundaries above catch *throws*. They cannot catch a tree that renders nothing on purpose, and
from outside React the two are identical: `boot-watchdog.js` polls `#root` and, seven seconds after
it goes empty, declares **"Huddle couldn't load"**. `AppShell`'s `if (!activePersonId) return null`
was doing exactly that — and it, not any throw, is what three white-screen reports
(2026-08-25, 2026-08-31, 2026-09-02) actually were. See
`docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md`.

- **Ask of any `return null` on a routed path: what else is on screen if this renders nothing?**
  If the answer is "nothing", it is a white screen, not a no-op. `ServiceWorkerUpdater` is the only
  other thing `App` renders beside `<Routes>`, and it renders `null` too whenever no update is
  pending.
- **A transient blank frame and a latched one need different answers**, which is why
  `NoActivePersonScreen` branches: `AppShellSkeleton` while `people.length > 0` (the auto-select
  effect fixes it on the next commit, and the skeleton is pixel-identical to what `ProtectedRoute`
  showed a frame earlier), a real card with an action when there are no people at all — because
  then nothing will ever select one.
- **A blank frame can latch itself into localStorage.** `RECONCILE_PEOPLE` nulls `activePersonId`
  and empties `byPerson` whenever the people list is empty, and `appStatePersistence` writes that
  synchronously — so a one-frame gap becomes a permanent white screen reconstructed on every boot,
  curable only by clearing site data.
- **`ProtectedRoute`'s `hydrated` gate is account-scoped for the same reason.** As a plain boolean
  the unauthenticated branch also set it, so the first render after `status` flipped to
  `'authenticated'` let `<Outlet/>` through one frame early, straight into that blank render.
  `hydrated` must keep meaning "the slice for **this** account is in state".

### The watchdog records WHY it fired, and that record must never cost the escape hatch

`boot-watchdog.js` writes `worktrac-boot-failure` to localStorage when it fires. The field that
earns its place is **`painted`** — did `#root` ever have content? "The app appeared then went
white" and "nothing ever appeared" are indistinguishable in a bug report and have completely
different causes, and every white-screen investigation so far has had to open with that question
and been unable to answer it. `marks` (from `window.__huddleBootMark`, which the watchdog defines
and the bundle optional-calls) says how far boot got: no `bundle` mark means the module graph never
evaluated; `bundle` without `render` means `loadConfig` never settled.

- **Capture is subordinate to the fallback, always.** It runs in its own `try/catch`, before
  `showFallback()` and structurally unable to prevent it. A diagnostic that can stop the escape
  hatch rendering is strictly worse than no diagnostic. `boot-watchdog.spec.ts` pins this by
  disabling `Storage` entirely and asserting the fallback still appears — verified non-vacuous
  (drop the `try` and it fails).
- **Adding a breadcrumb means an optional call, never an import.** The watchdog is a plain script
  outside the bundle; if it didn't load, `window.__huddleBootMark?.(...)` is a no-op instead of a
  second thing that can break boot.
- **It reaches the server the same way `lastClientError` does** — `lib/bootFailure.js` → Contact
  Us's disclosed `diagnostics` → `contact_messages.boot_failure`. It is **not** a reporting
  pipeline, and nothing transmits on its own; see `ErrorBoundary.jsx`'s header, which still stands.

**A React error boundary cannot catch everything**, and this class of bug has proven itself
capable of finding the gaps: a throw inside a `useEffect` (passive, not part of React's
render/commit try-catch), or anything before React ever calls `render` at all. Belt-and-suspenders
for exactly that gap: `frontend/public/boot-watchdog.js`, a plain script (not a module, not part
of the bundle) that polls whether `#root` has ever painted anything and shows a static, dependency-
free "go to login" fallback if it hasn't — see that file's own header for the full reasoning and
why it's a deliberately different mechanism from the three boundaries rather than a fourth one of
the same kind.

`App.bootBoundary.test.jsx` / `App.routeBoundary.test.jsx` pin the two `CriticalErrorFallback`
boundaries by mocking something inside each to throw. `boot-watchdog.spec.ts` (e2e — the watchdog
runs outside anything Vitest exercises) pins the backstop by emptying `#root` directly, standing
in for "every boundary got bypassed" without needing to reproduce a specific real crash. All
verified non-vacuous: remove what each covers and the corresponding case fails.

## Boot chrome renders for real, but must not be interactive

`ProtectedRoute` shows `AppShellSkeleton` until auth resolves *and* the persisted state rehydrates,
then swaps in `AppShell`. Both render `<Header/>`, in **different tree positions** — so that swap
unmounts the skeleton's header and mounts a new one. Any local component state in the discarded
tree is gone, and `UserMenu`'s `open` is plain `useState`.

- **`AppShellSkeleton` renders real chrome for PIXELS, not for behaviour.** Its `<Header booting/>`
  keeps the account control visible (no layout shift) with the trigger disabled, because a menu
  opened during boot would close itself the moment boot finished — silently, with no sign the tap
  was discarded. A 2.7s window was measured under load, and it is widest exactly when boot is
  slowest: cold start, lie-fi, a poor connection.
- **Any new interactive control added to that skeleton needs the same treatment.** If it can be
  clicked, it must either survive the swap or be inert until it does.
- **The tabs survive it.** A tab only changes the address, which the app's own tabs then read. The swap
  itself waits for a tap in progress (`ProtectedRoute`, `useHeldDuringAnyTap`): between the finger going
  down and coming up it put new tabs under it, the browser had nothing to click, and the tap did nothing.
- This is also why driving the app mid-boot is safe now: a disabled button fails Playwright's
  actionability check, so a click waits for the surviving header instead of opening a doomed menu.

See `docs/incidents/2026-08-13-e2e-parallel-flakiness.md`.

## Per-row UI state

"Saving…" is reserved for a write's **first in-flight attempt**. Once paused, retrying, or in a
transient error, a row gets Edit/Delete controls immediately — as durable/editable as a synced
row — rather than an indefinite spinner over a request that may never succeed. The banner's
outbox count is what signals "not yet synced", not the row.

**It only covers LOG_SET creates.** `ExerciseDetail` gates it on `set.optimistic` and derives it
from `logSetMutationKey`, so an in-flight edit, delete, note, favorite or end-workout has no row
mark at all. Don't reason about it as a general "a write is in flight" signal — it isn't one.

### Two predicates, two questions: never use the display one for a destructive decision

`useOutboxCount`'s `countQueuedWrites` (paused / errored / `failureCount > 0`) answers **"what
should I show?"**. It deliberately omits a brand-new first attempt still in flight so a fast online
write doesn't flash the banner — correct for chrome, and it must stay.

`getUnsyncedWriteCount` (built on `isUnsyncedWrite`) answers **"would anything be destroyed if the
outbox were thrown away right now?"**, and a write on the wire counts. That is the one the logout
guard asks, because `logout()` clears both the in-memory outbox and its persisted copy — so a
request that fails after that has nothing left to retry from. Asking the display predicate left the
last write of a drain unguarded while `AuthContext`'s own comment claimed the warning made the
discard "a confirmed choice, not silent data loss".

**The display predicate also ignores a write that is only waiting its turn** (#688,
`queuedForDisplay`, shared by `useOutboxCount` and `useOutboxItems`). TanStack marks a write queued
behind another in the one serial scope `isPaused`, the same flag as a write paused by no network, so
any two durable writes sent together online (ending a routine and its workout; starting a timed
routine, which starts each person's workout) flashed "1 change waiting to sync" and then "All caught
up." While a healthy first attempt is in flight, the paused writes behind it count 0; with nothing in
flight (offline, pinned) or anything struggling (an error, a failed attempt), they count as before.
Mutation state only, never `useOnlineStatus`. The cost: under lie-fi the followers show up to the 15s
abort later.

**Any new destructive or irreversible action gates on the safety predicate, never the display
one.** The two are pinned side by side in `useOutboxCount.test.jsx` precisely so the divergence
reads as deliberate rather than as an inconsistency to unify.

## Freshness UX

A cached view paints instantly; `RefreshIndicator` (`isFetching && !isLoading`) announces any
background refetch so an on-screen value never changes silently. Skeletons show only on genuine
first load.

### A transient indicator must not be able to move the content it reports on

`RefreshIndicator` renders in two places and **neither is in the calling tab's flow**: the visible
bar is portalled into `.refresh-indicator-slot` (absolutely positioned on the sticky chrome's
bottom edge, rendered by `AppShell`), and the announcement stays behind as a zero-layout `.sr-only`
live region. It was an in-flow pill, and with a 60s `staleTime` that pushed the page down ~35px and
yanked it back on every background refetch.

- **Don't move the bar back into a tab, and don't "simplify" it by reserving a fixed-height slot
  instead.** A reserved slot costs that space permanently on four tabs to smooth over a couple of
  seconds of it; floating it over the tab content has no safe anchor (top-right lands on History's
  "Export data" and the PRs sort row). Persistent chrome is the only placement that reserves
  nothing, occupies nothing and overlaps nothing at the same time.
- **The live region is rendered unconditionally, empty when idle.** Screen readers announce changes
  *within* an existing live region; mounting a populated one and unmounting it is the unreliable
  version. Don't "clean it up" by rendering it only while refreshing.
- **The portal target is resolved in an effect, not during render** — on the initial mount the tab's
  own DOM is committed before `AppShell`'s slot exists to look up. A missing slot degrades to "no
  bar" (that's every tab's own unit test), never a crash or a stray bar in the tab.
- `e2e/tests/refresh-indicator.spec.ts` measures the bounding box of a History row during and after
  a refresh. Verified non-vacuous: an in-flow node in the indicator fails it by exactly 35px.
- **This applies to any new transient indicator**, not just this one. A *persistent* notice is the
  opposite call and stays in flow — see the reasoning in `OfflineDataNotice`'s header.

`OfflineDataNotice` is the offline half of that slot, and it reports **both** halves of the truth:
the `dataUpdatedAt` timestamp *and* `useOutboxCount`, because on these four tabs a queued write is
not merely un-refreshed — none of them has an optimistic writer, and invalidation is a no-op while
paused, so the queued set is **absent** from what's on screen. A timestamp alone reads as "slightly
old" when the list is actually incomplete.

- **Read the count from `useOutboxCount`**, the same hook `OfflineBanner` uses, so the two can
  never disagree about how much is outstanding.
- **Its wording must share no phrase with the banner's `"N changes waiting to sync"`.** Both are on
  screen at once, and Playwright (substring) and RTL both select the banner's count by that text.
