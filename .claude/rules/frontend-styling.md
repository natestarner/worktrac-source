---
paths:
  - "frontend/src/components/**"
  - "frontend/src/index.css"
  - "frontend/src/lib/visibleViewport*"
  - "frontend/src/lib/focusTrap*"
---

# Frontend styling, chrome and dialogs

Full story, measurements and tests: `docs/architecture/frontend-reference.md` (same headings) and
`docs/architecture/design-system.md`.

## Use the tokens and the primitives

**A raw literal in a component is the bug**: every value is a token in `frontend/src/index.css`.

- **Primitives first** (`components/shared/`): `Button`, `Card`, `Input`, `SearchInput` (every search
  field), `IconButton`, `SectionLabel`, `EmptyState`, `BackLink`, `SegmentedToggle` (settings
  choices), `Switch` (on/off). At most **one** `variant="primary"` per screen.
- **A `Button` mid-action is `aria-disabled` + `aria-busy`, never `disabled`**, and its label goes
  transparent, never `visibility: hidden`: otherwise focus drops out of the dialog and Escape dies.
- **A child never sets `visibility: visible`**: it shows through a hidden ancestor.
- **A page no tab names has a `PageTitle`** (add it to `showsItsTitle`), or, about the login and not a person, a
  `PageTopbar` with no names or tabs (`isAccountPage`). Cancel buttons are `quiet`.
- **A new device opens on `/welcome`; everything else signed out goes to Sign in** (`ProtectedRoute`).
- **Signed-out screens use `.auth-page`, `<AuthScene />` and `.auth-card`.** The scene is decoration: the form
  never depends on it. Its picture must stay the website's (`design-system.md`, "The signed-out screens").
- **"← Back" is `BackLink` (or `PageTopbar`) with `useGoBack()`**, never a bare `navigate(-1)`.
  After a switch to somebody else it goes to the page's own home: one step back is the other person's page.
- App settings pages are `/app/settings/<id>`; the ids are addresses, so don't rename them.
- **Interactive things carry `className="pressable"`** and reach 44px (40px in dense rows). Press
  feedback and the focus ring are global. A name stretched over its card by `::after` joins the `transform: none` rule
  in `index.css`, or only the name can be tapped.
- Vertical gaps follow the rhythm table in `design-system.md`. Shared components have no outer margin.
- **Accents:** `--color-accent-text` for text, `--color-accent-strong` for small filled buttons,
  `--color-accent` only for fills behind large bold text, borders, icons and focus ring (it fails AA
  as small text). Don't "correct" it to the mark's orange. **`--color-faint` is not a text color**;
  use `--color-muted`.
- **A person's circle is `PersonCircle`, by `personId`**; `usePlayPeople` for the hex itself. The color is
  saved to them (`people.color`), never picked by place in a list. Keys match `PersonColor.java`'s, in
  its order; each hex clears 4.5:1 under white.
- **Inputs stay at `--text-md` (16px)**, or iOS zooms on focus.
- Shadows pair with the hairline: `var(--shadow-3), var(--elevation-hairline)`.
- Guard `:hover` with `@media (hover: hover)`. Fixed chrome needs `env(safe-area-inset-*)`.
- **Screen-filling boxes use `var(--viewport-min-height)`, never `100vh`** (build-enforced).

**The brand mark:** never recolor its four circles (cream is not a surface token). Geometry lives once
in `huddleMarkGeometry.js`. A ground that stays light in both schemes passes `hairline` explicitly. The
wordmark in `AnimatedLockup` is static, its first render is the finished logo, and its hit area is the
resting box only. The lockup SVGs have a cropped `viewBox`: read `docs/brand/README.md` first.

## Sticky chrome (top)

