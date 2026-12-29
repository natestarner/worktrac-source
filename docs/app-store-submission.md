# App Store submission: listing, reviewer notes, privacy answers

Drafts for launch checklist phase 10 (store listing and compliance), iOS only. Everything here is
**a draft for Nate to edit**, written 2026-10-21 from the code and the marketing site. Anything
Apple decides (rules, field limits, categories) should be re-checked in App Store Connect at
submission time.

## Listing (checklist 10.3)

**This is the 2.3.0 listing.** Nate approved it on 2026-12-23, and it went to Apple with 2.3.0 on
2026-12-25 (00:12 UTC). It goes live by itself when Apple approves that version; until then the App Store
shows the older one ("Huddle: Family Workout Tracker" / "Celebrate your PRs together"). The matching
marketing site wording goes live the same day.

| Field | Draft | Limit |
|---|---|---|
| Name | Huddle: Workout Tracker | 23 / 30 |
| Subtitle | One screen, everyone's workout | 30 / 30 |
| Category | Health & Fitness (secondary: none) | |
| Keywords | `family,couples,partner,gym,home,lifting,strength,sets,reps,PR,1RM,offline,kids,coach,routine,barbell` | 100 / 100 |
| Promotional text | Prop up one iPad and trade places. Tap a name to log, or start a timed routine and let one clock run it for everyone. Free for the whole house, with no ads. | 156 / 170 |
| Support URL | https://huddle.fitness/support.html (public, so it works signed out; Stripe's support URL is the same page) | |
| Marketing URL | https://huddle.fitness | |
| Privacy Policy URL | https://huddle.fitness/privacy.html | |

Keywords deliberately repeat no word from the name or subtitle (Apple already indexes those) and
lean on what people search for that the name doesn't say.

**Why the message widened (2026-12-23).** The app fits more than families, so the listing
now speaks to anyone who lifts in the same room: couples, lifting partners, parents and teens.
"Family" stays in the keywords. Two limits on the wording: it must never look or sound like a social
app (avoid "train together", "share", "community"), and never claim to be the only app that switches
between people on one device, because others do. What we didn't find elsewhere is a timed routine that
runs for the whole group, and everyone included free.

**Name and subtitle changed with 1.1.0 (2026-11-10).** 1.0 shipped as "Huddle: Workout Tracker" /
"Gym log for the whole family". "Family" moved into the name because it is what sets Huddle apart,
which freed the subtitle for the marketing site's "celebrate your PRs together" line. The subtitle
now says "PRs", so `PR` in the keywords is a repeat that can be swapped for a new word. The name on
the home screen is still "Huddle" (set in the app, not the listing). The store URL's slug may change
with the name; Apple routes by the numeric id and redirects, so the existing links keep working.

### Description

> One screen, everyone's workout.
>
> Huddle is the workout log for people who lift in the same room: couples, lifting partners,
> parents and teens. Prop up an iPad or a phone where you can all see it. Tap a name, log the set,
> and trade places. Everyone keeps their own weights, history, records and rest timer.
>
> ONE CLOCK FOR EVERYONE
> Build a routine with a warm-up, rounds that repeat and a cool-down, then start it once for the
> whole group. One clock keeps time, each person sees their own weight and reps under their name,
> and everyone's sets land in their own history.
>
> LOG A SET IN TWO TAPS
> Weight and reps fill in from last time, so most sets are one tap and go. What you did last
> session is right there on the screen.
>
> SEE WHO'S READY
> A ring around a name means their rest timer is still running. When it fills, they're ready to
> go. No more asking whose turn it is.
>
> WORKS WITH NO SIGNAL
> Basement gym? Every set, edit and note saves on your device first and syncs when you're back
> online, without double-logging. Your history, records and routines stay readable the whole time.
>
> KNOW WHEN YOU BEAT YOUR BEST
> Huddle tracks your best estimated 1RM, your heaviest weight and your biggest single workout for
> every exercise, and celebrates each record as it happens.
>
> SEE YOUR PROGRESS
> Charts for every lift, a consistency calendar, and the muscles you've trained lately, for each
> person.
>
> BUILT FOR IPHONE AND IPAD
> A "rest's up" notification when your phone is locked, a screen that stays awake during a
> workout, and your data exported whenever you want it.
>
> FREE FOR EVERYONE IN THE HOUSE
> Everybody gets their own log and routines at no cost, with no ads. Free shows your last 90 days
> of history. Huddle Plus adds your lifetime history, all-time records, importing past workouts,
> personal logins for anyone who wants one, Trusted logins so another adult can log for everyone,
> and questions about your training answered by Claude, ChatGPT or Grok. You choose whose workouts
> it can see.
>
> SUBSCRIPTIONS
> Huddle Plus and Huddle Pro are auto-renewing subscriptions, charged to your Apple Account. They
> renew automatically unless you cancel at least 24 hours before the end of the period; manage or
> cancel them in your Apple Account settings.
>
> Terms of Use: https://huddle.fitness/terms.html
> Privacy Policy: https://huddle.fitness/privacy.html

