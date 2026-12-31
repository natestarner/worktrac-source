# Design system

Why this exists, and what each token is for. The enforceable rules live in
`.claude/rules/frontend-core.md`; this is the reasoning behind them.

## The problem it solves

The frontend was styled ~95% through inline `style={{}}` objects and ~90 file-local style
constants. Colour had a token layer; nothing else did. Three consequences compounded:

1. **Inline styles cannot express `:hover`, `:active` or `:focus-visible`.** That is why the app
   had zero transitions, no press feedback, and no keyboard focus indicator anywhere — not an
   oversight, a dead end. `-webkit-tap-highlight-color: transparent` also removed the one piece of
   native tap feedback iOS gives, with nothing replacing it.
2. **No scale for type, space, shadow or motion**, so every call site invented its own: 17 font
   sizes between 9 and 40px at 1px granularity, 13 border radii, 8 one-off shadows, ~40 distinct
   padding pairs. The most common padding was `14` and the most common gap `10` — both off any 4px
   grid, so nothing landed on a shared baseline.
3. **No primitives.** The card recipe was retyped ~25 times, the uppercase section label was
   redefined in 8 files at 3 different sizes, `editLinkStyle` was copy-pasted verbatim into 5.

The loudest symptom: `fontWeight: 700` appeared **132 times** and `400` appeared **3**. Almost
every string was bold, so the eye had no path through a screen.

## Where things live

| Layer | Where | For |
|---|---|---|
| Tokens | `frontend/src/index.css` `:root` | Every value the UI draws with |
| Interaction states | `index.css`, `.pressable` + `:focus-visible` | Hover, press, focus, reduced motion |
| Component classes | `index.css` component layer | `.btn-*`, `.card`, `.input`, `.select-*`, `.seg`, `.chip`, `.icon-btn` |
| React primitives | `components/shared/` | `Button`, `Card`, `Input`, `PasswordInput` (every password field: the show / hide eye), `Select` (a few short choices), `IconButton`, `SectionLabel`, `EmptyState`, `BackLink` |
| Icons | `components/shared/icons.jsx` | Vendored Lucide paths |

## The brand mark

Four circles, four fixed colours. The kit and its rules are in `docs/brand/` (tokens copied
verbatim); the full brand sheet lives outside the repo at `../logo/v3/`.

| Role | Value | |
|---|---|---|
| Orange | `#E8734A` | the large circle |
| Amber | `#F2A65A` | |
| Cream | `#F2EDE1` | |
| Rust | `#B5542D` | |
| Wordmark ink | `#3E3A37` on light, `#F2EDE1` on dark | |
| Hairline | `#BDB6AF` | cream circle outline, **light grounds only** |
| Dark surface | `#14100E` | |

Clear space on all sides is the orange circle's radius (~17% of the mark's width). Minimum
sizes: horizontal lockup 120px, vertical lockup 84px, mark alone 16px. Below ~114px the 1.5pt
hairline clamps to one device pixel — which is why `HuddleMark` draws it with `strokeWidth="1"`
and `vectorEffect="non-scaling-stroke"` rather than a scaled 1.5 (at `size=14` a scaled 1.5
resolves to ~0.16px, i.e. nothing).

**Cream is a mark colour, not a surface token.** `HuddleMark`'s pale circle used to be
`var(--color-surface)` so it would blend into whatever card it sat on. That was close enough to
cream in light mode and rendered a near-**black** hole in dark mode — the one place the mark was
being altered rather than themed.

**The hairline follows the ground, not the viewer's theme.** The cream circle is ~1.1:1 on a
white surface and needs the outline to exist at all; on a dark surface it is high-contrast on its
own and the brand sheet drops the outline. `--brand-mark-hairline` carries that per scheme
(`#bdb6af` / `transparent`), which is right for every ground that follows the viewer's setting.
`.plan-badge--plus` is the exception: its pill is a fixed light gradient in **both** schemes, so it
passes `HuddleMark`'s `hairline` prop explicitly. Keying it to the theme there would erase the
outline in dark mode and dissolve the circle into the pill.

