# The marketing site (huddle.fitness / dev.huddle.fitness)

`marketing/` is a plain static landing page served from its own pair of Azure
Static Web Apps, separate from the app. This document covers why it is separate,
how it deploys, and the one-time Azure + DNS cutover.

## Why a separate Static Web App

Three reasons, in order of how much they mattered:

1. **SWA route rules have no host matcher.** One Static Web App cannot serve
   different content to `huddle.fitness` and `app.huddle.fitness`. Binding the
   apex to the existing app would have shown marketing to everyone hitting the
   bare app domain.
2. **Free tier caps at 2 custom domains, and both app SWAs were already at 2/2**
   (`*.starnerconsulting.co` plus `app*.huddle.fitness`). Nothing more could
   attach without unbinding something.
3. **A marketing page should not boot React.** The app's landing path costs a
   bundle download, a `config.json` fetch and an auth hydrate before first paint.
   A static file paints immediately and indexes properly.

Both marketing SWAs are Free tier, so this costs nothing.

## What was there before

The apex was **not** wired through Azure or either repo. `huddle.fitness` and
`www.huddle.fitness` were `A` records pointing at `162.255.119.24`, Namecheap's
URL-forwarding service, which answered `301 → https://app.huddle.fitness`.

Two things worth knowing about that arrangement:

- **`https://huddle.fitness` was broken.** Namecheap's forwarder answered on
  port 80 only; TLS connections timed out. Binding the apex to a SWA is what
  finally gives the apex a working certificate.
- **`dev.huddle.fitness` never existed.** There was no DNS record of any kind,
  so it was not redirecting anywhere — it simply failed to resolve.

## How it deploys

Same shape as the frontend: source builds, deploy repo deploys.

```
marketing/**  ──►  marketing-ci (scripts/check-marketing.sh)
                      │  uploads artifact "marketing-build"
                      ▼
              promote-to-lower  ──►  worktrac-deploy@lower : marketing-build/**
                                            │
                                            ▼  push triggers deploy-lower.yml
                              cp config/lower/marketing-robots.txt → robots.txt
                              tools/fill-site-origins.sh config/lower/site-origins.env
                              Azure/static-web-apps-deploy@v1  (marketing SWA lower)
                              tools/verify-site-origins.sh  (the live pages)
                                            │
                                            ▼  manual promotion to `production`
                              same steps against the production marketing SWA
```

There is **no build step**. The directory ships exactly as authored, which is
why `scripts/check-marketing.sh` exists — it is the only thing between a typo'd
asset path and a 404 in production. It runs in CI and is worth running by hand
before pushing.

### Each environment names only itself

Both environments get byte-identical files, and each deploy fills in its own
addresses. Wherever a page must name an absolute URL (canonical, `og:url`,
`og:image`, `twitter:image`, the JSON-LD, every app CTA, `sitemap.xml`) the
source says `__SITE_ORIGIN__` or `__APP_ORIGIN__`, and every indexable page's
robots meta says `__SITE_ROBOTS__`. The app's own `frontend/index.html` does the
same for its share tags.

| | lower | production |
|---|---|---|
| `SITE_ORIGIN` | `https://dev.huddle.fitness` | `https://huddle.fitness` |
| `APP_ORIGIN` | `https://app.dev.huddle.fitness` | `https://app.huddle.fitness` |
| `SITE_ROBOTS` | `noindex, nofollow` | `index, follow` |

The values live in `worktrac-deploy`'s `config/<env>/site-origins.env`, beside
the `frontend-env.json` that gives the app its API origin. **Both deploys run
the same step**: `tools/fill-site-origins.sh` on the files about to be uploaded,
then `tools/verify-site-origins.sh` on the live pages. That way lower tests the
exact step production will run. `promote-to-lower` copies both scripts from
`scripts/` into the deploy repo's `tools/` with every release, so the fill always
matches the placeholders it fills, and the lower→production promotion carries
them along.