### What's New (2.2.0, approved by Nate 2026-12-23, submitted that day)

> Share a routine with a link: anyone can open it, and people with Huddle can add their own copy.
> Routines have a new look, with a page for each one that shows its exercises, times and pictures.
> Everyone now has their own color, exercise pictures are bigger, and History has a key that
> explains your records.

It replaces 2.1.0 (live since 2026-12-19), whose notes already announced following a family routine
on your own phone. Don't mention Explore: it is hidden in production.

### What's New (the version with the About layer, 2026-11)

> Every exercise now shows the muscles it works, and many have a how-to video. Search the library
> by muscle, preview an exercise before adding it, and choose from 200+ exercises. Turn on the
> muscle highlighter in Settings to see the muscles your training has hit on Trends.

Before using this, confirm the description matches whatever the app actually offers at
submission: the "rest's up" notification, keep-awake and haptics are app-only features, and Plus
details must match `billing.md`.

## Notes for the reviewer (checklist 10.8)

Paste into App Store Connect → the version → App Review Information → Notes, with the demo login
(checklist 10.1) in the sign-in fields. This is the text submitted with 1.2.0 (2026-11-12),
with later additions. **The real field differs, so read it in App Store Connect before editing it**: the
2.3.0 notes open with how to try Siri, shorten the parts on sharing, notifications and Apple sign-in, and
are 3,958 of 4,000 characters.

> Huddle is a workout log for households: one account holds several people (for example a parent
> and their children), each with a separate log. Profiles for children are created and managed by
> the adult account holder; a child does not sign in unless the account holder enables a personal
> login (a Plus feature).
>
> Native functionality: offline logging (sets are stored on the device and sync later, try
> airplane mode), a local "rest's up" notification when a rest timer finishes while the phone is
> locked, keeping the screen awake during a workout, haptic feedback on personal records, and
> exporting data through the share sheet.
>
> Siri and Shortcuts (from the version after 2.2.0): with a routine saved, say "Hey Siri, start
> [routine name] in Huddle", or run Start Routine from the Shortcuts app. It opens Huddle and starts
> that routine. From 2.5, "open [routine name] in Huddle" does the same. Routine names stay on the device.
>
> Live Activity (from the version after 2.2.0): start a timed routine, or log a set so the rest timer
> starts, then lock the phone. The Lock Screen and Dynamic Island show the timer the person started. A
> tap opens Huddle. It has no buttons and sends nothing.
>
> Apple Health (same version, iOS 26 or later): the first timed routine explains, then shows the Health
> page for Workouts. If allowed, Huddle runs a workout session while the routine plays, so the Lock
> Screen moves on to each exercise. It reads no health data and discards that workout. If refused, the
> routine works the same.
>
> Saving to Apple Health (iPhone, off by default): account menu → App settings → Apple Health → turn on
> Save workouts. Finish a workout of a minute or more and it appears in the Health app under Workouts.
>
> Payments: on the United States storefront, Huddle Plus is purchased through a link to our web
> checkout (Stripe), opened in Safari, as permitted for US storefront apps under guideline 3.1.1(a).
> On any other storefront the app shows no prices, purchase buttons or links. The app is available
> in the United States only. The demo account is on the Free plan so the upgrade link is visible
> under the account menu → Plan & billing.
>
> Sign in with Apple and Google: offered on the Sign in and Sign up screens, with Sign in with Apple
> first and the same size as the other ways to sign in (guideline 4.8). An account created with
> Apple or Google needs no password, and Hide My Email addresses work. Account deletion is in the
> app: the account menu → Profile → "Delete account". For an account connected to Apple, the person
> confirms with Apple, and deleting revokes Huddle's Sign in with Apple token, so Huddle is removed
> from that Apple ID's "Sign in with Apple" list (guideline 5.1.1(v)).
>
> Demo account: the sign-in details are in the fields above. It uses a password; any Apple ID or
> Google account can be used to try Sign in with Apple or Google.

