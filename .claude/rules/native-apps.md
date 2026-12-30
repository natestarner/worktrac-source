---
paths:
  - "frontend/src/lib/native/**"
  - "frontend/ios/**"
  - "frontend/capacitor.config.json"
  - "frontend/vite.config.js"
  - "frontend/scripts/*native*"
  - "frontend/public/staticwebapp.config.json"
  - "frontend/public/.well-known/**"
---

# Native apps (Capacitor) invariants

The iOS app is the same React bundle (`npm run build:native`) wrapped by Capacitor. Each rule's full
story, the adapter table and tests are in `docs/architecture/native-apps-reference.md` (same headings):
**read that section before changing what a rule protects.** Builds, simulator flows and releases:
`native-ci.md`. Narrative: `docs/architecture/native-apps.md`.

## `@capacitor/*` is imported ONLY under `frontend/src/lib/native/`

- **Every adapter's web branch is exactly today's web behavior**, pinned by a test. Components never ask
  "am I native?" Only COPY about the platform itself may branch, with a comment and a test of both.
  Build-enforced (§5b).
- Import plugins lazily inside the native branch, never together with app code: their chunks are named
  `native-*.js` to stay out of the web precache.
- **⚠️ Never RETURN a plugin from an async function**: its Proxy answers `then` and the await hangs
  forever. Mock plugins as a Proxy.
- Never enable `CapacitorHttp`; never add `@capacitor/network`.
- `openExternal`'s `onClose` is the only sign someone came back from the sheet. Use `openInBrowser` for
  a page finished outside the app.
- **`lib/native/purchases.js` is the only store code** (`billing.md`).
- `sendPageView` sends nothing from the app: the App Store privacy label says so.
- `APP_BUILD` is at most **40 characters**, or Contact Us is refused.

## Prompts

- **Apple's web popup opens inside the tap**: no `await` before `AppleID.auth.signIn()`.
- **Rating requests use Apple's sheet only**, never a screen of ours first. `lib/reviewPrompt.js` owns
  when.
- Notification permission is asked at the first rest with no celebration showing, push permission when
  starting or joining a family routine, and for training days when their switch is turned on. None at launch. Each
  kind (`rest`, `step`, `program`) cancels only its own.

## Links into the app

A universal link needs all three, and each fails silently: the entitlement (`APP_LINK_DOMAIN`), the
association file, and `listenForAppLinks` → `AppLinkRouter`.

- **⚠️ The App Store app must not claim a page the version people have can't show.** A new
  path is Huddle Lower's only until the version with its page is live (`appLinks.test.js` pins both).
- Keep the association file as `.json` with the route rewrite, excluded from the page fallback, and
  `include-hidden-files: true` in `ci.yml`.
- **⚠️ `App.getLaunchUrl()` is the LAST link, not the launch URL**: read it once per process, and
  subscribe once (`[]` deps, `navigate` in a ref).
- Coming back from Stripe uses the URL scheme (`appReturnUrl`), which routes `checkout-complete` only. A
  new bundle id means changing `APP_SCHEMES`.
- The in-app sheet has its own storage: people are signed out inside it. `/billing-done` has no link back.

## Siri starts a routine

- **A Siri start never travels as a link** (`shortcuts.js`): any page can open a link into the app. Don't
  add a URL that starts a routine.
- Everything goes through `useRoutineStart` (`VoiceStarts.jsx`). The intent only says which routine: no
  API call, no token and no saving in Swift.
- Every sign-out path calls `clearVoiceRoutines`. `VoiceStarts` reads the routine list without observing
  it, so the web fetches nothing extra.
- iOS reads the phrase from the build's metadata, not from running code; `ios-simulator-app` fails a build
  without it.

## The Live Activity (Lock Screen, Dynamic Island, Watch)

- **Content comes from one place**, `liveActivityContent.js`, in the mini player's words. It holds times,
  never a ticking value: a card that differs is sent again.
- **iOS freezes the page while the phone is locked**, so every card must stay right by itself: set
  `staleAt`, and draw what is true then. The widget's only moving parts are iOS's timer text and bars.
- Swift decides nothing about a workout, and there are no buttons.
- **After a tap on the Watch the card is still the page's own** (`routineCards` → `WatchCard.swift`, which only sets
  times). A change to `routineContent` or to how `timedPlay.js` moves on needs `scripts/watch-sim.sh` green.
- `HuddleWidgets` is its own target and App ID (`<app>.widgets`). **Never pass
  `PRODUCT_BUNDLE_IDENTIFIER` to xcodebuild**: it reaches every target. Use `APP_BUNDLE_ID`.
- **The workout session is a bonus, never a dependency** (`workoutSession.js`, iOS 26+): leave a notification
  with words and a sound for every coming step. Never play a sound ourselves on a locked phone. Save and read nothing in Health.
- **Spoken words are files** (`SpokenSounds.swift`), made before the phone is locked: an alert's sound there, and played
  through `cues.js` on screen. Don't call `speak` on `AVSpeechSynthesizer`: it can ignore silent mode.
- Never add `workout-processing` (Apple refuses the upload) or `audio` (App Review 2.5.4) to `UIBackgroundModes`.
- The `certificates` lane touches only the chosen app.

## Home Screen widgets and Control Center buttons

- **A widget opens a page and never starts a routine**: it is a link (see Siri, above).
- **A Control Center button's intent belongs to the app AND `HuddleWidgets`** (`Shared/OpenHuddle.swift`), or the
  button does nothing. It opens a universal link, never the app's scheme.
