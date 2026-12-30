# Marketing site: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `marketing.md`. Change a rule there
first, then record the story here.


Full narrative: `docs/marketing-site.md`.

## Two audiences, two pages — and the guard now reads both

The homepage converts **people who lift in the same room**: couples, lifting partners and families.
`for-trainers.html` converts **trainers**. Until 2026-12-23 the homepage spoke to families only; Nate
widened it, with the App Store listing, because the app fits more than families. The
basement photo and story stay. It must never sound like a social app, so avoid "train together",
"share" and "community" in headlines. Diluting one page
three ways, or hiding two-thirds of it behind a JS audience switcher, trades a working page for one
competing for three sets of keywords.

`pricing.html` is the third page and a different kind: it is the ONE place a four-column comparison
belongs, for somebody deliberately comparing rather than arriving with an audience already in mind.
`.compare` is built for three columns, so it takes `.compare--four`, which lets the TABLE scroll
sideways inside `.compare-wrap` rather than compressing the feature name to nothing. That is the one
sanctioned horizontal scroll on this site: a table may scroll in its own container, the PAGE may not.

⚠️ **Every new `<td>` needs its `data-label`.** Below 720px `.compare` flattens into stacked rows and
each cell draws its column name from `td::before { content: attr(data-label) }` — a cell without one
loses its heading entirely on a phone, and the gap is invisible at desktop width.
`pricing.spec.ts` asserts there are zero such cells.

Adding a third audience page (`for-teams.html` is the planned one) means copying the shape:

- **Shared header, footer and `styles.css`; its own hero, proof, pricing and FAQ.**
- **Its own `<title>`, description, canonical and `og:url`** — check 6 now fails a page with no
  canonical *and* a page sharing one with another page, which is how an audience page silently stops
  being indexed.
- **Name no environment: every absolute URL is `__SITE_ORIGIN__/…` or `__APP_ORIGIN__/…`, and the
  head carries `<meta name="robots" content="__SITE_ROBOTS__" />`** (checks 4, 8 and 14). Each
  deploy fills them (`site-origins.md`). A hardcoded `https://huddle.fitness` sends lower's visitors
  and link previews to production, and a page without the robots placeholder is indexable on lower
  alongside the real one. Neither is visible from the page. Add the page to `PAGES` in
  `e2e/marketing-tests/site-origins.spec.ts` too.
- **Add it to `sitemap.xml`** (check 9).
- **Add an explicit route to `staticwebapp.config.json`** (its `no-cache` header, and the
  extensionless rewrite). Without the rewrite, `/for-teams` answers 404; the `.html` file itself
  still serves.
- **Exactly one `<h1>`.** `search.spec.ts` asserts it on every indexable page.
- **One discreet link each way.** The header link is `site-nav__link--optional`, which hides at
  ≤760px; the footer link does not hide, so it counts against the width below.

⚠️ **`check-marketing.sh`'s checks 2, 4, 5 and 6 used to read `index.html` alone.** That was fine
while it was the only page and silently useless the moment it was not: a second page could ship with
broken asset paths, a hardcoded dev host, missing `alt` text or a duplicate canonical and every check
would still have passed. They loop `marketing/*.html` now. **A new check must loop too.**

⚠️ **The footer link row is a width budget.** `.site-footer__links` was `display: flex` with no
wrapping; at five links it fit 390px and the sixth pushed the page into horizontal scroll — which
presents as *the whole page* scrolling, not as a wrapped footer, because nothing there clips. It
wraps now, but every added link still costs width somewhere. `landing.spec.ts`'s horizontal-scroll
assertion is what catches it.

⚠️ **Every page's footer names the legal entity: "Huddle is made by Starner Consulting Co."**
(`.site-footer__legal`, its own full-width row, so it costs the link row nothing). Apple's
Organization enrollment and App Review, and Google Play, check the seller against a website that
names it, and the seller name is the legal entity **exactly**, "Co." included. Terms §1 says the
same. Don't shorten it to "Starner Consulting", don't drop it as footer clutter, and give any new
page the same line. `landing.spec.ts` asserts it on every page.