**The app's lockup SVGs carry a deliberately cropped `viewBox`** — retightened to the brand-minimum
clear space so the header can keep `height: 52`. Restoring the kit's own canvas silently shrinks
the mark and grows the header. The derivation is in `docs/brand/README.md`.

## The three accent tokens

This is the single easiest place to reintroduce a contrast bug, so it's worth understanding.

The brand terracotta `#d4673e` is **3.44:1 on `--color-bg`** — below the 4.5:1 AA needs for normal
text, and white-on-accent is 3.62:1. One hex cannot do every accent job legibly:

**These are not the mark's `#E8734A`, on purpose.** That value is 2.93:1 on `--color-bg`,
under even the 3:1 bar for borders and the focus ring, and white on it is 3.01:1 — which
would drop the Log screen's primary CTA below AA Large. `--color-accent` is the same hue
(16°) darkened until it clears those bars: the accessible expression of the brand orange,
not a stale value waiting to be corrected. Wherever the mark itself is *drawn* it uses
`#E8734A` exactly.

| Token | Value | Use it for | Why |
|---|---|---|---|
| `--color-accent` | `#d4673e` | Fills behind large bold text, borders, icons, chart marks, focus ring | Only needs 3:1 for these; the brand hue at a legible lightness |
| `--color-accent-strong` | `#b8552f` | Fills for small/medium filled buttons | White label reaches 4.80:1 |
| `--color-accent-text` | `#a8532c` light / `#e07a52` dark | Accent-coloured text at normal sizes | 5.07:1 / 5.52:1 |

The one place `--color-accent` is a button fill is the Log screen's primary CTA, and that works
*because* it's `--text-xl` at weight 700 — past the AA Large threshold (≥18.66px bold), where
3.62:1 passes. `.btn-lg.btn-primary` encodes exactly that exception. A bigger primary CTA is also
simply better for a tool used mid-set.

## `--color-faint` is not a text colour

At its original `#b4afa6` it was **2.07:1** — it failed even the 3:1 bar for control boundaries,
and it was being used for empty-state body copy. Rather than darken it into `--color-muted` (which
would collapse the three-step text ramp), it keeps only its non-text roles — dividers, inactive
glyphs, the dashed "+ Add person" border — and every text use moved to `--color-muted`.

## Dark mode is derived, not flipped

`--color-success` and `--color-danger` were originally left at their light-mode values in the dark
theme and sat at ~3.3:1 — under AA while carrying every success and every destructive affordance.
They're re-derived toward the muted/warm end rather than a saturated neon, which would fight the
terracotta.

**A filled danger button uses `--color-danger-fill`, never `--color-danger`**: dark's danger is a light
salmon made for text, and white on it was 2.95:1 (Duet, 2026-12-25). The fill is the same red in both
themes, 5.6:1.

One non-obvious constraint: **dark `--color-danger` must stay visually separable from the
celebratory warms.** The obvious brighter reds (`#e8836a`, `#f0907a`) land within 1.1:1 of
`--color-highlight-text` — the same colour to the eye — which would make a failure and a
celebration indistinguishable. `#e07a5f` clears it at 1.23:1.

### Grounds that stay dark in both themes