**Why not `config.json`, the way the app gets its API origin:** link previews
(iMessage, Slack, Signal) and most crawlers read the raw HTML and never run a
script. Until 2026-10-29 the pages named production and `app-links.js` swapped
the CTAs on `dev.` hosts at runtime. A shared dev.huddle.fitness link then
unfurled with production's share image, a file that only lower had at the
time. Production answered with its 404 page, which is HTML with a 200 status,
so the preview showed no picture.

What stops it coming back:

- `check-marketing.sh` check 4 fails any page, the sitemap or `robots.txt` that
  hardcodes a `*huddle.fitness` origin.
- Check 14 runs the real fill on a copy, so an unknown or misspelt placeholder
  fails before merge.
- The fill itself refuses to finish if any `__NAME__` placeholder survives.
- `verify-site-origins.sh` fails the deploy if a live page names another
  environment, or if its share image doesn't come back as `image/*`.
- `e2e/marketing-tests/site-origins.spec.ts` asserts the same from the response
  body, locally and against a deployed site.

`robots.txt` is still swapped whole at deploy time
(`config/<env>/marketing-robots.txt`), so the lower site is disallowed even to a
crawler that ignores the meta tag. This is environment config, not a
connectivity branch, so it does not belong on the resilience register in
`.claude/rules/resilience.md`.

**The App Store app is the one build no deploy fills.** `npm run build:native`
packages `frontend/index.html` with its share-tag placeholders still in it.
That's harmless, because nothing reads Open Graph tags inside an installed app.

### No CORS change is needed

Every CTA is a plain link to the environment's own app (`APP_ORIGIN`). The one call the site makes
is `page-view.js`'s anonymous page count (since 2026-11-30): a `text/plain` `sendBeacon` to
`<api>/public/page-views`, which needs no CORS preflight and reads no response, and that path sits
outside `/api/**`, the only path CORS is registered for. So `CORS_ALLOWED_ORIGINS` still does not
need `huddle.fitness` added. The API host is derived from the page's own `__APP_ORIGIN__` (read off
the script tag's `data-app-origin`): `app.<domain>` becomes `api.<domain>`; anything else (a local
preview) posts to the app's own origin, whose dev server forwards `/public`. Every page carries the
tag; a new page needs it too (the 404 page names itself with `data-page`). Details:
`.claude/rules/admin-portal.md`.

If a form is ever added here (a waitlist, a newsletter), that stops being true and the origin has
to be added to both `backend-env.json` files in the deploy repo.

## One-time setup

### 1. Create the Static Web Apps

Azure Portal → Static Web Apps → Create, in `worktrac-rg`, region East US 2,
plan **Free**, deployment source **Other**:

- `worktrac-marketing-prod`
- `worktrac-marketing-lower`

Copy each deployment token into the deploy repo's secrets as
`SWA_DEPLOYMENT_TOKEN_MARKETING_PROD` / `SWA_DEPLOYMENT_TOKEN_MARKETING_LOWER`.
Note each `*.azurestaticapps.net` default hostname.

### 2. Bind the domains

| SWA | Domains | Free-tier slots |
|---|---|---|
| `worktrac-marketing-prod` | `huddle.fitness`, `www.huddle.fitness` | 2 / 2 |
| `worktrac-marketing-lower` | `dev.huddle.fitness` | 1 / 2 |

Apex domains on an external DNS provider validate by **TXT token first**; the
portal gives you the token when you add the domain. Subdomains validate by the
CNAME itself.

### 3. Namecheap → Advanced DNS for `huddle.fitness`

DNS is Namecheap BasicDNS (`dns1/dns2.registrar-servers.com`), not Azure DNS.

**Delete:**

- URL Redirect Record `@` → `https://app.huddle.fitness`
- URL Redirect Record `www` → `https://app.huddle.fitness`

**Add:**