**Under it, `.site-footer__trademark` carries the copyright and trademark notice** ("Huddle™ and the
Huddle logo are trademarks of Starner Consulting Co."; HUDDLE is filed with the USPTO, serial
50214775). That line is the site's ONLY trademark claim: Nate chose no ™ beside the header wordmark
or in the logo, to keep the brand clean. Give any new page the line, and when the registration
issues, change ™ to ® here, in Terms §14, and in the six email footers together.
`landing.spec.ts` asserts it on every page.

## Unknown URLs answer a real 404, and the structured data is a second copy

- **`404.html` is served WITH the 404 status** (`responseOverrides` rewrites to it and sets no
  `statusCode`). It was `/index.html` with a 200, which told search engines every mistyped or
  retired URL was a duplicate homepage. Never put `"statusCode": 200` back; check 12 fails it.
  `404.html` is `noindex`, has no canonical and is not in the sitemap, so checks 6 and 9 skip it.
- **The JSON-LD in `index.html` and `for-trainers.html` restates the page by hand** (no build
  step). Its FAQPage is the visible FAQ word for word, and its offer prices must appear on
  `pricing.html`. Edit an FAQ answer or a price and update the JSON-LD in the same change;
  `search.spec.ts` fails when they drift.

## `support.html` is the support URL other systems point at

Stripe's customer support URL (on every receipt) and the App Store listing's support URL both name
`https://huddle.fitness/support.html`. It must stay **public and readable signed out** — the people
who follow it (an unrecognized charge, a forgotten password, a cancelled subscriber) mostly cannot
sign in, which is why it is not the app's `/app/help`. Don't move or rename it without updating
Stripe (Settings → Business → Public details) and `docs/app-store-submission.md`. Its answers
restate Terms §5–6 (cancellation, the 30-day refund); change them together.

## `/.well-known/openai-apps-challenge` verifies the ChatGPT plugin's domain

OpenAI's plugin dashboard (Starner Consulting Co. org, plugin "Huddle") verified `huddle.fitness`
by fetching `https://huddle.fitness/.well-known/openai-apps-challenge` and comparing the body to its
token exactly. The token is `openai-apps-challenge.txt` at the site root, and a
`staticwebapp.config.json` route rewrites the well-known path to it. **Don't move it into a real
`.well-known/` folder**: CI's `upload-artifact` drops hidden folders, so it would never deploy.
Don't delete either half, or add a newline to the file; check 16 fails all three. The local preview
server ignores SWA routes, so only the deployed site proves the route (`curl` it after a deploy).

## `family-safety.html` is the plain-language privacy policy for parents

The App Store description points at `/family-safety` (the extensionless rewrite; check-marketing
asserts it), and the app links it from Settings → Legal and the Enable login dialog — **on family
accounts only** (`vocab.account === 'household'`), since a trainer's clients are not their kids.
Every claim on it restates `privacy.html`'s Children section or the role ladder
(`coaching.md`, `AccountRole.managerPermissions`); **change them together**.

- ⚠️ **Never write "only you" about sign-ins.** A trusted member (`MANAGER`) holds `MANAGE_LOGINS`,
  so they create and remove family members' sign-ins too. Only removing a PERSON, making someone
  trusted, and billing are the owner's alone. The page, `privacy.html` and the handbook's "Setting
  one up for a child" all said "only you" until 2026-11-29, nine days after trusted logins shipped.