## The demo account and the screenshots (checklist 10.1, 10.2)

The reviewer's demo household is three made-up people (Alex, Sam, Jordan) with about 20 weeks of
training, on the Free plan. It was written into the production account on 2026-10-26 by
`e2e/tools/demo-household.mjs`, through the app's own API. Its training is modelled, not drawn:
each lift has an underlying strength that grows like a real person's, the reps logged are what that
strength allows at the weight on the bar, and the weight follows what a lifter does (add after a
clean session, repeat after a miss, drop back after a third stall). So the plateaus, the flu in late
August, the family vacation in July and the recoveries all come out of the model. The tool also
checks that every barbell lift's est.-1RM and top-weight charts finish at their best.

- **Never put a real account's login in the repo.** The tool reads it from `--creds <file>` or the
  environment, and both login files live in the folder above the repo.
- **A local copy** (`--register --write` against a local stack) is the same household, for trying
  screens before touching production.

### Two accounts: the reviewer's, and the screenshots'

The same household lives in two production accounts (2026-11-09), because the reviewer's ages:
its training ends on 2026-10-26, so every week after that adds an empty week to the right of every
chart.

| | Reviewer account (29) | Screenshot account (33) |
|---|---|---|
| Login | `reviewer_demo.txt` | `screenshot_demo.txt` |
| Who signs in | App Review, and nobody else | The screenshot tools |
| Data | Seeded once, 2026-10-26, never wiped | Wiped and re-seeded, ending last week |