| Host | Type | Value |
|---|---|---|
| `@` | TXT | *(validation token from the prod SWA's apex domain dialog)* |
| `@` | ALIAS | `<marketing-prod>.azurestaticapps.net` |
| `www` | CNAME | `<marketing-prod>.azurestaticapps.net` |
| `dev` | CNAME | `<marketing-lower>.azurestaticapps.net` |

Namecheap BasicDNS supports `ALIAS` at the apex. If it refuses, fall back to an
`A` record pointing at the SWA inbound IP shown in the portal.

**Leave untouched:** `app`, `app.dev`, the `asuid` TXT records, and every
ACS/SPF/DKIM record for `DoNotReply@huddle.fitness`.

**Order:** create the SWA, add the TXT, let Azure validate, *then* swap the
A/URL-forward records. Do `dev` first as a rehearsal — it has no existing record,
so there is nothing to break. Managed certificates take a few minutes after
validation.

`www` serves identical content to the apex, which is why the page carries
`<link rel="canonical" href="__SITE_ORIGIN__/">`, filled at deploy as
`https://huddle.fitness/` in production.

### 4. Deploy-repo jobs

Add to `deploy-lower.yml` (and the mirror in `deploy-prod.yml`, swapping
`lower` → `production` and the token name):

```yaml
  deploy-marketing-lower:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout deploy repo
        uses: actions/checkout@v7

      - name: Apply environment robots.txt
        run: cp config/lower/marketing-robots.txt marketing-build/robots.txt

      - name: Deploy marketing site to Azure Static Web Apps
        uses: Azure/static-web-apps-deploy@v1
        with:
          azure_static_web_apps_api_token: ${{ secrets.SWA_DEPLOYMENT_TOKEN_MARKETING_LOWER }}
          action: "upload"
          app_location: "marketing-build"
          skip_app_build: true
```

And the two robots files:

```
config/lower/marketing-robots.txt        →  User-agent: *
                                            Disallow: /

config/production/marketing-robots.txt   →  User-agent: *
                                            Allow: /

                                            Sitemap: https://huddle.fitness/sitemap.xml
```

## The product screenshots are real, and regenerating them is scripted

Every product image under `marketing/assets/shots/` (and the link preview, `assets/og-image-<yyyy-mm>.png`)
is a capture of the app actually running, no mockups. Since 2026-10-27 they all come from one
script and one household: the demo household (Alex, Sam and Jordan, written by
`e2e/tools/demo-household.mjs`). Since 2026-11-09 they are captured from the SCREENSHOT account,
which holds that household moved forward to end last week, not from the reviewer's, which App
Review signs in to and whose training ends on 2026-10-26 (`docs/app-store-submission.md`, "Two
accounts"). Refresh it before a re-take. That is the same household the App Store
screenshots show, so the site and the listing tell one story, and nobody's real family is on a
public page. The earlier set mixed a real family's names across screenshots, a deadlift chart that
dived halfway across, and a household video whose still frame caught the app mid-save; the
on-device captures, the old video and the `marketing-capture.mjs` / `marketing-shots.mjs` pipeline
that went with them are gone.

```bash
cd e2e
FRONTEND=https://app.huddle.fitness EMAIL=... PASSWORD=... ALLOW_WRITES=1   node tools/marketing-demo-shots.mjs ../marketing/assets
```

The login is the screenshot account's, `screenshot_demo.txt` beside the repo (never commit it).
What each scene does:

- **`workout`** logs a warm-up and two working squat sets for Alex, for the hero phone, the log card
  (tablet and phone width), and waits out part of the rest timer. It refuses to
  start if Alex already has a workout going, and deletes exactly its own sets and ends the workout
  after, as `app-store-shots.mjs` does. Before 2026-11-09 this wrote to the account App Review signs in
  to; pointed at the reviewer's login it still would, so never run it there while a submission is
  in review (`SCENES=trends,plates,og` writes nothing).
- **`ipad`** (2026-12-28) is the hero's tablet: a fourth person (Riley) is added, everyone has a workout
  going, and Alex has two warm-ups and two sets. It removes the sets, the workouts and Riley after.
- **`plates`** takes the plates card from the Barbell Deadlift's How-to. It writes nothing.
- **`family`** and **`program`** (2026-12-30) take the Family page's week and Alex's program. Local stack only,
  and not in the default scenes: the household needs `demo-household.mjs --family-weeks --program --write`
  first, with programs switched on for it (`/api/auth/test/early-access`). Run those AFTER every other scene
  and the clip, since the added workouts change everybody's counts in Trends. Both read only, so give them
  `NOW` and `TIMEZONE=America/New_York`. `NOW=2026-11-22T20:00:00Z` with `--as-of 2026-12-30` is a week whose
  dots add up to its number, with nobody's own workouts on one day looking like a day together. The program's:
  `NOW=2026-12-25T14:41:00Z` with `--as-of 2026-12-30`, the day after its last workout, or the tick is caught growing.
- **`phone`** retakes `device-iphone.jpg` alone, with the same care for Alex's workout. This picture is also
  the phone on the app's sign-in page, so this scene and `workout` save it to `frontend/src/assets/` as
  well, and `check-marketing.sh` check 17 fails when the two files differ. Commit both.
- **`trends`** captures the top card of Sam's Trends and of their Barbell Back Squat page, at phone width.
- **`muscles`** (2026-11-10) captures Sam's "Muscles worked" card for the homepage's "Muscles &
  how-to" block, at phone width, down to the fifth muscle. Bodies show only
  while the account's muscle highlighter is on; Sam's female figure is chosen in the capture
  browser (device-local, writes nothing).
- **`og`** builds the 1200 x 630 link preview, the homepage hero in miniature: the hero photo in its
  circle, and the hero phone capture in a drawn bezel over the dad's face.
  It writes nothing to the account: `EMAIL=x PASSWORD=x SCENES=og` re-renders it from the
  `device-iphone.jpg` already on disk. **A changed preview gets a new filename** (the script's
  `OG_IMAGE`, and every page's `og:image` / `twitter:image`): iMessage, Signal and the like cache
  the unfurl by image URL, and the site serves assets with a week's `max-age`.

**The clock.** The app's workout bar says when the workout started, and the page draws 9:41 on every
phone. Set `TIMEZONE` to a zone where it is about 9:35 AM as the script runs (for both the shots and
the clip), so the two agree: `TIMEZONE=Asia/Dubai` at 05:35 UTC, for example. `GMT-08:09` works too, so any
moment can be 9:41.

Trends' last bar is the week in progress, so on a Tuesday it is nearly empty. `NOW=2026-12-27T20:00:00Z` with
`SCENES=trends,muscles` starts the browser's clock on the Sunday that ends the household's last week.
Leave it out of every scene that logs a set: the set would be saved at that time.

**Phone-width captures.** Phones are where most visitors arrive from, and a 1000px-wide capture shrunk
into a phone's column left 5px text. So the Trends, muscles, plates and Family cards are
taken at 440px wide and shown at about that size everywhere. Only the log card still has two versions:
the wide one, and `app-log-phone.jpg` for screens 700px and narrower through
`<picture><source media="(max-width: 700px)">`. Each `<source>` declares its own `width`/`height`.

Then bump the `?v=<yyyymmdd>` cache version on every `/assets/shots/` and `/styles.css` URL, on every
page: `/assets/*` is served with a week's `max-age`, so a re-take under the same names otherwise
keeps showing returning visitors the old images for up to a week (`check-marketing.sh` check 15
requires the version to be there; bumping it is yours). And update each `<img>`'s (and `<source>`'s)
`width`/`height` in `index.html` to the new files.
`landing.spec.ts`'s "declared at its real shape" test fails on any image whose declared shape no
longer matches the file.

Things that cost a round trip when they were learned:

- **Sticky chrome paints over an element screenshot** of anything taller than the viewport, so a
  card that doesn't fit under it gets `sticky`/`fixed` demoted to `static`. **Only** that card:
  the demotion leaves a stale page-wide hairline in Chromium's mobile emulation, which drew over
  the top of the phone-width weekly chart (its "4" and its tallest bars) in every capture. A card
  that fits is centred under the chrome and shot as the screen shows it, without `fullPage`, which
  lays the page out again and moves the card out from under a clip measured on screen.
- **A crop must end in open page, never between two cards.** The log card's crop walked up from
  the "Log set" button to the nearest bordered element, but the button has a 1px border of its own,
  so it stopped there and the crop ended 5px under the card's edge: a card that looked cut off.
  Ending 24px under the card instead showed the top edge of the sets card 17px below it. It now
  runs to the bottom of the sets card, the last thing on the screen.
- **A card that shows the app's header reads as a phone missing its bezel.** The log card and an offline
  one since retired both held the logo, the person pills and the tabs, and looked like images left out of a
  device frame. The log card now starts just under `.app-chrome` and keeps 24px either side of the
  cards, so it reads as a close-up like the Trends cards; the offline screen, whose banner IS the top
  of the screen, moved into a phone frame instead (`.claude/rules/marketing.md`).
- **A frontend fix can be shot before it ships**: `FRONTEND_DIST=../frontend/dist` (after `npm run
  build` there) serves the app's files from that build at the production origin, with production's
  `config.json`, API and CORS. The offline shots were re-taken this way when the banner's "sync ."
  spacing was fixed (2026-10-28), so the site didn't wait a deploy to stop showing the bug.
- **A pointer left over a chart leaves its hover tooltip in the shot.** The card scenes park the
  mouse at (0, 0).
- **Every browser the script opens signs in, and sign-ins are capped at 20 per hour per email**
  (`login-per-email-per-hour`), refilling one every 3 minutes. A full run signs in 8 times (2 for
  trends, 4 for workout, and so on), so three runs in an hour, or a few runs plus probes, empty
  the bucket: the browser's sign-in then gets a 429 and the script dies on `waitForURL`. That
  bucket is the account's, from anywhere -- which is one reason the captures moved off the
  reviewer's account, where **App Review was locked out with you** until it refilled. Hit it on 2026-10-28 after a night of re-takes; space runs out and run only the scenes you need.
- **On the reviewer's account, another person may have a workout going** (a green dot on their
  pill) that the script did not start: App Review's. Leave it alone: the cleanup only ever
  touches the sets this run logged for Alex.
- **A local stack of the released commit works too** (`FRONTEND=http://localhost:3001 API=http://localhost:8081`,
  with a household from `demo-household.mjs --register --write`). It is the same app and household, so
  the 2.2 set was taken that way, 2026-12-23, with no writes to production.
- **The trainers page's phone** (`app-clients.jpg`, 2026-12-28) is a made-up Pro household on a local
  stack, never the demo account: register one, put it on Pro as `setBillingPlan` in
  `e2e/tests/support/auth.ts` does, then run `SCENES=clients ALLOW_WRITES=1` with its `EMAIL` and
  `PASSWORD`. The scene adds the clients itself.
- **Free shows 90 days**, so Trends' six-month consistency grid is mostly empty on the demo account.
  That is why the second Trends image is the weekly bars, not the grid.

### The widgets

The three Home Screen widgets (`widget-*.png`, light and dark) are not from the script, because a browser
can't draw them. They are the iPhone build's own widgets, drawn by iOS with its sample week (Alex), and
come from the `ios-simulator` artifact of `.github/workflows/mobile-ci.yml`. The files have transparent
corners and are 3x. Retake them when a widget's look changes. The page swaps
light and dark by the visitor's theme.

Never put them in Apple's device frame, and never commit one of those frames here.

### The Apple Watch

`watch-log.png`, `watch-people.png` and `watch-timed.png` are the Watch app's own screens with the demo household, the
same captures as the App Store's Watch pictures (416 x 496, from CI's Watch simulator: `scripts/watch-screens.sh`).
Retake them together. They sit in **a watch we drew**, `assets/watch.svg`, never Apple's product image, which is
for the App Store pictures only. `.watch__screen` repeats the drawing's glass as percentages, so change both.