- Backups: the page says what `privacy.html` says ("within 35 days"). Change both or neither.
- The "Who sees what" drawing is inline SVG styled by `.circle-diagram__*` classes (colours from the
  tokens, so dark mode follows; the avatars use the brand mark's four fixed colours). Its text is
  sized for ~0.7 scale at 390px: verify a wording change there at phone width.

## The inline brand mark carries a ground-aware hairline

The four-circle mark is inlined in `index.html` (header **and** footer), `privacy.html` and
`terms.html`. Its cream circle is ~1.1:1 on the light page ground, so it takes a
`.brand__mark-hairline` circle; on the dark ground it is high-contrast on its own and the
brand sheet drops the outline, so the rule goes to `stroke: none` rather than to a dark
stroke. Both marks sit on the page background, which follows `prefers-color-scheme`, so
keying it to the media query is correct **here** — the app has one caller whose ground stays
light in both schemes and pins its own value instead (`HuddleMark.jsx`).

The mark's four colours are fixed (`#e8734a` / `#f2a65a` / `#f2ede1` / `#b5542d`) and the
`viewBox` / `width` / `height` on those `<svg>`s are load-bearing sizing — leave them alone.
`scripts/check-marketing.sh`'s check 7 fails the build if the retired teal `#163b3e` comes
back. Full kit: `docs/brand/README.md`.

## `prefers-reduced-motion`: capping `animation-duration` alone is not enough

`marketing/styles.css`'s reduced-motion block was found (2026-08-23, live-tested, not
theoretical) to leave every scroll-reveal section permanently at `opacity: 0` — capping
`animation-duration`/`animation-delay` to near-zero does **not** reliably make a
`fill-mode: both` animation land on its `to` keyframe in Chromium; the active window is short
enough to fall between two rendered frames, and the element sticks at its pre-animation state.

Any new CSS animation whose start state differs visually from its resting state (opacity,
color, transform — anything a viewer would notice) needs an **explicit** reduced-motion
override forcing the resting state, in addition to (not instead of) the duration/delay cap:

```css
@media (prefers-reduced-motion: reduce) {
  .your-animated-thing {
    opacity: 1 !important;
    transform: none !important;
  }
}
```

Don't trust "the duration is basically zero, so it'll look instant" without checking under
`prefers-reduced-motion: reduce` specifically (Playwright: `page.emulateMedia({ reducedMotion:
'reduce' })`) — the same gap likely exists in `frontend/src/index.css`'s reduced-motion block,
which uses the same duration-only pattern; that's a separate app-side fix, not covered by this
rule's `marketing/**` scope, but worth knowing before assuming either one is safe.

## `<video>` needs its own `height: auto` — the base `img` rule doesn't cover it