**Refresh the screenshot account** (from the repo root, before any re-take; Monday is best, since
the household's last week then ends yesterday):

```bash
API=https://api.huddle.fitness node e2e/tools/demo-household.mjs --creds ../screenshot_demo.txt --replace --write
```

- **It is the same household, not a new one.** The model never reads the date: its random streams
  are drawn in a fixed order on the pinned calendar, and `--as-of` (default today) only moves the
  finished plan forward by WHOLE weeks as it is written, keeping each workout's New York wall-clock
  time across the clock change. Verified 2026-11-09 against the previous tool through a fake API:
  on the original calendar all 1,900 writes are byte-identical, and a shifted run differs only in
  its 1,884 timestamps. Don't "improve" the model to re-tune a refreshed account: every tuned
  property (charts ending at their bests, the plateaus, the notes) comes from replaying it exactly.
- **The wipe**: Sam and Jordan are removed. Alex is the primary person, who can't be removed, so his
  routines and every set are deleted. A workout with no sets shows nowhere (History, the hidden
  count and every stat skip it). On Free, History lists only 90 days, so the older workouts come from
  `screenshot_demo.state.json`, the record each run writes beside the login file. **Don't delete
  that file.** Without it, the wipe finds Alex's older workouts still counted as hidden and stops
  before writing anything. (Recovery: delete the account in the app, register it again with Alex
  as the first person, turn on the muscle highlighter, and run the refresh.)
- **Guards**: `--replace` is refused for the reviewer account anywhere, and on production for any
  account but 33. It also refuses while anyone in the household has a workout in progress.
- **After it**: the muscle highlighter (Settings → App settings) is an account setting, so a refresh
  keeps it. Favorites come back on their own, because logging a set stars the exercise.
- **Screenshots** come from `e2e/tools/app-store-shots.mjs`: the iPhone 6.9" (1320 × 2868) and iPad
  13" (2064 × 2752) sizes App Store Connect requires, light mode, captured from the running app. Two
  scenes have to log a set (mid-workout with the rest timer running, and the PR celebration); they
  run only with `ALLOW_WRITES=1`, so against production it captures read-only screens unless asked.
  They log three squat sets for Alex (the third a real est.-1RM record), then delete exactly those
  sets and end the workout, so the account returns to its seeded state. They refuse to start if
  Alex already has a workout going.
- **Framing:** History, PRs and Trends open on the Free plan's "See Plus" notice, so those scenes
  scroll until their content sits just under the sticky person/tab bar. Nothing is hidden or
  restyled. The app's logo header scrolls away with it; it is kept only where a screen is captured
  from the top. Don't splice it back in, because that would show a screen state that can't exist.
- **Captions** come from `e2e/tools/app-store-frames.mjs`. Each real capture, unaltered, sits under
  the brand lockup and a one-line headline on a cream ground, with the mark's circles faint behind
  it. Nate chose the `cream` theme on 2026-10-27 over `night` and `sunrise`, and asked for quieter
  background circles. The headlines reuse the marketing site's own claims. These captioned panels
  are what gets uploaded.
- **The Daylight set (2026-12-24) is what 2.3.0 uploads.** Nate approved it that day; it replaces the
  photo-led charcoal set below, with the same nine headlines in the same order. Light app screens in
  Apple's frames on the cream ground, the mark's circles solid behind them, and one piece of each real
  screen enlarged. Upload **`iphone-6.3`** and **`ipad-13`** from
  `../screenshots/app-store-2.3.0-2026-12-24/upload/` beside the repo.
  - **The iPad set is the fuller one** (Nate approved it later the same day): four people, Alex, Sam,
    Jordan and Riley, and more on each screen. Its originals are `ipad-13-fuller` in the project's files.
    Check that picture 2 in `ipad-13` shows Riley before uploading; if not, that folder still holds the
    first set. The homepage's iPad screen comes from the same captures.
  - **The row is one continuous picture, so upload in number order and never swap or drop one.** The
    gym photo runs from picture 1 into picture 2 (the dad's arm crosses the edge), and each circle
    carries on into its neighbour, allowing for the App Store's gap (drawn as 70px on the iPhone set,
    110px on the iPad's; both are estimates). Changing one picture's circles means redrawing the next.
  - **Words that changed from the charcoal set.** Picture 2's line is "Log for anyone, right from your
    phone." ("right from your iPad." on the iPad set); Nate turned down "Switch people without losing
    anyone's place." Picture 4 shows the real offline message ("2 changes waiting to sync") instead of
    History.
  - It was drawn outside this repo, because it needs a cut-out of the licensed photo as well as Apple's
    frames. The script that drew it is with the project's files, not here. The license rules under the
    photo-led set apply to it unchanged.
- **The photo-led set (2026-11-19, replaced 2026-12-24) had replaced those captioned panels for the iPhone.** It comes from
  `e2e/tools/app-store-photo-panels.mjs`: a licensed family photo opens the set, then the raw
  captures above inside Apple's own iPhone frame, on a warm charcoal ground. Nine panels since
  2.2 (Nate approved the order 2026-12-23): every set / log for anyone / family routine player /
  AI apps / PR celebration / progress chart / every best / no signal / muscles. Nate
  chose every element of it side by side; the tool's header records each choice so nobody
  "fixes" one back. Upload its **`iphone63-*`** (the required 6.3" slot) and **`ipad-*`** files.
  - **Three inputs live outside the repo, and must stay outside: it is public.** The photo is Adobe
    Stock #509656835, licensed (Standard) by Nate on 2026-11-19, at
    `../logo/v3/Huddle Stock.jpeg` beside the repo. Standard covers the App Store, Search Ads, the
    site and social posts; it does **not** cover merchandise for sale (that is Extended). The frames
    are Apple's "iPhone 18 Pro Max - Black - Portrait.png" (`Bezel-iPhone-18.dmg`) and
    "iPad Pro (M5) 13" - Space Black - Portrait.png" (`Bezel-iPad-Pro-(M5).dmg`), from
    developer.apple.com/design/resources, Product Bezels; open a `.dmg` with 7-Zip on Windows
    (it writes the iPad file's `"` as `_`). **They are kept at
    `../screenshots/apple-device-frames/` beside the repo: look there before downloading them again.** Each frame's screen opening is exactly its capture's
    size, so the captures drop in at 1:1.
  - **Apple's frames are for the App Store listing only.** Their license grants them "solely for
    creating mock-ups of user interfaces designed for use in software products that run only on"
    Apple's platforms, and Apple's page points to its marketing guidelines for using them in
    marketing. The iOS app's own App Store screenshots are squarely that; the **website and Google
    Play are not** (Huddle also runs on the web, and Android is planned), and the license forbids
    other artwork and website content. Don't reuse these panels there, and use them unmodified
    (the tool only adds a shadow).
  - Run it from `e2e/` against a `raw/` folder from `app-store-shots.mjs`:
    `HERO_PHOTO=<jpg> PHONE_BEZEL=<png> TABLET_BEZEL=<png> node tools/app-store-photo-panels.mjs <raw> <out>`.
  - The iPad has no progress-chart capture, so its two Trends captures swap jobs: the progress
    chart panel uses `ipad-08-muscles` (its lower half is the est.-1RM trend line) and the muscles
    panel uses `ipad-04-trends-overview` (Nate chose this on 2026-11-20 so the first shows a rising
    line).
  - The AI panel is opt-in at both steps: `AI_APPS=1` for the captures, `AI_PANEL=1` for the panels.
    The demo account needs Plus, with Claude, ChatGPT and Grok connected and reading Alex, Sam and
    Jordan, or the capture stops with an error. Its headline names the apps in plain text only and
    says "with Huddle Plus". Without `AI_PANEL=1` the set has eight panels.
  - Panel 2's lifted person switcher is a crop of each log capture at fixed coordinates. After any
    change to the app's header or person pills, re-check that it still frames the row.
  - **The order since 2026-12-23** (Nate approved it): one screen, trade places, one clock, no signal,
    PR celebration, progress chart, PRs, muscles, AI apps. AI goes last because it needs Plus. The log
    capture has Alex and Sam both mid-workout, so both names show a rest ring; the script logs those
    sets and removes them again.
- **Header** (version page → Header and Search Results → Header) comes from
  `e2e/tools/app-store-header.mjs`: 21:9, 3840 x 1646. The lockup and a short headline sit inside
  the art safe area from Apple's own template (1646 x 661, centred), and the tool refuses to render
  if they don't fit.
  - **Redone 2026-12-24 in the Daylight look**, to match the pictures: the cream ground, the mark's
    circles solid behind, and on the right the family of four (Adobe Stock #509656928, kept in
    `../logo/v3/stock images/` beside the repo, from the same shoot as the screenshot-1 photo) seen
    through one big circle. The real log screen stands in Apple's iPhone frame over its lower-left
    edge, with the person switcher enlarged. The headline is "One screen, everyone's workout" with
    "everyone's" in rust. It replaced the 2026-11-21 header (a rounded photo card, an angled phone and
    faint circles).
  - **Run:** `FAMILY_PHOTO=<jpg> PHONE_BEZEL=<png> node tools/app-store-header.mjs <raw> <out>`. Both
    inputs stay outside the repo (the photo is licensed; the frame is App Store only). The tool
    refuses a photo of any other size, since the circle's crop is measured for that frame. The final
    is `../screenshots/app-store-2.3.0-2026-12-24/upload/header-21x9.png`.
  - **The photo is contained in a shape, never faded into the ground.** Its dark gym ceiling can't
    blend into cream, so a fade always reads as a dark block. And **the phone never covers a face**.
  - **Rejected, so not to be proposed again:** photo-only full-bleed headers, a photo fading into
    charcoal, the father/son photo (it repeats screenshot 1 one scroll below), a couple instead of
    the family, terracotta grounds, and the photo inside the headline's letters. The tool's header
    comment lists the same.
  - **Search Results is left empty on purpose**: without that asset, the first three screenshots
    show in search, and those sell the app better than one banner. Every asset is RGB with no alpha
    channel, as Apple requires.
- **Store order is the file number.** Only the first two or three show in search results: one screen,
  trading places, then one clock for everyone.
- **`08-muscles`** (added 2026-11-09) is Sam's Trends "Muscles worked" card. It draws bodies only
  while the account's muscle highlighter is on (Settings → App settings; on for both demo accounts
  since 2026-11-09), and Sam's body choice is made by the script in its own browser, since that
  choice is device-local and never reaches the account.
- **Capture from the screenshot account, refreshed first** (see "Two accounts" above, once
  natestarner/worktrac-source#521 is in). The reviewer account's training ends on 2026-10-26, so a
  capture from it shows empty weeks at the right of every chart. The iPhone Trends shot starts at
  Consistency either way, so it never opens on the Volume card's month-on-month change.
- **Capture the finals in the morning.** The mid-workout scene shows the real start time ("Session in
  progress · started 6:12 AM" reads like a gym; "10:44 PM" does not).
- The window a Free account shows moves forward every day. By mid-November the July vacation and
  most of the flu dip have scrolled out of the reviewer's 90 days; re-seed if that matters.

## Privacy answers (checklist 10.5)

Must match `frontend/ios/App/App/PrivacyInfo.xcprivacy`. Cross-checked against the code on
2026-10-21. **Tracking: No** (no ads, no analytics SDK, no data shared with data brokers). Every
type below is **Linked to the user**, purpose **App Functionality** unless noted.

| App Store Connect category | Type | Where it comes from |
|---|---|---|
| Contact Info | Email Address | Sign-in, confirmation codes, invitations |
| Contact Info | Name | The names of the people in a household |
| Health & Fitness | Fitness | Workouts: exercises, sets, reps, weights, times. Purposes: App Functionality, **Analytics** from 2.6 (the admin portal's count of exercises people add themselves; Apple's word for "plan new features") |
| Health & Fitness | Health | Bodyweight check-ins |
| User Content | Other User Content | Workout and check-in notes |
| User Content | Customer Support | Contact Us messages |
| Identifiers | User ID | Account and login ids, including the Apple or Google account id a person signs in with (Sign in with Apple / Google) |
| Identifiers | Device ID | The random per-install id sent with each request to match a bug report to the logs (not an advertising id) |
| Purchases | Purchase History | Plan and billing events. Purposes: App Functionality, **Analytics** (the upgrade funnel in `billing.md`) |
| Diagnostics | Crash Data | The last client error, only when attached to a Contact Us message |
| Diagnostics | Other Diagnostic Data | App build and boot-failure record, attached the same way |

Not collected by the app: payment card details (entered on Stripe's page in Safari), location,
contacts, photos, browsing history. The server logs IP addresses for rate limiting and security;
Apple's form has no IP category, and that use is not tracking.

## Age rating (checklist 10.4)

Expect 4+: no violence, mature content, gambling, web browsing or unrestricted user-generated
content shared between strangers (notes and names are visible only inside one household). Do **not**
choose the Kids category. Re-check any US state age-assurance requirements at submission time.

## Ratings

The app asks for a rating with Apple's own sheet (no "Enjoying Huddle?" screen first, which would
be review gating under guideline 5.6.1) after the 3rd finished workout, then every 5th, at least 30
days apart, and offers "Rate Huddle" in the account menu. That menu item needs `NATIVE_APP_STORE_URL`
set on the backend (the same listing URL the update banner uses); without it the item is hidden.
Details: `docs/architecture/native-apps.md`, "Asking for a rating".

## Also due at launch, outside the app

- **The marketing site announces the app** (checklist 11.7). Apple's own "Download on the App
  Store" badge, unaltered, sits in the homepage hero and in the closing band of the homepage and
  `pricing.html`. Every page carries Safari's Smart App Banner (`apple-itunes-app`), and the two FAQ
  answers that used to say "No app store" now point at the listing. `check-marketing.sh` check 10
  fails unless every App Store link and banner names the same numeric app id (the Apple ID under App
  Store Connect → App Information).
- **Re-check the US link-out terms right before submitting.** Checked 2026-10-27: guideline 3.1.1(a)
  says entitlements "are not required for developers to include buttons, external links, or other
  calls to action in their United States storefront apps", and Apple currently charges no commission
  on those purchases. That second part is open: the Ninth Circuit (Dec 2025) let Apple charge a fee
  based on its costs and sent the amount back to the district court, where Apple has proposed 15%
  (5% for Small Business Program members, per press reports, Aug 2026). A fee would not change the
  app; it would change Plus's margin. Joining the free App Store Small Business Program before then
  is cheap insurance.
- **The Privacy Policy and Terms cover the app** (checklist 10.7). `marketing/privacy.html` and
  `marketing/terms.html` describe the iPhone and iPad app: what it reads on the device, Apple as
  distributor, and that buying in the US app is Stripe in Safari. Live on huddle.fitness since
  2026-10-27 (#448).