The section claims only what the Watch app in the App Store does. Two limits to keep in the words: it needs an
iPhone, and the tap when rest is up needs Apple Health allowed.

### The household clip

"Everyone's in the huddle" plays nine seconds of the real app on a phone, in the hero's phone frame:
switch to Sam, "+" weight and "+" reps, Log set, the New PR! celebration, then her squat chart with
the set just logged as its new high. `e2e/tools/marketing-demo-clip.mjs` records and encodes it:

```bash
cd e2e
FRONTEND=https://app.huddle.fitness EMAIL=... PASSWORD=... ALLOW_WRITES=1   node tools/marketing-demo-clip.mjs <workDir> ../marketing/assets/shots
ENCODE_ONLY=1 node tools/marketing-demo-clip.mjs <workDir> ../marketing/assets/shots   # re-encode only
```

- **It logs one real set for Sam** and deletes exactly that set afterwards. It ends the workout only
  if it started one, because an open workout it found belongs to someone else (App Review uses
  this account). Not during a review.
- **A soft ring marks each tap**, like iOS's "Show touches". It is the only thing drawn over the
  app. It fades within about a third of a second, because "Nice" sits exactly where "Log set" was
  tapped, and a lingering ring read as a tap on Nice.
- **The status bar is painted into the video**, the whole 62pt of it (101 of 1564 pixels), so the app is recorded
  894 high, not 956. At 44 pixels the names sat under the Dynamic Island (2026-12-30).