- Tinted and clear Home Screens keep only transparency: no solid fill behind a drawing there.
- **"This week" is given dates, never "today" or "this week"**: days pass with Huddle closed, and `WeekRules.swift`
  decides what still holds. No weights on any widget, no names on the Lock Screen, never a zero.
- Every sign-out path calls `clearWidgets`. **The App Group is made by hand in Nate's Apple account**: until it is, no
  build can be signed.

## Saving workouts to Apple Health

- **Only `healthSaving.js` decides what is saved, from History**, never from an End tap or a live session, and only
  for the one person chosen on this iPhone. Off until turned on. Never offer it on an iPad.
- **Never twice.** The Watch wins: it reports each recording (`WatchRecording`), and the iPhone asks
  `WatchQueue.onWatch` first. Every save carries the workout's sync identifier, so a repeat replaces it.
- No workout back from `finishWorkout` means not saved, even without an error: leave it for the next try.
- Read nothing from Health. Send nothing about it to the server.

## The Apple Watch app

- **The Watch talks only to the iPhone**: no sign-in, token or request of its own.
- **Store, then answer.** `WatchLink` answers the Watch only once an item is on this iPhone's disk; the Watch
  keeps it until then. An item always says how things are (never "undo"), and the highest `rev` wins.
- **Every item names its sign-in** and is never saved to another. Every sign-out path calls `clearWatch`. The
  token is in the Keychain only.
- The page owns the queue (register: `resilience.md`). It may forget only the version it was shown.
- `workout-processing` belongs in the **Watch's** Info.plist only. Heart rate is shown, never stored or sent.
- The rules are Foundation only (`WatchWorkout`, `TimedRun`, `ExerciseSearch`, `WatchQueue`), tested by
  `scripts/test-watch-rules.sh` with no simulator. Keep SwiftUI and WatchConnectivity out of them.
- **Never make an `Int` from a time in milliseconds**: up to Series 8 it is 32 bits and crashes, and no
  simulator shows it (build 81 crashed at every launch). Times stay `Double`; the rules tests check.
- `TimedRun.swift` and `ExerciseSearch.swift` repeat `timedPlay.js` and `exerciseSearch.js`: change both, and the
  cases in `shared/`.
- **The Watch never moves on a timed routine that other people are in** (`follows`): it only shows it.
- **The same tap does the same on the Watch and the iPhone**, and the last tap wins, however late it is heard (`movedAt`).
  The page keeps the Watch's own last move as `routineMovedAt` too, or an older Watch tap delivered after a newer one
  moves both back. After an Undo on the Watch the iPhone's rest goes back to the set before, in the same routine, as
  the Watch's does (`WatchSync.jsx`, `restsFrom`).
- Everything stored on the Watch or in `WatchQueue` must still open after an update: a new field is optional, or the
  sets waiting in it are lost.
- **The plan that holds a new workout goes before the Watch is opened for it** (`WatchSync.jsx`, at once), and a
  Watch opened for one it doesn't have yet waits up to `WatchWorkout.openWait` instead of showing its list.
  It is opened once for a workout: not again at a routine's first set, and never for a routine started on the Watch.
- **Today's sets on the Watch are listed newest first, keeping their numbers** (`WatchWorkout.listed`), as on the
  iPhone. That is the exercise's own page. **The workout's list has every set of the workout under its exercise's
  name, oldest first** (`Row.done`, as the iPhone's list of today's): a step lists the sets its count is of, a set is
  never under another exercise's name, and what was done outside the routine's steps has lines of its own below
  them. Today's sets in the plan say their `step` for that. **A tap on a finished line that isn't the one they are
  on opens its sets (`Row.opensSets`, `SetsView`) and moves nothing**; the edit, pad and delete screens then work on
  that line's exercise (`Nav.line`, `WatchWorkout.step(in:)`), never on a second copy of those screens. **The Watch puts no exercise forward as "next"**, and the plan no longer says what followed one last time
  (Nate, 2026-12-30).
- **A finish on the Watch is ended by `WatchFinish.jsx`**, which first reads the card an End on the iPhone shows
  (`useWorkoutCard`) and opens the end sheet on "Workout done". Native keeps the finish until that End is queued.
  No words of its own, and no rule about how long ago it was (Nate, 2026-12-29).
- A plan's set may say `noWeight`, `noReps` and `took`: optional, beside the same numbers, so either side may be older.
- `HuddleWatchFace` is its own target and App ID (`<app>.watchkitapp.face`).

## WebView and layout

- `capacitorConfig.test.js` pins the settings: `allowsLinkPreview: false`, and only Apple and Google in
  `SocialLogin.providers`.
- **Keyboard `resize` stays `"native"`**, never `"none"`. `keepFocusedFieldVisible` decides when; the
  reveal is `lib/visibleViewport.js`'s.
- **The page starts under the status bar**: use `var(--safe-top)`, never `top: 0`, and
  `var(--viewport-min-height)`, never `100vh`.
- No service worker in the app build. `NATIVE_API_URL` has no default, on purpose.
- Never hold the splash until the page renders: it would hide a failed boot. Launch colors match
  `--color-bg`. Icons are opaque and come from `e2e/tools/app-icons.mjs`.

## The iOS project

- `frontend/ios/` is committed; its web copy is not. Run `build:native`, then `cap sync ios`. Commit
  `Package.swift` after a plugin change.
- **`PrivacyInfo.xcprivacy` must agree with App Store Connect's privacy answers.**
- A new Swift file needs four `project.pbxproj` entries by hand.