- **A window under 600px is a phone** (`usePhoneLayout` and index.css's "Phone chrome", the same query).
  Phone: tabs fixed at the bottom with icons, no logo row, and the person bar always sticks with the account
  button at its end. 600px and up: as below, tabs are words alone. No setting.
- **A phone on its side is the same chrome with the tabs down the left edge** (`PHONE_SIDEWAYS`, and index.css's
  "A phone on its side"). The one place that asks what the device is, so an iPad's split window with the
  keyboard up is never matched. Anything `fixed` to the left clears `--tab-rail-width`; the notch is
  `--page-inset-left`, not `env()`. `phone-sideways.spec.ts`.
- **One `UserMenu`, one `TabsNav`.** CSS moves the tabs; only the account menu changes parent. e2e finds
  the menu's button by `.account-menu`, never `.header-bar` (a phone has none).
- `AppShell` renders **one** sticky box (`.app-chrome`), a contiguous run ending at the tab bar. The
  person bar appears only at 2+ people (always on a phone); the lockup is never in it.
- `.refresh-indicator-slot` and the `::after` hairline are positioned on its bottom edge: keep them in.
- Menus hanging out of the header use `--z-header-menu`, above `--z-app-chrome`, or the chrome eats
  their clicks.
- Crossing 1↔2 people remounts `PersonPillBar`; new local state there must survive or not matter.
- Pixels are proven only in `sticky-chrome.spec.ts`; jsdom has no layout.

## Bottom chrome (`SessionBar`, and a phone's tabs)

- **One look for all three bars**: the timed player's, a routine's (`RoutineBar`) and a plain workout's
  (`WorkoutBar`: the exercise logged LAST, not the last one started; `useLastExercise`). Same height always.
- **Clear the bottom with `--bottom-chrome-height`** (session bar + tabs), never `--bottom-bar-height`.
- **While a field that opens a keyboard has focus, every bottom bar is `display: none`** (phones and touch
  screens) and its room stays reserved, so nothing moves. Don't show one over the keyboard.
  They come back only after the tap that ends typing (`lib/bottomBarsWait.js`), or they land on Log set and
  take it (`log-keyboard-shrink.spec.ts`).
- **One `position: fixed` box, never stacked siblings.** The phone's tabs are the one exception, because
  their height is a constant (`--tab-bar-height`). The chosen tab's block is gray, never the accent. Its height never changes when the timer
  starts, and it **reserves** its space.
- **The bar itself sets `--bottom-bar-height` on `document.documentElement`**: `ServiceWorkerUpdater`
  and `Toast` need it too. Tests must check that the END of a scrolling page clears the bar.
- Phone status is two lines but ONE string. Past target reads "0:22 over", in words.
- **While a timed routine plays, the bar IS the mini player** (`PlayingBar.jsx`): same place and
  height, one button, no tray. Don't add a second fixed bar.
- **A self-paced routine draws its contents too** (`RoutineBar.jsx`, `log-screen.md`), from its start,
  before any workout: keeping the screen awake still waits for the workout.
- **"End workout" opens ONE sheet (`EndWorkoutSheet`), and the End closes it: no screen after it** (Nate, 2027-01-02); open state is UIContext's `endSheet`, shared
  with the routine form (`log-screen.md`).
  - The card and its headline are live while asking and **CAPTURED at the End tap, never recounted**.
    One reading for it, `useWorkoutCard`: a finish on the Apple Watch captures the same card before it
    ends the workout here, and opens the sheet already on "Workout done" (`watch/WatchFinish.jsx`).
  - The rating ask and `tryForceUpdate` run when the sheet CLOSES after the End; the rating COUNT is
    at the tap. Every exit after the End is `onClose`, every one before it `onCancel`.
  - The sheet keeps one position in SessionBar's tree, or ending remounts it.
  - `workoutHeadline.js` only chooses among the folds' answers; no arithmetic of its own.

## Modals

- **Every dialog goes through `Modal.jsx` and never closes on a backdrop tap.** Exits: X, a footer
  button, Escape, the browser's Back. Every modal has a title and a way to close. `onClose` drives X, Escape and Back.
- **Back closes what is open before it leaves the page** (Nate, 2026-12-30): `useBackCloses`, already in `Modal`. Anything
  else that opens over a page calls it. Never write a history entry for a sheet yourself; how: `lib/sheetHistory.js`.
- **The app's router is `HuddleRouter`**, not `BrowserRouter`: a navigation made any other way misses the open sheet's step.
- `openConfirm`: the title asks the question, the message states only the consequence.
- The X is named "Close"; no other control in the dialog may contain that word.
- **The page is locked by CSS** (`body:has([data-scroll-lock])`); never write `overflow` on the body.
- Closing returns focus to the opener, else `#main-content`; never let it fall to `<body>`.
- **The scrim is sized to the VISIBLE viewport** (`--visible-viewport-*`), not `inset: 0`.
- **A centered dialog is centered once, then HELD** (`restTop`). Don't go back to
  `alignItems: center` on an open dialog.
- **The panel has no padding**; the sticky header and the content wrapper own theirs. No negative
  margins, and keep the gap below the header on the plain wrapper
  (`docs/incidents/2026-08-10-sticky-modal-header-clips-first-field.md`).
- `PRCelebration` is deliberately not a `Modal`: it persists until dismissed, has its own focus trap,
  and **keeps its scrim tap**. Its "Your climb" page swallows taps, so reading the graph never closes it.

## Movement drawn in code: one mechanism (`lib/motion.js`)

- **`playMotion` / `useArrival` only**, never `element.animate` elsewhere. Rules and every moment: `motion.md`.
- **Never delays a tap, never leaves anything behind, nothing with Reduce Motion.** One curve per thing that moves.
- Nate chose each one. No turning, and confetti only for a PR. "Day 1" and "Unlocks" keep the Huddle logo on them.

## Keyboard and scrolling: one mechanism (`lib/visibleViewport.js`)

- `trackVisibleViewport(scrim)` publishes **on that scrim only**. ⚠️ Never on the root or app-wide:
  every keyboard frame would restyle the page.
- `revealFocusedField` is the one reveal. On the page it runs only in the native app.
- A screen about one text field is a SCREEN, not an overlay (`exercise-picker.md`).
- **History/PRs search:** the keyboard closes on Search or a tap outside, **never on a drag** (Safari
  blanks the list). SessionBar is `display: none` while the field has focus.
- `--sticky-chrome-clearance` is measured from `.app-chrome`, not guessed.

## Freshness

- Cached views paint at once; skeletons only on a genuine first load.
- **A transient indicator must not move content.** `RefreshIndicator` is portalled into the chrome's
  slot, resolved in an effect, with an always-mounted `.sr-only` live region. No reserved slot, no
  in-flow pill.
- `OfflineDataNotice` stays in flow and shows both `dataUpdatedAt` and `useOutboxCount`. It must share
  no phrase with the banner's "N changes waiting to sync".