- **Recorded from Chrome's screencast**, frame by frame with timestamps, not Playwright's
  `recordVideo` (a fixed 1 Mbit/s that blurs text).
- **On a machine without Edge**, `ENCODER=<path to Chrome>` encodes there instead (Chrome 159 on
  Linux, 2026-12-23: frames played back in Chrome and ffmpeg, BT.709 limited range as below).
- **Encoded in Microsoft Edge**, whose H.264 output (what Safari and every iPhone need) is the
  one verified by playing it back, so there is no video tool to install. Running a downloaded
  encoder binary is blocked in this environment anyway. MP4 comes from Edge's **WebCodecs**
  encoder, packed by `e2e/tools/mp4-mux.mjs`. **Not Edge's MediaRecorder**: its MP4 froze between
  keyframes in playback, so a 9-second clip showed its first frame for 5 seconds. WebM (VP9) does
  come from MediaRecorder, which is fine for that format.
- **The page lists MP4 first and WebM second**, and the browser picks by `type`. `lazy-video.js`
  wires up every `<source>`, so that choice works. Reduced-motion visitors get the poster (the
  celebration) and no video bytes.
- **The H.264 frames are converted to BT.709 limited range by the tool, not by the encoder.** Handed
  the canvas, Edge's encoder converts to *full* range (its `decoderConfig.colorSpace` says
  `fullRange: true`) and writes no colour description into the stream, so every player assumes
  limited range and stretches it: the light greys that draw the app's card borders, chips and tab
  track clip to white, darks crush to black and the orange oversaturates. It looked "washed out,
  fine detail gone" on the site (2026-10-28). Measured against the source frames, 30.7 dB before and
  43.7 dB after; the WebM, whose MediaRecorder tags its own stream, was 39.6 dB all along.
  `toI420` does the conversion and `mp4-mux.mjs` writes a matching `colr` box. To compare an encode
  with its source, decode its first frame in Edge: headless Edge never shows a seeked frame.