`styles.css`'s base rule is `img { max-width: 100%; height: auto; }`. `<video>` isn't an `<img>`,
so that rule never applies to it — and unlike `<img>`, an unstyled `<video>`'s `height` HTML
attribute applies as a real, literal CSS height (a low-specificity presentational hint) that
`width: 100%` alone does **not** override. Ship a `<video>` with `width`/`height` attributes
sized for its native resolution and only a `width: 100%` rule, and the box keeps that literal
height regardless of how far the width shrinks — barely visible at a wide column (~10% too
tall, letterboxed by the browser's own `object-fit: contain` default), badly broken at a phone
width (nearly 2x too tall, most of the card blank). Found on the deployed lower site, 2026-08-24,
after shipping to `main` with only a desktop-and-mid-width check.

Any `<video>` (or a selector that's meant to style both `img` and `video` together, like
`.figure`'s) needs an **explicit** `height: auto` alongside `width: 100%` — don't assume parity
with `<img>`'s styling just because the two look similar in markup. Verify at a genuinely narrow
width (390px), not just desktop: the distortion scales with how much the width shrinks, so a
desktop-only check can look "close enough" while a phone-width check is unmistakably broken.

## Product screenshots: one script, one household

Every image in `marketing/assets/shots/` and the link preview `assets/og-image-<yyyy-mm>.png` (renamed whenever it changes, so caches refetch it) comes from
`e2e/tools/marketing-demo-shots.mjs`, captured from the demo household (Alex, Sam, Jordan) in
the SCREENSHOT account (`screenshot_demo.txt`; refresh it first with `demo-household.mjs
--replace`, docs/app-store-submission.md), the same people the App Store screenshots show. **Don't add a capture from anywhere else**
(an on-device photo, a real family's account; the exceptions are the Home Screen widgets and the Apple Watch screens,
which CI captures with sample data: `docs/marketing-site.md`, "The widgets" and "The Apple Watch"): it brings back mismatched names and a real family on
a public page, which is what this replaced on 2026-10-27.

- **Never capture from the reviewer's account** (`reviewer_demo.txt`): App Review signs in to it,
  its `workout` scene would log sets there, and its data ends on 2026-10-26.
- **Every scene's browser signs in, against a cap of 20 sign-ins per hour per email.** A full run
  is 8. Repeated runs empty that account's bucket until it refills (one every 3 minutes).
- **After a re-take, bump the `?v=<yyyymmdd>` on every screenshot and `styles.css` URL** (all pages).
  `/assets/*` is cached for a week and `styles.css` for an hour, so new images under the same file
  names kept showing the OLD screenshots to anyone who had visited that week (2026-11-10, on an
  iPhone, right after #522 deployed). `check-marketing.sh` check 15 fails an unversioned reference;
  it cannot tell a stale version from a fresh one, so the bump is on you. A spec matching an asset
  URL must allow the query (`(\?|$)`, not `$`), or its "never fetched" check passes vacuously.
- **After a re-take, update each `<img>`'s `width`/`height`.** `landing.spec.ts` fails any image
  whose declared shape doesn't match its file.
- **The household clip** comes from `e2e/tools/marketing-demo-clip.mjs`, and it writes too (one
  set for Sam, deleted after). Its MP4 must come from Edge's WebCodecs encoder + `mp4-mux.mjs`,
  **never Edge's MediaRecorder**: that MP4 freezes between keyframes, and only playing it shows
  that (the duration and seeking look fine). Narrative: `docs/marketing-site.md`.
- **Feed that encoder I420 in BT.709 limited range (`toI420`), never the canvas.** From a canvas it
  encodes FULL range and says nothing in the stream, so players stretch it and every light grey in
  the app (borders, chips, the tab track) clips to white. Keep the `colr` box `mp4-mux.mjs` writes
  in step with whatever `toI420` produces.
- **Every video format needs a MIME type in `staticwebapp.config.json`.** Azure SWA serves an
  unknown extension as `application/octet-stream`, the site sends `nosniff`, and Safari (MP4 only)
  then shows just the poster. The local preview types it right, so only `check-marketing.sh`
  check 11 and the deployed-site run of `landing.spec.ts` catch it (2026-10-28, `.mp4`).

## The hero device covers the dad's face, placed in the PHOTO's coordinates

`index.html`'s hero is a stock photo with the real app over the dad's face, at every width: an iPad
in the desktop layout, an iPhone at 1000px and below (one `<picture>`, one frame). The photo is
`.hero__stage` (its own 3:2 shape) inside `.hero__clip`, which cuts it to a circle (2026-12-24); the
device sits in `.hero__stage--over`, an unclipped twin with identical geometry, so it is placed in
the photo's percentages yet is a layer ON the photo (on phones it hangs below the circle's bottom
edge; the order there is headline and lead, photo, then the buttons under its overhang). **Never move the photo to `background-size: cover` /
`object-fit: cover`, or the device out of the twin stage**: the crop and the device then follow
different boxes and his face shows beside it at some widths. Nate wants the device big: the iPad
runs from just past the boy's face to the photo's right edge. `landing.spec.ts` hit-tests his face (covered), the boy's face and the headline
(both clear) at 19 viewport sizes, and that no words run onto the circle; replacing `hero-row.jpg` means re-measuring both face boxes and
the device's `left`/`top` together. No entrance animation on the device: any frame where it is
elsewhere or transparent shows his face. Every phone on the page is the one `.device--iphone` frame
(the hero's iPad is that frame re-proportioned at 1001px and up): change its look there, never in a
second phone frame. The bezel is the site's CSS one, never Apple's: Apple's
bezel license covers the App Store listing only. Narrative: `docs/marketing-site.md`, "The photo hero".

## Device-framed screenshots must use the device's real aspect ratio, not a content-tight crop

`device-ipad.jpg` used to be cropped tight to its interactive content (no dead space below the
"Log set" button) — reasonable for a plain card, but the hero wraps it in `.device`'s CSS bezel,
where the crop's own aspect ratio *is* the device's apparent shape. A content-tight crop is
nowhere near a real iPad's (it was 1400×692, ~2.02:1; a real iPad landscape is ~1.3–1.4:1), so
the bezel read as a wide, flat panel rather than a tablet. The mask-fade this file's other
section describes was partly hiding this — fading the bottom out meant the wrong proportions
never resolved into a hard, legible edge.

**Fix: use the device's full screen at its real proportions**, not a tight content crop. The hero
pair are full-screen captures at a real iPad Air 11" landscape (1180 x 820) and 6.9" iPhone
(440 x 956) viewport, so the aspect ratio comes from the source rather than being reconstructed
after the fact. This only matters for the **device-framed** images (the hero pair, the household
clip and the routine and program phones, the last three sharing `.device--solo`): `.figure`-card screenshots (Log
screen, Trends) aren't device silhouettes, so they can crop to any shape without looking wrong.

## A card is a close-up: it never contains the app's chrome

**A `.figure` card must not show the app's logo, person pills or tabs.** Those are what say
"screen", so a card holding them reads as a phone that is missing its bezel, however clean its
crop (2026-10-28: the log and offline cards both did). Crop a card to one piece of the app, as the
Trends cards are, and the log card starts under `.app-chrome`. When the story needs the whole screen
(the offline banner sits at its very top), put it in a device frame instead. The rule of thumb:
a device where the pitch is "on your phone", a card where it is "look at this feature".

## Shadow depth: `--contact-shadow`, not a new box-shadow value

The hero's device pair and every `.figure`/`.figure--quiet` card share one mechanism for "this
sits above the page" depth: the `--contact-shadow` token (defined in both the light `:root`
block and the dark `@media` override, like every other elevation token in this file) layered
alongside each element's own `--shadow-4`/`--shadow-3`. **Reuse it — a new one-off shadow value
here is the second way to do the same job.**

- `.hero__devices::after` layers it as a blurred radial-gradient ellipse positioned *behind* the
  device pair, because `.hero__devices` has no `overflow: hidden` to fight.
- `.figure`/`.figure--quiet` layer it as a second `box-shadow` value instead, because `.figure`
  needs `overflow: hidden` to clip screenshots to its rounded corners, and **a pseudo-element
  extending outside the box would be clipped by that same rule.** A box-shadow is not: an
  element's own shadow is decoration on its border-box, not content, so the element's own
  `overflow` never clips it. Reach for the box-shadow form wherever the card already clips its
  content; the pseudo-element form only where there's nothing to fight.
- **Dark mode needs its own token value, not the light one at higher opacity applied
  uniformly.** A dark contact shadow is close to invisible against `--color-bg` in dark mode —
  both are near-black — the same way `--shadow-4` alone read as no depth at all before this fix.
  `--contact-shadow` swaps to pure black at higher opacity in the dark override, mirroring
  `--shadow-4`'s own light→dark jump (0.2 → 0.7 opacity).

Found 2026-08-26: the hero's device pair used to fade out at the bottom via a CSS `mask-image`
rather than cast a shadow. That mask was quietly swallowing each device's own `box-shadow` too —
a mask clips everything painted for the element, shadow included — which is part of why the pair
read as dissolving into the page rather than resting on it.

## A class this stylesheet does not define fails SILENTLY, and nothing catches it

There is no build step, so an unknown class name is not an error anywhere — not at author time,
not in `check-marketing.sh`, not in the Playwright suite. The element simply renders unstyled,
which for a *background* band means it renders as the page, and for a `<details>` means it renders
as a raw browser disclosure triangle. Both shipped to production on `for-trainers.html`:

- **`.band-soft` (×2) does not exist; the real class is `.section--subtle`.** The page was authored
  with alternating tinted bands to separate its sections and rendered as one undifferentiated
  column, which is what made its otherwise ordinary section padding read as "a lot of whitespace".
  The reported symptom was spacing; the cause was a missing background.
- **`.faq` (×6) did not exist either.** Six `<details class="faq">` rendered as native disclosure
  triangles on a page whose every other element is designed. The site's real pattern is the open
  `.faq-grid` / `.faq__item` / `.faq__q` grid `index.html` uses — reuse it rather than styling
  `details` into a second FAQ mechanism.

**When adding markup here, check every class you write actually exists in `styles.css`.** The
whole-file audit is one pass over `class="..."` against `\.([a-zA-Z0-9_-]+)` in the stylesheet; a
JS hook class would be the only legitimate miss (there are none today). `e2e/marketing-tests` cannot catch this class
of bug — every assertion there is about text and links, and unstyled markup still contains both.

## The header is a width budget, and a button label must never wrap

`.site-header` is one flex row: brand lockup, then `.site-nav` (optional links, "Sign in", the CTA).
Flex items shrink below their content width by default, so when it overflowed nothing broke
visibly — the *labels* wrapped instead. "Sign in" (then "Log in") came apart after its first word, and the CTA's label broke
onto two lines **inside its own pill**, at every width up to 430px, on every page.

- **`.btn` and `.site-nav__link` carry `white-space: nowrap`.** That is what turns a silent squeeze
  into a width the layout has to actually budget for. Don't remove it to "fix" an overflow.
- **`landing.spec.ts`'s no-horizontal-scroll assertion cannot see this**, and neither can the
  trainer page's copy of it: wrapping is precisely *how* a browser avoids overflow. The guard is
  `for-trainers.spec.ts`'s "keeps the header on one row" test, which measures client rects per
  label at 320px — not element height, since `.btn`'s `min-height` is tall enough to hide a
  second line.

### ⚠️ Fitting the row and keeping the brand name are TWO requirements

The first fix here bought room the cheapest way available — `.brand__word { display: none }` below
460px — and that breakpoint covers **every iPhone in portrait** (375–440px). The word "Huddle"
silently disappeared from the header of all of them, on all three pages, and every existing
assertion still passed: "nothing wraps" is trivially true of a header you have emptied.

The row is fitted by shrinking each part instead (`≤460px`: mark 42px, brand gap `--space-2`,
wordmark 22px, header/nav gaps `--space-3`, `.btn--small` padding 14px), and the wordmark is
dropped **only below 360px**, which no current phone reports.

- **Measure with the webfont BLOCKED.** Barlow loads with `display=swap`, so the first paint is
  always the fallback stack, and it renders "Huddle" ~8px wider. Tuning against the loaded font
  alone left 360px at +6px of slack — inside that margin. Measured worst case now: 360px +18px,
  375px +33px, 390px +48px, 430px +85px, on `for-trainers.html` (the narrowest budget, since it
  carries the longest CTA).
- **Never satisfy a header-fit problem by removing brand or navigation.** `for-trainers.spec.ts`
  asserts the wordmark is displayed, non-zero-width and still reads "Huddle" at 375/390/393/414/430
  — real device widths — alongside the mark. Whichever requirement a change optimises for, the
  other test fails.
- 320px (the original SE) is the one documented exception: no arrangement fits, so the mark carries
  the brand alone there.

## A marketing CTA that names a plan needs the app to understand it

`index.html`'s "Go Plus" links to `/register?plan=plus`; `for-trainers.html`'s three CTAs link to
`/register?plan=pro`. **That parameter only does anything if it is a key in
`MARKETING_PLAN_INTENTS` in `frontend/src/routes/RegisterPage.jsx`.** An unrecognised value reads
as "no plan named", which is indistinguishable from an ordinary signup — nothing throws, nothing
404s, and the person lands on Log instead of the billing screen.

`for-trainers.html` shipped its `?plan=pro` CTAs while that map understood only `'plus'`, so every
trainer who clicked one was silently treated as having arrived with no intent. Note what did *not*
catch it: `for-trainers.spec.ts` asserted all three hrefs carried `plan=pro` the whole time, and
was correct — **it tested the producer, and nothing tested the consumer.** The journey is covered
end to end in `e2e/tests/billing-onboarding-order.spec.ts` now.