The workout card, and since Duet loop 4 a shared link's cover, sit on the brand card's
`--brand-card-top` / `--brand-card-bottom` gradient with `--brand-card-ink` text in both themes, like
the home-screen icon. They are deliberately not themed; anything drawn on them (the lockup, the
drawings' cream tiles) must be chosen for a dark ground, never `prefers-color-scheme`.

### Personal records are ONE colour, and it is measured against the alert palette

`--color-record-{bg,border,text}` is the single tint every personal record is drawn in, on every
screen. The glyph — a star, a double chevron, stacked layers — is what says *which* record.

There were three tints, one per record type, and they failed in both directions at once:

- **They were not distinguishable from each other.** Measured mutual separation between the three
  text tones was 1.05:1–1.43:1 — one colour to a red-green colour-blind reader, or to anyone
  glancing at a phone in a bright gym. The tokens' own comment said so and called colour "the
  second signal"; with one tint that is now simply the whole mechanism.
- **They were not distinguishable from the ALERT palette**, which is the part nobody had measured.
  The old comment claimed separation from danger, but it compared *text* tones, while
  `SetPillRow` tints the entire pill with the **fill**. `--color-pr-est1rm-bg` was `#fbe9e0`
  against `--color-danger-bg` `#fbe6e0`: a CIEDE2000 distance of **2.21**, below the ~2.3
  just-noticeable-difference threshold. A personal record was being drawn in the colour the app
  uses for errors, and the volume tint was the warning palette by the same measure. This reached
  us as a plain user report: *the records are coloured red and yellow, which look like bad
  things.*

So the replacement is derived against **both** alert families and measured on the fill as well as
the text — light: 15.11 / 11.92 ΔE (text vs danger / warning), 10.52 / 12.05 (fill); dark: 18.11 /
11.63 and 8.65 / 5.18. It stays in the mark's own warm family (`#E8734A` / `#F2A65A` /
`#B5542D`), on the amber side.

**A pure gold is not available here, and it is worth knowing why before "correcting" this toward
one:** `--color-warning-text` `#6b5426` is itself a muted dark gold. Every candidate at that hue landed
inside 12 ΔE of it. The amber/apricot band is the only one in this palette that clears red on one
side and gold on the other.

**The warning trio is soft sand, for real warnings only** (Nate, 2026-12-25, of the old yellows: "really
harsh"): a weak connection, a failed payment, a locked login. A button on it is outlined. A number
someone hasn't typed yet is not a warning, and never wears it (`TimedReview.jsx`).

Green is not the answer either, and is now used for no record anywhere: it carried "PR" on the
Log screen and on the exercise trend chart while History and the celebration used the warm palette
— one idea, two colours, depending on the tab. The trend chart's record dot is
`--color-record-text`, ΔE 20.3 from the line's own `--color-accent`.

`--color-highlight-*` is what the old generic `--color-pr-*` trio became: a warm surface for
things that are celebratory but are *not* records (the Plus upgrade card, a routine's active step,
the "no note yet" chip, an admin role pill). Sharing one name for two meanings is exactly the drift
this change exists to undo.

Shadows are re-derived too. A drop shadow reads as depth by darkening what's behind it, and there
is nothing left to darken below `#221f1c`, so dark mode deepens the shadow *and* adds
`--elevation-hairline` — a light top inset that does the work of catching the light source, the way
native dark UIs do it. Pair them: `box-shadow: var(--shadow-3), var(--elevation-hairline)`.

## Weight carries hierarchy

Body copy is `--weight-normal` (400). Labels, links and buttons are `--weight-semibold` (600).
`--weight-bold` (700) is for headings and the single most important number in a block. `800` is
retired. Spend 700 sparingly or it stops meaning anything — which is exactly what had happened.

## Button hierarchy

`primary` / `secondary` / `ghost` / `quiet` / `danger` / `danger-solid` / `dark`, in `sm` / `md` / `lg`.

**Backing out is gray** (2.5): Cancel, Keep logging and the like are `quiet`. In the
accent, "Cancel" competed with the button it stands beside.

**The second strong button is soft charcoal** (`dark`, 2.5): the brand card's ground and cream words, the
same in both themes, 8.0:1. It was near-black, which was the harshest thing on the Log page. `--color-dark`
is still there for small tags; don't put it back under a button.

**At most one `primary` visible per screen.** The History tab previously put "Log a past workout"
(filled) directly beside "Export data" (outlined) — two equal-weight actions with two different
treatments and no rule saying what the difference meant. They became two `secondary` buttons, and
since Duet loop 4 both live in History's `···` sheet beside the search (rarely used, so they no
longer take a row above every workout).

**A screen's tools sit in one row: search, then icon buttons, then an accent `+` for "new"** (Duet
loop 4: Routines' search + sort + New routine, History's search + calendar + `···`). The icon
buttons are `IconButton` at 44px and keep their old text as `aria-label`.