- **Check the encode by playing it, not by seeking.** Sample frames while it plays in Edge (which
  decodes H.264). The broken MediaRecorder MP4 reported the right duration and seeked without
  complaint.

### The device frames

The hero pair, and the phones further down, are **full screens at real device proportions**,
iPad Air 11" landscape (1180 x 820)
and a 6.9" iPhone (440 x 956), each captured at the scale that makes the file exactly the size the
markup declares, so nothing is resampled. The app's layout genuinely differs at those widths (the
log screen goes two-column on the tablet), and the CSS bezel takes its shape from the image, so a
crop of some other screen would show as the wrong device (`.claude/rules/marketing.md`).

The bezels themselves are **pure CSS**, with no chrome images to keep in sync. Every phone on the
page (the hero in the phone layout, the household clip, a routine, a program) is ONE frame,
`.device--iphone`: real iPhone proportions, a drawn Dynamic Island and status bar (9:41, signal,
Wi-Fi, battery; a browser capture starts below where they would be), a dark titanium edge, and the
tilt Nate picked in Rotato (x -15, y -20, z -4, 2026-11-25). The old section frame, with small
fixed corners and a thick border, read as an Android phone. The hero's iPad is the same frame
re-proportioned at 901px and up. The clip and
the others stand alone in their columns with `.device--solo`, which brings its own
perspective; the clip sits LEFT of its words, so `.device--turn-right` mirrors its turn, and it
paints its band into the video and takes `.device--clip` to drop the CSS one.

Since 2026-11-25 the hero's device sits on a photo (below).

## The photo hero and the stock photos

The homepage carries two licensed Adobe Stock photos (`marketing/assets/photos/`): the hero, and a
household photo leading into "Everyone's in the huddle". They are the one exception to "every image
comes from the demo household", and they are photos of people, not of the app: no app screen is ever
composited into them except the hero device, here and on the link preview, which is the real capture
in its own drawn bezel (not Apple's bezels: their license covers the App Store listing only).

**The Daylight look (2026-12-24).** The homepage matches the App Store pictures: a cream hero, the gym
seen through one big circle of the mark, and the mark's circles solid behind the hero, the section
phones and the closing band (`.orb`, colours in `--orb-*`). The hero used to be a full-bleed photo
under a dark scrim, and the closing band a third photo under another. The circle runs off the top,
right and bottom of the hero on purpose: Nate rejected the photo as an inset card on 2026-11-25 ("the
previous version was way better"), so it should read as a full photo with a curved edge.

**The hero device covers the dad's face, at every screen size.** That is the design: the boy is the
hero, and the app stands where the parent would. It cannot be done with `background-size: cover`
or `object-fit: cover`, because those crop the photo by the viewport's shape while the phone is
placed by the page's, so the two drift apart (the first mockup covered his face at 1440px only).
Instead `.hero__photo` is a size container and `.hero__stage` is the photo at its own 3:2 shape. The
circle (`--disc-*`), the plain circles and the device are all placed in fractions of that stage; the
device sits in an unclipped twin of it (`.hero__stage--over`), so the circle's edge never cuts it.
Desktop shows the iPad capture in a tablet frame with a three-line headline on the left. At 1000px
and below it becomes the iPhone capture in a phone frame (one `<picture>`, so only one is downloaded),
and the order is headline and lead, then the photo with the iPhone hanging below the circle, then
the buttons (Nate picked this on 2026-11-25 over photo-first, which left the headline at the bottom
of the first screen, and words-first). That breakpoint is 1000px and not the site's usual 900px
because between the two the words beside the circle wrapped tall enough to push the photo under them.

The device clipped inside the photo was tried and dropped on 2026-11-25 (read as pasted into the
scene, and too small). The hero's two ways in are Start free and the App Store; Plus is asked for on
its pricing card.

`landing.spec.ts` ("the hero device covers the dad's face") hit-tests his face (covered), the boy's
face and the headline (both clear) at 19 real viewport sizes, 320 x 568 to 3440 x 1440, and checks
that no line of the words runs onto the circle. If
`hero-row.jpg` is ever replaced, re-measure both face boxes there and the device's `left`/`top` in
`styles.css` together.

## The shop section (merch)

Added 2026-11-13. "Wear the huddle" (`#shop` on `index.html`), plus a Shop link in the header and
footer, sends people to the merch store: a Printful Quick Store at `https://huddle.printful.me`.
Printful prints, ships and takes payment, so the section is nothing but links out. It is not an
environment origin (`site-origins.md`), so the URL is written literally, like the App Store's.

- **The six tile photos are the store's own product images**, saved as 640px JPEGs in
  `marketing/assets/shop/`. They are NOT app screenshots, so the "one script, one household" rule
  for `assets/shots/` doesn't apply to them. The Front & Back Hoodie tile is a front-and-back
  composite made from the store's two flat mockups; the source composites for every hoodie colour
  are in `../logo/v3/logo/printful-ready/front-back-mockups/`.
- **No prices on the page.** The store is the one place a price lives, so nothing here can drift.
- **Each tile links to its product** (`/product/<slug>`). A product that is unpublished and
  republished in Printful gets a new store entry, and its slug may change, so check the tile links
  after any republish. `landing.spec.ts` asserts the shape of every link, not that the product
  still exists.
- **The tiles are white in both colour schemes** because the photos are shot on pure white.

## What search engines and AI assistants read

Added 2026-10-28, after an SEO review found three gaps:

- **Unknown URLs answered 200 with the homepage.** `staticwebapp.config.json`'s 404 override now
  rewrites to `404.html` and keeps the 404 status. Anything that relied on the old catch-all (an
  old app-path bookmark from the Namecheap-forwarding days, say) lands on a page that links home
  and to the app's sign-in, rather than silently on the homepage.
- **No structured data.** `index.html` carries one JSON-LD graph: the `Organization` (Starner
  Consulting Co., brand Huddle), the `WebSite`, the `SoftwareApplication` (platforms, App Store
  link, Free/Plus/Pro entry prices) and the homepage FAQ as a `FAQPage`. `for-trainers.html` has
  its own `FAQPage` pointing at the same app `@id`. Google stopped showing FAQ rich results for
  most sites in 2023; the markup is there because crawlers and AI assistants read it to work out
  what Huddle is, not for a search-result widget.
- **`pricing.html` had no `<h1>`.**

`e2e/marketing-tests/search.spec.ts` keeps the hand-written JSON-LD in step with the visible FAQ
and the pricing page. Sitemap submission is a one-time, by-hand step in Google Search Console and
Bing Webmaster Tools, against `https://huddle.fitness/sitemap.xml`.

## Checking it locally

```bash
bash scripts/check-marketing.sh          # static checks; also runs in CI

bash scripts/preview-marketing.sh        # a filled copy on :8099 (marketing/ holds placeholders)
cd e2e && npm ci && npm run test:marketing
node tools/marketing-contrast.mjs        # WCAG AA audit, light + dark
node tools/marketing-screens.mjs <dir>   # screenshots + overflow/console check
```

Both tools accept `MARKETING_URL` to point at a deployed environment instead.

The contrast audit is not decoration: the first run caught six real failures,
including `--color-faint` used as body text (the app's own stylesheet says in a
comment that it is not a text colour) and a white label on `--color-accent`,
which is 3.62:1 and passes AA Large only.

## Design source

`marketing/design/` holds the Claude Design canvas artboards. They are the
design, not the site — see the README there. When they and the shipped page
disagree, the shipped page wins.

## Email images (`assets/email/`)

Added 2026-11-19. Images for one-off emails Nate sends himself (the first was the November
friends-and-family "what's new" note, which asks for App Store ratings). No page on the site uses
them. They are here only because the marketing SWA is a public host that serves `/assets/*`.

- **Never rename or delete one after its email has gone out.** Emails already in inboxes load
  the image from this URL every time someone opens them, so a missing file shows as a broken image.
- **`/assets/*` is cached for a week**, so a changed image needs a new filename, not a
  `?v=` bump: an email that has already gone out can't be edited to pick up a new query string.
- They are cropped from real phone screenshots, not `tools/marketing-demo-shots.mjs` output, so the
  "one script, one household" rule for `assets/shots/` doesn't apply. They were cropped so that
  no family names appear.
- `appstore-listing-2.jpg` (2026-11-29) replaced `appstore-listing.jpg` in the email once the
  listing had its first ratings and new photo panels. The old file stays: test copies of the
  email already point at it.