Minimum heights are the iOS 44px target (`sm` is 40px for dense contexts). The primary navigation
was ~35px and the Trends switchers ~28px before this.

## Page titles

A page the bottom tabs don't name says its own name at the top (2.5, Nate's yes). About people, under a back link:
`PageTitle` (Clients, a client's check-ins, Body weight, Family). About the login, in the page's own bar beside Back,
with no names and no tabs: `PageTopbar` (Profile, App settings and the pages inside it, Plan & billing, Help, Contact
us; 2.6, Nate). A tab's own page has none, because the lit tab says it. Where one is drawn, `screenTitle.js#showsItsTitle` tells the
shell to leave out its hidden `h1`, so a page never has two.

## The signed-out screens

The welcome, sign in, sign up, the code and password screens, invites and the household picker share one look, "Daylight"
(2.5, Nate picked it 2026-12-26): `.auth-page` and `.auth-card` in `index.css`, and `AuthScene` beside them.

| Width | What shows |
|---|---|
| under 600px | the form's card on the plain page, as before |
| 600px and up | the same card, with the mark's circles around it |
| 900px and up | two sides: the website's line and Huddle on a phone, then the form with no card |
| 1200px and up | the line sits beside the whole phone, instead of above a phone that runs off the page |
| 1800 x 900 and 2200 x 1200 | the form is drawn larger (`zoom`), so it doesn't look lost on a big monitor |

- **`/welcome` is the first screen on a device nobody has signed in on** (Nate, 2026-12-27: "B with the logo"): the
  brand's line, Apple, Google and email on one screen, and Sign in beneath. `ProtectedRoute` sends only an ordinary
  visit there. A followed link, an invite, `/connect`, a reset and `/register?plan=pro` go where they always did, and
  so does a device with a remembered way in (`usedSignInMethods`). The way on is `/register`, whose Back returns.
- **The scene is decoration.** It is `aria-hidden` with an empty `alt`, the picture is lazy (a phone never
  downloads it), and if it can't load the phone goes away and the form is untouched. Nothing about the form
  may depend on it.
- **The picture is the website's**, byte for byte: `marketing/assets/shots/device-iphone.jpg` and
  `frontend/src/assets/device-iphone.jpg`. `marketing-demo-shots.mjs` saves both, and `check-marketing.sh`
  check 17 fails when they differ. A new website picture therefore changes this page too, which is what Nate
  asked for. It is a copy because the website is another origin.
- **The phone's CSS is the website's** (`.device--iphone` in `marketing/styles.css`). Change the two together.
- **The form is 400px wide beside the scene** because Google's own button can't be wider, so Sign in, Apple
  and Google line up. In a short window (760px and under) the logo shrinks, so the form fits 1366 x 650.
- **On a phone, sign-in fits without scrolling, Apple and Google included** (Nate, 2026-12-30), at 402 x 653, which is
  what Brave leaves of an iPhone with its bars showing. Two things hold it: `.auth-page` is as tall as what is on the
  screen (`100dvh`; `100vh` is the screen with the bars gone, so even a short page scrolled over an empty band), and
  the phone's logo and gaps are small. An iPhone SE in Safari still scrolls a little.
- **Each of them opens at its top**, however far down the last was: `AuthScene` asks for it (`openAtTop`).
- **A photo or a short video could take the phone's place**: replace `PhonePicture` in `AuthScene.jsx` alone.
  Nate would like one, but good pictures of people training together are hard to find. Stock ones were
  turned down on 2026-12-26.
- **The line's font file holds only the line's letters** (Barlow Bold, 4 KB). New words need a new
  file, or the missing letters show in the system font:

  ```bash
  pyftsubset barlow-latin-700-normal.woff2 --text="One screen, everyone’s workout." \
    --flavor=woff2 --layout-features=kern --output-file=frontend/src/assets/barlow-tagline.woff2
  ```

  The input comes from the npm package `@fontsource/barlow`; the license is `barlow-LICENSE.txt` beside it.

## Vertical rhythm

The space scale says which values exist; this says which one a gap gets. Before it, each tab picked
its own: the Log picker's blocks sat 22, 16 and 20px apart, History's controls 20/18/14px, and the
PRs tab put one flat 10px between everything from a field label to the first record. Nothing was
wrong at any one gap. The screens just had no pattern the eye could learn, so controls ran into the
content they controlled and the History legend read as the first line of the list.

| Relationship | Gap | Where |
|---|---|---|
| A heading to what it heads | `--space-2` | `SectionLabel` → its cards/chips/field; a History date → its card |
| A screen's back link to what follows it | `--space-3` | `BackLink` → a page's first section; the Log screen's link row → the routine card or exercise name |
| One control to the next, inside a controls block | `--space-3` | Search → tag chips → legend; the History/Routines button row → search |
| A controls block (or top action row) to the content it acts on | `--space-6` | History, PRs and Routines |
| One card to the next, inside a list | `--space-3` | Log quick-start routines, PRs rows, Routines cards, Trends tiles and charts |
| One content block to the next | `--space-5` | Log picker sections; History sessions; Trends tiles → charts |

The two ends are what matter. Controls sit **tighter** together than content does and are set
**further** from it, so a toolbar reads as one thing that sits over the list. (Lists were 8, 10, 10
and 12px apart depending on the tab.)

Two structural consequences:

- **A shared component carries no outer margin.** `ExerciseFilterBar` used to end in its own 18px
  `marginBottom`, so History and PRs could not put the same gap below it. It is now a gap-driven
  stack and each caller wraps it in its controls block.
- **Top-of-tab actions are one row of equal secondary buttons** (History's "Log a past workout" /
  "Export data", Routines' "New routine" / "Reorder routines"). A lone text link on its own row
  costs as much height as a button row and is harder to hit. Trends' range toggle is that tab's
  controls row, so it spans the width too, and stays under the header as the page scrolls.
- **Full-width actions are `Button` secondary**, not a hand-rolled grey fill — "+ Add your own
  exercise" and Settings' Export / Import were the last three drawn that way.
- **Numbers that are also buttons are `MetricTiles`** (`.metric-tiles`): a number over its name, in the
  segmented control's own look. Trends uses it to pick what a chart counts.

## Motion

`--dur-fast` (120ms) for press, `--dur-base` (180ms) for hover and colour, `--dur-slow` (280ms) for
enters and exits. Durations are short deliberately: this is a tool used mid-set, and anything that
makes the UI feel like it's waiting on an animation is wrong.

### Press feedback is opt-out; the hover treatment is opt-in

`.pressable` was originally the only thing that gave a control any feedback at all, and it reached
about 40 of the app's ~100 buttons. The other sixty had **nothing** — because the rule that removes
iOS's own tap feedback (`-webkit-tap-highlight-color: transparent`) is global, while the rule that
replaced it was not. `ExerciseChip`, the primary tap target of the most-used screen in the app,
was one of them.

So the `:active` scale now applies to every `button`, and `.pressable` carries the hover treatment
and the colour/shadow transitions on top. The split follows what each rule needs to know:

- A **press** needs to know nothing about the control, and `transform` costs no layout — so it can
  be global and can never fight a call site's own styling.
- A **hover/colour transition** has to know what it is animating, so it stays opt-in.

The general form: **a replacement for a browser default must have the same reach as the default it
replaced.** An opt-in replacement for a global removal will always drift, and this one did.

Three things are easy to get wrong:

- **A button stretched over its row or card by `::after` must not scale.** A transform makes the button itself what
  `::after` is measured from, so the press shrinks the tap area to the name, and the finger lifts off outside it: no
  click, except on the name (Nate, 2026-12-31; the cards on the Routines tab had it since 2.5). Add such a button to
  the rule in `index.css` that says `transform: none`. `click()` in a test lands on the name and never sees it:
  `program-page-taps.spec.ts` presses beside it.
- **Guard `:hover` with `@media (hover: hover)`.** Without it iOS applies `:hover` on tap and leaves
  the control lit until you touch something else.
- **`prefers-reduced-motion` reduces animations to one instantaneous frame rather than removing
  them**, so anything depending on an `animationend` event still fires.
- **That blanket rule is wrong for an *indefinite* animation whose end state is "gone".** Collapsing
  an infinite sweep to one frame parks it at its final off-screen position, i.e. deletes the
  indicator outright for the people who asked for less motion. `.refresh-indicator-bar` therefore
  carries its own `prefers-reduced-motion` block with a static full-width line. Any new looping
  animation that *communicates* something needs the same check: ask what one frame of it looks
  like, and whether that still says the thing.

## An indicator for a transient state must not move the content it reports on

`RefreshIndicator` is a sweeping bar pinned to the sticky chrome's bottom edge
(`.refresh-indicator-slot`), portalled there out of the tab's own tree. It is absolutely
positioned, so it costs zero layout in the tab panel and can start and stop without displacing a
pixel.

It was an in-flow "Refreshing…" pill at the top of History/PRs/Routines/Trends, and with a 60s
`staleTime` that meant the page dropped ~35px and snapped back every time a background refetch ran
— measured exactly, and now asserted, in `e2e/tests/refresh-indicator.spec.ts`. **The thing
reporting on the content was shoving the content around**, which is worse than not reporting at
all: the value you were reading moves out from under you.

The two obvious fixes are both worse, and were rejected:

- **Reserve permanent space** for it. Buys smoothness on four tabs with a strip of dead space that
  is empty ~99% of the time, on a layout that is mostly consumed on a phone held mid-set.
- **Float it over the tab content.** There is no safe anchor — top-right lands on History's
  "Export data" button and on the PRs sort row. That trades a jump for an occlusion.

Putting it in chrome that is *always* on screen is what makes "reserve nothing, occupy nothing,
overlap nothing" possible at once. The rule generalises: **a transient indicator belongs in
persistent chrome, not in the flow of the thing it describes.** A *persistent* notice is the
opposite case and stays in flow — `OfflineDataNotice` is a sentence you are meant to stop and read,
it stands for a whole outage, and it must not sit on top of the data it is qualifying.

The announcement is separate from the bar and stays in the tab's tree as a `.sr-only` live region,
rendered unconditionally with its text swapped in and out. Screen readers announce changes *within*
a region that already existed; mounting a populated region and unmounting it is the unreliable
version. `.sr-only` is `position: absolute`, so it is zero-layout and can be left in place for free.

## Modals

One primitive, `components/shared/Modal.jsx`, behind every dialog in the app. It owns the portal
(the `.app-chrome` stacking-context trap is why), the focus trap and restore, the body scroll lock
with scrollbar-width compensation, the `center` / `bottom`-sheet variants, and — since the
dismissal rework — the header row.

**It does not close on a backdrop tap, and that is the deliberate part.** The app is used
one-handed on an iPad mid-set. A stray thumb on the scrim discarded a half-built routine or an
unsaved note, with no confirmation, no undo, and no way to tell it had happened until you looked
back at the list. The remaining exits are all deliberate acts: the header X, a footer
button, Escape, and the browser's Back.

Escape survives the removal on purpose. `Modal` installs a focus trap, so without it a keyboard
user has no exit at all — and unlike a mis-tap on a scrim, pressing Escape is never accidental.
It is also moot on the iPad, which is where the mis-taps happened.

**The browser's Back closes what is open before it leaves the page** (Nate, 2026-12-30, on best practice: people see an
overlay as a page of its own, so they expect Back to close it). It does what the X does, typed text included.
`hooks/useBackCloses.js` asks for it: `Modal` does, and so do `useDialogFocus` (Day 1, the Plus card), `PRCelebration`,
the tour and the account menu. `lib/sheetHistory.js` does it, under the router (`HuddleRouter`):

- While anything is open there is one extra history entry on top of the page's, a "step". Back pops it, and the top sheet
  closes. If something is still open (a sheet on a sheet, one that asks first), the step is put back.
- React Router never hears about steps, and neither does any screen. A navigation from inside a sheet takes the step's
  place; `navigate(-1)` counts from the page; the step has the page's own `idx`, so `useGoBack` reads it right.
- A replace from inside a sheet (`useKeepPlace`) can't reach the page's own entry, which is under the step. It is kept
  (in sessionStorage once the page is left) and written when that entry is landed on.
- Closing a sheet with the X pops the step, which the browser answers a moment later. A navigation made in between waits.
- **That step back is asked for once, however long the answer takes.** It was asked for again after a second, and a slow
  phone answered both: the second one left the page (Nate, 2026-12-31, thrown out of a new routine while building a
  program). If the browser never answers, the step stays, and costs one Back that does nothing.
- Rejected: catching Back and going forward again, with no step. It can't work on the first page of a tab, where Back
  leaves Huddle, and Safari's swipe would show the wrong page.
- Known and left: after a sheet is closed with the X, the browser's Forward is lit, and does nothing.

The header is `position: sticky` with negative margins cancelling the panel's own padding. The
panel is capped at `min(80dvh, 100%)` (`.modal-panel`) -- never taller than the part of the screen the keyboard
leaves visible (`lib/visibleViewport.js`) -- with its own scrollbar, and the routine builder is genuinely taller than
that, so a static X would scroll out of reach — which is precisely what would make "the backdrop
no longer closes this" feel like a trap rather than a safeguard.

Two smaller consequences worth knowing:

- Passing `title` also wires `aria-labelledby`. Before this, only `ConfirmDialog` labelled its
  dialog at all; the other fourteen announced as an unnamed dialog.
- The X is skipped by the open-focus query (`[data-modal-close]`) but stays in the Tab cycle. It is
  first in DOM order, so without the exclusion it would take the focus that belongs to the name
  field, note box or first stepper.

`PRCelebration` is deliberately not a `Modal` — it is a transient celebration overlay, not a form,
and click-anywhere is the right gesture for it (except on its "Your climb" page, where a tap is someone
reading a graph). The card inside is `NewPrCard`; its story is in `log-screen.md`.

## Icons

`components/shared/icons.jsx` vendors ~16 Lucide paths (ISC, attributed in the file) rather than
depending on `lucide-react`: we need 16 of 1500+, the frontend keeps its runtime dependency list
short, and the barrel import makes Vite pre-bundle ~1500 modules on a cold dev start.

These replaced emoji (📝, 📌), which render as full-colour platform-specific art — they ignore the
theme, ignore the accent colour, and look different on every OS.

**Not everything glyph-shaped should become an icon.** The `+` in "+ Add person" and the stepper's
`+`/`−` stayed as text: they render identically everywhere, inherit colour and weight, and were
never the problem. They are also what 17 and 10 test call sites respectively select by. See the
testing note below. (A third such glyph, the on-screen numeric keypad's `⌫`, no longer applies —
the keypad itself was removed in favour of a native input; see `exercise-favorites-redesign.md`'s
2026-08-10 entry.)

## Testing constraint worth knowing before you change any label

Both test layers select controls by their accessible name, and they behave differently:

- **Playwright** matches `getByRole(role, { name })` as a **case-insensitive substring** unless you
  pass `exact: true`. So a new control whose label *contains* an existing one on the same screen
  ("Edit note for this workout" beside "Edit") will break a `toHaveCount` assertion elsewhere.
  Keep labels on one screen mutually non-containing.
- **React Testing Library** matches the accessible name as a **full string**.
- **RTL's `getByText` concatenates only DIRECT text-node children.** Splitting a string into spans
  for styling — e.g. dimming the unit in `135 lb × 8` — silently breaks every `getByText` on it.
  That specific change was tried and reverted; ~20 assertions in `ExerciseDetail.test.jsx` look
  rows up that way and then navigate via `.parentElement`.

When converting a text button to an icon button, the icon is `aria-hidden` and the **button** keeps
the label, verbatim.

## PWA

The manifest declares `display: standalone`, so `index.html` sets `viewport-fit=cover` and the
chrome classes use `env(safe-area-inset-*)`. Without `viewport-fit=cover` those insets all resolve
to `0px`. `theme-color` has light and dark variants and tracks `--color-bg`, not the accent.

## Deliberately not migrated

The admin portal (separate chrome, internal-facing).
