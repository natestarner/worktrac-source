# Native apps (Capacitor) invariants: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `native-apps.md` and `native-ci.md`. Change a rule there
first, then record the story here.


The iOS app is the same React bundle, built with `npm run build:native` and wrapped by Capacitor.
Full narrative and the reasons behind each rule: `docs/architecture/native-apps.md`.

## `@capacitor/*` is imported ONLY under `frontend/src/lib/native/`

Everything else calls a function exported from `lib/native` whose **web branch is exactly the code
that ran before the app existed**. A component never asks "am I native?" and branches itself.
`scripts/check-resilience-invariants.sh` (§5b) fails the build on a static or dynamic import
anywhere else.

- **The one sanctioned exception is COPY that describes the platform itself.** `HelpTab`'s install
  section reads `isNativeApp()` because "add Huddle to your home screen" is false inside the app.
  Its web branch links to the App Store listing from `/me`'s `client.appStoreUrl`, which is data,
  not a platform check: unset, it offers Add to Home Screen alone.
  Words may branch; behaviour may not. Each such branch carries a comment and a test pinning both
  variants (`HelpTab.native.test.jsx`). If a branch would change what a control *does*, it belongs
  in `lib/native` instead.
- **Plugins are imported lazily, inside the native branch.** `@capacitor/core` is the only package
  a browser downloads, and on the web `isNativePlatform()` is a constant `false`.
- **A new device capability = a new function in `lib/native`, with a test that pins its web
  branch.** If the web branch is not provably today's behaviour, the change is not invisible on
  the web, and its PR must say so.
- **⚠️ Never RETURN a plugin from an async function (or resolve a promise with one).** A
  Capacitor plugin is a Proxy that answers every property with a method, `then` included, so the
  promise adopts it as a thenable, calls `Plugin.then(resolve, reject)`, and Capacitor's "no such
  native method" rejection never calls either: the await hangs forever, silently.
  `notifications.js`'s `plugin()` helper did exactly this, so the rest notification never asked
  iOS for permission on any build through 1.4.0 (2026-11-25). Destructure it from the awaited
  module where it is used, as every other adapter does, or return the module. Test mocks of a
  plugin should be a Proxy like `adapters.test.js`'s LocalNotifications, or they cannot see this.
- **Plugin chunks are not precached on the web.** `vite.config.js` names any lazy chunk made only of
  `@capacitor/*` (core excepted) and `@capgo/capacitor-*` plugins (plus the `tslib` helper they
  import) `native-*.js`, and the service worker's `globIgnores` skips them. `@capgo/capacitor-*`
  imports are confined to `lib/native/` by the same §5b guard as `@capacitor/*`.
  A new plugin import is covered automatically; don't import a plugin together with app code in
  one dynamic `import()`, or its chunk loses the prefix and lands in every web install's precache.

The adapters, each one a function whose web branch is the code it replaced:

| Adapter | Web branch (unchanged behaviour) | App branch | Callers |
|---|---|---|---|
| `saveFile(blob, name)` | `<a download>` + blob URL | Write to the cache directory, then the share sheet. A dismissed sheet is success, not an error | `api/export.js` |
| `externalLinkProps(url, { leaveApp })` / `openExternal(url, { onClose })` | `target="_blank"` anchor, no `onClick`; `onClose` never runs | In-app browser sheet (SFSafariViewController). `onClose` fires on the sheet's `browserFinished`, the **only** sign the person came back: the sheet never backgrounds the app, so `visibilitychange` and TanStack's refetch-on-focus never fire. `leaveApp` hands the URL to iOS instead (`openInBrowser`), for a destination that is another app | `LegalLinks.jsx`, `BillingTab`'s portal (`onClose` refreshes the plan), `UpdateAppBanner` (`leaveApp`: the App Store listing opens in the App Store, not as a web preview in the sheet) |
| `openInBrowser(url)` | new tab | Leaves for Safari (`@capacitor/app-launcher`). **For a page finished outside the app**: closing the in-app sheet never backgrounds the app, so a return that must be noticed (`useCheckoutResume`'s `visibilitychange`) needs Safari | `BillingTab`'s hosted checkout |
| `nativeHaptic(pattern)` | returns `false`, so `lib/haptics.js` takes its old routes | Apple's haptic engine; still behind the reduced-motion check | `lib/haptics.js` |
| `isInstalledApp()` | `display-mode: standalone` / `navigator.standalone` | always `true` | `PullToRefresh.jsx` (History's pull) |
| `keepScreenAwake()` / `allowScreenSleep()` | no-op | `@capacitor-community/keep-awake` while a workout is on screen; iOS releases it on background | `SessionBar.jsx` (its visibility effect) |
| `scheduleRestNotifications` / `ensureRestNotificationPermission` | no-op | Local notification at the moment each running rest timer fills, scheduled when the rest STARTS (iOS may freeze the page before it could be done at the lock) and dropped by iOS while Huddle is on screen; permission asked at the first rest that STARTS with no celebration on screen (never over the first set's "First <exercise>" card, nor when it is dismissed; TestFlight 1.4 build 34), never at launch | `hooks/useRestNotifications.js` (mounted in `AppShell`) |
| `listenForAppLinks(onPath)` | no-op (the browser already loaded the URL) | A universal link (or the checkout scheme link) that opened the app (`appUrlOpen`, or the launch URL, read once per launch) becomes an in-app path | `AppLinkRouter.jsx` (mounted in `App.jsx`, outside every route) |
| `appReturnUrl(hostname, search)` | the same on both: a pure function | `<bundle id>://checkout-complete…` for the app claiming that host, or `null` | `CheckoutCompletePage`'s "Return to the Huddle app" |
| `keepFocusedFieldVisible()` | no-op (Safari keeps the field in view itself) | Scrolls a focused field that is under the keyboard or the `SessionBar` to the centre (see "Keyboard" below) | `FocusedFieldKeeper.jsx` (mounted in `App.jsx`, outside every route) |
| `availableSignInProviders()` / `signInWithProvider(p)` / `renderGoogleButton(el, …)` / `googleUsesRenderedButton()` (`socialSignIn.js`) | Google Identity Services' own rendered button; Apple's JS in popup mode; both scripts lazy. Nothing offered without a `socialSignIn` block in config.json | `@capgo/capacitor-social-login`: Apple's and Google's native sheets (Google refuses web sign-in inside a WebView). `useProperTokenExchange` returns Apple's one-time code UNEXCHANGED, which the backend needs to revoke on account deletion | `SocialSignIn.jsx` (Login, Register), `ProviderButtons.jsx` (Profile's Sign in with, Set a password, Delete account), `HelpTab` (copy only) |
| `purchases.js`: `storeSource()`, `getProducts`, `purchase`, `restore`, `unfinishedTransactions`, `finish`, `manageSubscriptions`, `onTransaction`, `currentStoreSubscription` (the subscription this store account holds and the household token in it; no sign-in prompt) | `storeSource()` is null, so the channel is `embedded` and nothing here runs; each call answers safely anyway | `PurchasesPlugin.swift` (StoreKit 2). The signed JWS goes to the backend unopened; `finish` only after a 2xx | `BillingTab`, `lib/storeSync.js`, `hooks/useStoreTransactions`, `hooks/useStoreCatalog` |
| `requestAppReview()` | returns `false`, nothing shown | Apple's own rating sheet (`ios/App/App/AppReviewPlugin.swift`); iOS decides whether it appears | `lib/reviewPrompt.js`, from `EndWorkoutSheet`'s End tap |
| `sendPageView(page)` (`pageViews.js`) | `navigator.sendBeacon` of `{ source: 'APP', page }` to `/public/page-views` | **Sends nothing**: the App Store privacy label says the app collects no usage data. Sending from the app needs a new label answer and a `PrivacyInfo.xcprivacy` entry first (`admin-portal.md`) | `PageViewBeacon.jsx` (mounted in `App.jsx`) |
| `syncPushRegistration({ ask })` / `listenForPushTaps(onPath)` / `forgetPushRegistration()` (`push.js`) | no-op: the invitation to follow a family routine comes by email | `@capacitor/push-notifications`: registers only once iOS has said yes, and asks (`ask: true`) only when starting or joining a family routine, never at launch; the address goes to `PUT /api/push-devices`; a tap opens its `data.url` only if it is a follow page (`/app/follow/<group>?person=<id>`, the server's key alphabet, full string); sign-out forgets the address. Needs `aps-environment` (`$(APS_ENVIRONMENT)`: development for Debug, production for Release) and the two `AppDelegate` forwards | `hooks/usePushRegistration.js` (launch, sign-in, return to the app), `TimedPlayContext#start` and `FollowPage` (the ask), `AppLinkRouter` (taps), `AuthContext.logout` |
| `canSpeak()` / `speak(text)` / `stopSpeaking()` / `prepareSpeech(texts)` / `primeSpeech()` / `isSpeaking()` (`speech.js`) | the browser's `speechSynthesis`, only while on screen | `SpeechPlugin.swift` makes a sound file per phrase; the page plays it as it plays a beep, and the step alerts use it as their sound |
| `setVoiceRoutines(list)` / `clearVoiceRoutines()` / `listenForVoiceStarts(onStart)` / `voiceStartAppName()` / `showSiriSetup()` (`shortcuts.js`) | no-op; `voiceStartAppName()` is null, so the Siri tip never shows | `ShortcutsPlugin.swift` and the App Intent in `RoutineShortcuts.swift` (iOS 16+): Siri's list of routine names, and the start it asked for. See "Siri starts a routine" | `VoiceStarts.jsx` (mounted in `AppShell`), `SiriTip.jsx`, `AuthContext` (every sign-out) |
| `showLiveActivity(content, ahead)` / `endLiveActivity()` / `setLiveActivityCards(cards)` (`liveActivity.js`) | no-op | `LiveActivityPlugin.swift` (iOS 16.2+): the one Live Activity, drawn by the `HuddleWidgets` extension. See "The Live Activity" | `hooks/useLiveActivity.js` (mounted in `AppShell`) |
| `setWidgetWeeks(people)` / `clearWidgets()` (`widgets.js`) | no-op | `WidgetsPlugin.swift`: the file the "This week" widget reads. See "Home Screen widgets and Control Center buttons" | `components/widgets/WidgetSync.jsx` (mounted in `AppShell`); every sign-out path |
| `keepWorkoutSession(key, until)` / `askForWorkoutAccess()` / `endWorkoutSession()` (`workoutSession.js`) | no-op; the state is always `'off'`, so nothing asks | `WorkoutSessionPlugin.swift` (iOS 26+): the workout that keeps the app running on a locked phone. See "The Live Activity" | `LockedRoutine.jsx` (mounted in `AppShell`) |
| `appReviewUrl(storeUrl)` | `null` (so the web menu is unchanged) | The listing (`/me`'s `client.appStoreUrl`) with `?action=write-review`, or `null` while that is unset | `UserMenu`'s "Rate Huddle", opened with `openInBrowser` (the App Store app, not the sheet) |

**Web Apple's popup must open inside the tap** (`socialSignIn.js#webApple`): iPhone Safari blocks a
popup opened after any `await`, so Apple is armed when its button mounts (`prepareSignIn`) and the
click calls `AppleID.auth.signIn()` before awaiting anything. Don't put an await back in front of it
(`socialSignIn.appleTap.test.js`); desktop browsers forgive it, so only an iPhone shows the failure.

**Rating requests use Apple's sheet only, never a screen of ours first** (guideline 5.6.1; an
"Enjoying Huddle?" step that sends only the happy ones on is review gating). `lib/reviewPrompt.js`
owns WHEN: 1.5s after the End tap on the 3rd finished workout with a set in it, then every 5th
after the last ask, never within 30 days of it; counted per device in localStorage
(`huddle-review-prompt`). Apple reports nothing back, so "has rated" is unknowable; iOS's own
limit (three a year, normally none after a rating) covers it. The sheet never appears in TestFlight
and always appears in a Debug build, so the schedule is proven by `reviewPrompt.test.js`, not on a
device.

`APP_BUILD` (`lib/appBuild.js`) is `"<platform> <version> (<build>) <instant>"` in the app and the
bare instant on the web, clamped to **40 characters** because `ContactDiagnostics.appBuild` is
`@Size(max = 40)` and an over-long value would refuse the whole Contact Us message.
`NATIVE_APP_VERSION` / `NATIVE_BUILD_NUMBER` are baked in at `build:native` time, so the release
workflow must pass the same values to `xcodebuild`.

**Rest notifications only ever cancel their own** (`extra.kind === 'rest'`), so a later feature
that schedules notifications is never clobbered by a rest that ends. Keep-awake has
**no setting** yet (decided 2026-10-21): a workout on screen keeps it on, and that is the only case.
If anyone asks for a switch, it is a per-device App Settings toggle, not per person.

**Billing channels** (`lib/native/billingChannel.js`, read through `hooks/useBillingChannel`):
`'embedded'` on the web, `'store'` in an app with a store plugin (In-App Purchase), `'none'` in an
app without one. **`lib/native/purchases.js` is the only place the app talks to a store**, with the
same calls on every platform; iOS implements them in `ios/App/App/PurchasesPlugin.swift` (StoreKit
2, registered in `MainViewController.capacitorDidLoad`). Android adds its own plugin and one line in
`storeSource()`. `StorefrontPlugin.swift` is no longer read by billing. Full rules: `billing.md`,
"Billing channels in the client"; design: `docs/in-app-purchase-plan.md`.

- Never enable `CapacitorHttp` (it patches `fetch`, changing abort/timeout/CORS semantics on one
  platform only; `api/client.js` is the one HTTP path) and never add `@capacitor/network` (a second
  "am I online?" signal; `useOnlineStatus` is the one).

## Universal links: three halves, and each one fails silently

A link to `app.huddle.fitness` (an invitation, an email's "Open Huddle") opens the installed app
only when all three agree. A missing half produces no error anywhere: the link just opens Safari.

1. **The app claims the domain.** `ios/App/App/App.entitlements` asks for
   `applinks:$(APP_LINK_DOMAIN)`, a build setting (`app.huddle.fitness`; the Fastfile sets
   `app.dev.huddle.fitness` for Huddle Lower). Signing needs **Associated Domains** on both App IDs
   (checklist 1.7), or `match`'s profiles won't carry the entitlement and the release build fails.
2. **The site vouches for the app.** `frontend/public/.well-known/apple-app-site-association.json`
   names both app IDs (`R73HV8H48W.fitness.huddle.app` and `….lower`; `R73HV8H48W` is the Apple
   Team ID), because lower and production serve the SAME frontend build; each app's entitlement
   decides which domain it actually claims. Both claim `/join*`, `/r/*`, `/app/*` and
   `/checkout-complete*`. ⚠️ **The App Store app must not claim a page the version people have can't
   show**: an app without the page opens on its home screen and the link is lost. So a new path starts
   on Huddle Lower's list only, and joins the App Store app's once that version is live (one line, plus
   `appLinks.test.js`, which pins both). `/r/*` waited for 2.2.0, live 2026-12-24.
   `/p/*` (a program's link) is on Huddle Lower's list only until the first version with programs is live.
   - `staticwebapp.config.json` keeps `/.well-known/*` out of the single-page fallback; without that
     exclusion iOS receives `index.html` (`appLinks.test.js` pins it).
   - **The file is stored as `.json` and the extensionless URL Apple fetches is a route `rewrite`
     onto it.** Static Web Apps sets a static file's `Content-Type` from its extension and ignores
     a route's `Content-Type` header (lower served the extensionless file as
     `application/octet-stream` with the header rule in place). Don't rename it back.
   - `ci.yml` uploads the build with `include-hidden-files: true`: `upload-artifact` skips dot
     directories by default, which would drop the file on its way to the deploy repo.
3. **The app routes it.** `listenForAppLinks` → `AppLinkRouter` turns the URL into a path for the
   router. `/checkout-complete` becomes `/app/billing?checkout=<id>`, because that page's "go back to
   the app" is nonsense inside the app. Hosts other than the two web apps are ignored.
   - **⚠️ `App.getLaunchUrl()` is NOT the launch URL.** Capacitor returns
     `ApplicationDelegateProxy.lastURL`: the last link that opened the app, never cleared. So
     `listenForAppLinks` reads it **once per process** (`launchUrlRead`), and `AppLinkRouter`
     subscribes **once** (navigate through a ref, `[]` deps). Under `<BrowserRouter>` `navigate`
     changes identity on every pathname change. With `[navigate]` as the dependency, every tab tap
     re-subscribed and re-read the checkout link, so on 2026-10-24 the first TestFlight purchase
     left the person unable to leave the billing screen. `useCheckoutResume` has the same shape
     for the same reason. Pinned by `appLinks.test.js` and `AppLinkRouter.test.jsx`, both verified
     red against the old code.

**Universal links don't bring someone back from Stripe; the URL scheme does.** iOS opens a universal
link only when someone taps it on another site. Stripe's redirect after paying is not a tap, and a
tap on `/checkout-complete` is a same-site link, so both stay in Safari. The landing page's "Return
to the Huddle app" is `<bundle id>://checkout-complete?…` (`appReturnUrl`). `Info.plist` registers
`$(PRODUCT_BUNDLE_IDENTIFIER)` as the scheme, so Huddle and Huddle Lower never claim each other's
links. The scheme routes `checkout-complete` and nothing else, because any page or app can open a
custom scheme. Changing a bundle id means changing `APP_SCHEMES` in `appLinks.js` too.

Apple fetches the file through its own CDN, so a change can take a day to reach devices.

**Password AutoFill uses the same two files.** The entitlement also asks for
`webcredentials:$(APP_LINK_DOMAIN)` and the association file has a `webcredentials` section naming
both apps, so the login screen offers the password saved for the site. Same Associated Domains
capability, so no profile change. Without it nothing fails: the login screen just never suggests a
saved password. `appLinks.test.js` pins both halves. Developers report iOS's own "Save password?"
prompt still rarely appears inside a web view, so fill is the part this guarantees.

## Siri starts a routine

"Hey Siri, start Upper Push in Huddle" (phase 1 of the Siri hand-off, built 2026-12-23). "Open
Upper Push in Huddle" does the same (Nate, 2026-12-26). It always opens the app (Nate, Dec 19).

1. `VoiceStarts.jsx` hands iOS the routines of the person on screen (names, and Timed or Self-paced)
   whenever that list changes. Native keeps them in a file in Application Support, not UserDefaults, which
   would need a required-reason entry in `PrivacyInfo.xcprivacy`. Nothing is sent anywhere.
2. Siri, the Shortcuts app or Spotlight runs `StartRoutineIntent`, which opens the app and puts the routine's
   id in `RoutineStartInbox`.
3. The page TAKES it: when it starts listening, on the plugin's event, and on returning to the front. The
   event is only a nudge, so a cold start loses nothing and nothing is delivered twice. A request nobody took
   is dropped after two minutes, so one asked for while signed out can't fire later.
4. `VoiceStarts` finds the routine and calls `useRoutineStart`, the one start.

- **Why not a link.** The hand-off proposed `/app/routines?start=<id>`. `/app/*` is a universal link, so any
  website or message could have started a workout. Only the app's own intent can fill the inbox.
- **What differs from a tap, and why.** Siri can mishear, and nobody can undo by voice. The routine already
  under way is reopened where it was, never started over; a different one partway through asks first.
- **Who Siri knows.** Only the person on screen, and only if this login can start routines for them. Sign-out,
  an expired session and a household switch clear the list (`AuthContext`).
- **The list is read without observing the query** (`useHeldRoutines`). An observer in `AppShell` would refetch
  routines on every screen, on the web too; a disabled one is worse, because TanStack skips a query whose only
  observers are disabled when `refreshRoutineLists` refetches.
- **Names.** The phrase uses the display name, so Huddle Lower answers to "Huddle Lower".
- **iOS 15 has none of it.** `getInfo` answers without a name there, and the tip stays hidden.
- **The tip is ours, not Apple's `SiriTipView`**: a native view can't sit in the page or scroll with it.
- **Silent failure:** the phrase and intent reach iOS through `Metadata.appintents`, written by an Xcode build
  step. Without it everything compiles and Siri knows nothing, so `ios-simulator-app` checks the built app.
- **iOS asks once before the phrase works** ("Do you want to turn them on?"), quoting our phrase with one of the
  routines. The answer is a Siri switch per app, on Huddle's page in Apple's Shortcuts app (the info button),
  and it looks to be OFF until somebody taps Turn On: Nate found it off on 2.3.0 build 77 having never
  touched it (2026-12-24). Apple documents no default; developer reports match (forums 775638, 794162). With
  the switch off and Huddle closed, Siri says it "hasn't added support for that"; with Huddle open it asks.
  Tapping the shortcut in the Shortcuts app works either way, so that proves nothing about the voice.
- **The app can't read or flip that switch**, so the tip and Help say to have Huddle open the first time, and
  `showSiriSetup` opens a native sheet with Apple's `ShortcutsLink`, the only supported way to Huddle's page.
- **The way to the switch never goes away.** App settings, Siri (`SiriSection.jsx`) has the phrase and that
  button for good. The tip had the only "Not working?" outside Help and went for good after the first start by
  voice, so Nate looked for it and it wasn't there (2026-12-26); now only closing it puts it away.
- **Names are taught twice per launch.** Right after an install or update iOS is still indexing the app, and
  the first `updateAppShortcutParameters()` fails with nothing but a log line ("No app shortcuts provider
  mangled type name in bundle", seen on a simulator 2026-12-23). `ShortcutsPlugin` repeats it once, 10 seconds
  later or on leaving the app; without that the phrase would stay unknown until the next launch.

## The Live Activity

The workout's clock on the Lock Screen, in the Dynamic Island and in a paired Watch's Smart Stack (phase 2
of the Siri, Live Activity and Watch hand-off, 2026-12-23). The mock of every state is
https://claude.ai/artifact/QAi8fUfcfybgXfoWcCntgp. The routine card follows the mini player, the rest card
the workout bar.

1. `liveActivityContent.js` builds the card from the run or the rest timers. It is pure and tested.
2. `useLiveActivity` sends it whenever it differs, and takes the card down on sign-out.
3. `LiveActivityPlugin.swift` puts up, changes or ends the ONE card, in the order asked.
4. `HuddleWidgets/HuddleLiveActivity.swift` draws it.

- **One card, chosen as `SessionBar` chooses its bar**: a routine first, else whoever is resting. Changing the
  same card also matters because iOS lets an app START one only while it is on screen.
- **A locked phone.** iOS freezes the page, so nothing can change the card. It counts by itself, and iOS
  redraws it once, at `staleAt`. A Countdown then shows what is next and "Open Huddle to carry on"; a rest
  shows the time past its target. The 2-second grace keeps an awake phone from flashing that at each step.
- **The coming steps** (`routineCardsAhead`) go to the native side with every change. Its timer puts each on the
  card on time for as long as the process runs. Without a workout session iOS stops the process too. With one,
  on Nate's phone (2026-12-23, iOS 26+), native code ran every second of an 8.5-minute lock while the page stayed
  frozen. That is why the steps are handed over ahead instead of the page being kept alive.
- **A tap on the Watch while the page is frozen** (found on build 109, 2026-12-29: paused on the Watch, the locked
  iPhone's card went on through the steps, and after a Next or Skip there it was on the wrong one). Native code heard
  the tap but had only the page's list of coming steps, which the tap had made wrong. So the page also hands over its
  own card for every part of a routine the Watch can move (`routineCards`, sent when the routine or this phone's last
  tap changes), and `WatchLink.receive` gives each routine item to `LiveActivityCard.follow`. `WatchCard.swift` sets
  the tap's times on that part's card and walks on by the clock as `routineCardsAhead` does: arithmetic and a clock's
  text, no other words. It changes only the routine's own card, only while one is up and Huddle is not in front, never
  for a tap older than the page's own, and whatever the page sends when it runs replaces it. An item that ends the
  routine takes the card down. `scripts/watch-sim.sh` holds it to the page's card after the same tap; the card on glass
  has not been seen on a device as of this writing. Not done: the workout that keeps the card moving still ends when
  the page said it could, so after a long pause on the Watch the last steps can fall back to `after`.
- **The workout** (`LockedRoutine.jsx`, `WorkoutSessionPlugin.swift`). A plain strength `HKWorkoutSession`, discarded
  at the end: nothing read, nothing saved. The page says when it can end (`workoutUntil`) and a native timer ends
  it, because the page is frozen by then: 3 seconds after a routine that finishes by itself, or 10 minutes into a
  pause or a step that waits for a tap. The next step starts another.
- **Permission is asked once**, at the first routine that needs it: our one explanation, then Apple's page. Apple's
  guidelines (Privacy, "Pre-alert screens") allow only one button, which must lead to Apple's page, with no way to
  close and no hint about what to answer. The routine is paused while it's up, unless it is someone else's.
- **Without the workout** (refused, turned off later, iOS 25 or older, another app's workout, a failure) nothing
  else changes: the card counts the current step and the notifications come.
- **Another app's workout on the same phone: unknown.** Apple's docs say an Apple Watch runs one session at a time and
  a second one ends the first (`errorAnotherWorkoutSessionStarted`). They say nothing either way about an iPhone, so
  no text in the app claims it. To be safe, a workout lost partway is not started again for that routine, or two
  apps could keep taking it from each other.
- **The entitlement** needs the HealthKit capability on the App ID (the `certificates` lane adds it), and
  `workout-processing` must NOT be in `UIBackgroundModes`: it is watch-only and App Store Connect refuses the
  upload (90112). CI builds unsigned, so Health can only be tried on a phone.
- **One notification per step, never a pile.** The page leaves a notification for every coming step when it is
  hidden, whether or not a workout runs, so a step is announced even if iOS stops the app. Each has the `step.wav`
  sound. While the workout runs, the native side clears the step before as each arrives; opening Huddle clears the
  last.
- **A locked phone makes only the notification's own sound, and that is on purpose.** It follows silent mode and the
  person's settings by itself, with nothing for us to maintain. With an Apple Watch worn and unlocked, iOS sends the
  notification there and the iPhone stays silent (support.apple.com/108369): expected, not a bug. Tried and dropped
  (2026-12-24): the card's own alert, a notification with no words, and playing the beep ourselves. That last one
  needs the `audio` background mode, an App Review risk (2.5.4), and beeps on a phone set to silent, which no app can
  detect. Nate prefers no sound on a locked phone to that complexity.
- **Words instead of the beep** ("Voice cues"). A notification's sound can be any file under 30 seconds in the
  app's `Library/Sounds`, so `SpokenSounds.swift` writes each phrase there with `AVSpeechSynthesizer.write`, when the
  routine starts. Apple's engineers suggest exactly this (developer.apple.com/forums/thread/764335). It keeps the rule
  above: iOS plays it, it follows silent mode, and no background mode is needed. A phrase with no file yet beeps.
- **What one redraw can't do.** With several people resting and the phone locked, only the first to reach
  their target changes. A rest left alone stops counting at the 10-minute ceiling but stays up until Huddle
  runs again, because only running code can end a card and keep the Dynamic Island until then.
- **A card swiped away stays away** until the next routine or the next rest (`key`).
- **A launch that never speaks** (signed out, a page that failed) ends a leftover card after 30 seconds.
- **The next set** on the rest card is what the exercise screen's fields would log, told to `UIContext` by
  `ExerciseDetail` (`setRestNext`). Someone whose exercise isn't open has none.
- **A tap** is an ordinary link to `/app/play` or the person's last Log screen, through `AppLinkRouter`.
- **iOS 15 to 16.1** has none of it. The app's minimum stays 15; the extension's is 16.2.
- **Signing.** Two App IDs per app. The `certificates` lane registers the extension's if it is missing. It
  needs no capability; the app's needs HealthKit (above).

## Home Screen widgets and Control Center buttons

In the same extension as the Live Activity. Two only open the app (`OpenWidgets.swift`; Nate, 2026-12-26):

| | Home Screen (small) | Lock Screen (round) | Control Center (iOS 18+) |
|---|---|---|---|
| **Start a routine**: opens the routine list | yes | yes | yes |
| **Open Huddle**: opens the app where it was | no, the app icon does that | yes | yes |

- **Neither starts a routine.** The widget is a link to `/app/routines`, and a link must never start one ("Siri starts a
  routine"). A widget that starts one would need a button with `StartRoutineIntent`; it waits for programs.
- **They need nothing from the app**, so there is nothing to refresh.
- **The buttons' intents (`Shared/OpenHuddle.swift`) are in the app AND the extension.** iOS runs them in the app; with
  the extension alone the button shows and does nothing. `ios-simulator-app` fails a build without both.
- `OpenURLIntent` takes universal links only, never the app's own scheme, so the app's Info.plist carries
  `HuddleLinkDomain` too.
- **A control draws only a symbol**, so the four circles are one (`HuddleMark.symbolset`), set slightly apart: in one
  color they would run together.
- **Tinted and clear Home Screens** (iOS 18 and 26) keep only how see-through a thing is, so a solid tile hides the
  drawing on it. `StartRoutineCard` uses see-through fills there.

**This week** (`ThisWeekWidget.swift`, iOS 17 for picking the person; small, medium and the Lock Screen's wide one) shows
days trained, weeks in a row, and in the medium one PRs, sets and the last 12 weeks. A large one waits.

- **The page works out every number, the widget only dates them.** `WidgetSync.jsx` hands over each person's week from
  the History on the device (`utils/widgetWeek.js`: Trends' run and sets, History's record badges), and
  `Shared/WeekRules.swift` decides what of it is still true on the day it is drawn. Days pass with Huddle closed, so the
  file holds dates and never "this week". Another device's workout shows once Huddle is opened here.
- **Never a zero, and no scolding.** A rest week shows the last workout, a day off looks like a day to come, no PRs means
  no PR count, and a run that ended just isn't there.
- **Everyone this login logs for, up to six**, the login's own person first. All of them are sent at once, so nobody
  vanishes from their own widget while another's History loads. Signing out deletes the file.
- **No weights, and only counts on the Lock Screen.** A name is marked private, so iOS hides it on a locked phone.
- **⚠️ The App Group (`group.<app id>`)** is how the app and the widget share the file. Apple's API can't make one: in
  the developer account, register the group, give it to the app's and the widgets' App IDs (Huddle and Huddle Lower each
  have their own), then run the `certificates` lane for that app. **Until then no build can be signed.** Without a group
  the app works and the widget says to open Huddle.
- **No empty middle** (Nate, 2026-12-27). A widget's height differs by a fifth between iPhones, so `Room` grows the
  numbers, days and bars with it. Look at all three sizes in the pictures after a change.
- Its rules run with no phone: `scripts/test-widget-rules.sh`.

**Seeing them without a Mac:** `scripts/widget-pictures.sh`, run by `mobile-ci.yml` (`ios-simulator` artifact,
  `widgets/`). It draws the views, not iOS's recoloring or glass: those, and the taps, need a phone.

## Saving workouts to Apple Health

Finished workouts from the iPhone, no Watch needed (2026-12-25). App settings → Apple Health, off by default.

1. `healthSaving.js` keeps, per sign-in on this phone, whose workouts are saved, since when, and what was saved.
   `workoutsForHealth` picks from History the ones that ended since then, lasted a minute and aren't in Health yet.
2. `HealthSync.jsx` hands them over one at a time whenever History changes or Huddle comes back on screen.
3. `HealthSavePlugin.swift` checks with `WatchLink`, then writes the start, the end and "strength training".

- **Why from History and not the End tap.** A workout can end on another device, on the Watch, by itself after 8
  hours, or offline; its end can also move later (a review saved afterwards, an edit). History has all of that, so
  there is one path. The cost: one logged with no signal is saved once it has synced.
- **Why while Huddle is open.** A locked iPhone can't write to Health: since iOS 26.4 `finishWorkout` is reported to
  answer with neither a workout nor an error, and nothing is saved (developer.apple.com/forums/thread/825838). The
  same is reported for a few unlocked phones. So only a returned workout counts, and anything else is tried again:
  30 seconds later while Huddle is open, and each time it is opened.
- **Why a repeat is safe.** `HKMetadataKeySyncIdentifier` names the workout and the time of saving is its version;
  Health replaces the older one. An edited time reaches Health the same way.
- **The Watch wins.** Health merges nothing across apps, and an iPhone app's identifier doesn't cover the Watch's.
  So the Watch sends a `WatchRecording` when its Health workout starts and when it ends, with how it went. Overlapping
  a saved one, or one Health was unsure about: never saved here. Still open: wait, up to 12 hours, then leave it
  alone. Failed, too short, or never heard from (Health refused, no Watch): the iPhone saves it.
- **iPhone only.** An iPad doesn't hear from the Watch, so it would save a second copy that iCloud then brings to the
  phone.
- **One permission, two features.** The Lock Screen's workout (above) asks for the same thing, and iOS asks once.
  Whoever said no is sent to the Health app; whoever turns this on first never sees the Lock Screen explanation, so
  the settings page mentions it.
- **Not done:** deleting a workout in Huddle leaves it in Health; past workouts added by hand and imports aren't saved;
  no calories, because Huddle doesn't know them.
- **Not testable in CI:** builds there are unsigned, so Health only works on a phone. `test-watch-rules.sh` covers
  `onWatch`.

## The Apple Watch app

A routine (timed or not) or any exercise, each set, the rest, the finish; free for everyone. The design:
https://claude.ai/artifact/NA5kLpstfkT5YwWmQDNN2a.

**Three steps deep and no further** (`Nav`): start, the workout, the exercise, and Back always goes up one. What hangs
off the exercise is behind its name. The log screen was drawn again on 2026-12-26 after Nate found it crowded, so
before adding to it, know what was taken off: last time's numbers (the boxes start from them), heart rate (on the
workout's list), a rest screen of its own (rest is a ring and one line, and moves nothing), and Undo after ten
seconds (the set is under the exercise's name). Next says Skip until a set is logged.

**Any number** (Nate, 2026-12-26, who couldn't log 37 lb): the crown moves by the person's own step, and a tap on the
box already chosen opens a number pad (`PadView`, its rules in `WatchWorkout.Pad`). The first key replaces the number,
nothing typed keeps it, and Done only fills the box. The changed numbers and the chosen box live in `Nav`, because a
set's view goes while the wrist is down. Behind the exercise's name its sets come first, "Tap a set to change it".

1. `WatchSync.jsx` builds the plan (`utils/watchPlan.js`): every exercise with its other names, the people
   this login can log for, their routines, last time's sets and today's, and the lists the picker opens with. `WatchLink.swift` passes it on as the application context.
2. The Watch works from that plan alone and lays what was done on it over the top (`WatchWorkout.swift`), because
   the page that writes the plan is frozen while the phone is locked. The same set is recognised by its time.
   **History's sets carry no time and no id**, so `withSavedSets` takes both from the exercise screen's own
   `session-sets` query, and the Watch pairs one without a time by its numbers. Until 2026-12-26 neither happened:
   every set logged on the Watch was listed twice there once History had it (one row was saved), and the tests
   missed it because their History sets had times.
3. Each set, routine move and finish is a `WatchItem`. `sendMessage` wakes the iPhone app; when the phone can't be
   reached, `transferUserInfo` delivers it later.
4. `WatchLink` stores it, answers, then saves the set through `POST /api/people/{id}/live-sets`. With no signal it
   hands the request to a background `URLSession`. One request at a time, so sets land in order.
5. When the page runs it takes everything over (`lib/watchSets.js`).

- **Proven on Nate's phone and Series 8 (build 72, 2026-12-24)** with a one-button test: sets reached Huddle once each
  with the iPhone locked, with Huddle swiped away, in airplane mode, and after a night in another room.
- **Routine moves and Finish wait for the page.** Only sets are saved from Swift. The workout then ends with the time
  of the tap, unless they have logged a set since.
- **Rest's up.** The Watch taps the wrist itself while it runs a workout, and the page ALWAYS leaves its notification
  too, for a rest (as it starts) and for a timed routine's steps. iOS decides where that goes: the iPhone if it is unlocked, else a
  Watch that is worn and unlocked, else the iPhone (Apple, "Taking advantage of notification forwarding"). Never
  switch it off because the Watch has a workout: until 2026-12-26 it was, and since a workout started on the iPhone
  opens Huddle on the Watch, one lying on a table or a dead one left Nate with no alert at all.
  - Huddle Lower shows what became of the last rest alerts under App settings > About (`restAlertLog.js`).
  - With Huddle on screen on the Watch, `WatchDelegate` keeps every step and rest alert of a timed routine quiet for as
    long as the Watch has that person's routine (`plays`; Nate, 2026-12-29: "just hide notifications whenever the watch
    has a routine playing"). It taps for each change itself, also in one it only follows. The exception is a Watch that
    is asleep, with Health refused and the wrist down: it can't tap, so the alert shows. Any other rest's alert is quiet
    only within 3 seconds of the Watch's own tap. On the watch face both can come. Two are better than none.
  - iOS picks the device. With Huddle's notifications turned off in the iPhone's Watch app, the locked iPhone shows and
    sounds them instead (Nate, 2026-12-29); an app can't choose that itself.
  - A set, a pause, a skip or a finish on the Watch takes back what the frozen page left (`WatchLink.removeAlerts`).
- **The card on a locked iPhone is late, and only the alert is on time.** iOS redraws a stale card a minute or two after
  `staleAt` (developers' reports; Nate saw the same with "Ready"), and it runs no animations on an Always On screen, so
  the bar moves in jumps there. Apple has no way to change a card at a set time while the app is stopped.
- **Health** (`HealthWorkout.swift`): one workout per training session, saved from the Watch if it lasted a minute. It
  is what keeps the Watch app running with the wrist down. The iPhone's own session (`WorkoutSessionPlugin`), for
  timed routines, never saves one. What the iPhone saves later, and how it leaves out the Watch's: "Saving workouts to
  Apple Health" above.
- **Timed routines.** Phone and Watch hold the same state (when the segment on screen began), so either can carry on
  the other's run: the page's in the plan (`utils/watchTimed.js`), the Watch's as a `WatchRoutine`. `TimedRun.swift` is
  `timedPlay.js` again for one person; `shared/timed-player/cases.json` runs through both. While the Watch runs one,
  the phone sends no step alerts. Saving on the Watch uses the review's own keys (`review-<runKey>-<step>`), so saving
  on both makes one set. The Watch's list can jump to a step, which the page takes over like any other state.
- **The last tap in a timed routine wins** (`lastActionAt`), on either device: the page drops an older state from the
  Watch (`isOlder`), and the Watch keeps its own over a plan from before its tap and tells the iPhone again, once for
  each such plan. On a locked iPhone the page wakes for the Watch's tap with its own place far behind, so its tick
  must move on the run as it is when React applies it, never the one it last rendered: until 2026-12-29 it put the
  old place back, and Start on the Watch jumped back to the rest.
- **Locking the iPhone is an "interrupted" sound too**, like a phone call, and can reach the page before it is told it
  is hidden. `lib/cues.js` waits a second before it calls it a call. Until 2026-12-29 a lock sometimes paused the run.
- **With other people in it, the Watch only follows** (`follows`, Nate 2026-12-26): whoever moves a group on uses a
  phone, an iPad or a computer. The Watch counts by itself with the iPhone locked, and says what a step without a
  clock is waiting for. If the run is on someone else's device (`joined`), a pause or skip there reaches the Watch
  only once Huddle on this iPhone has heard of it. A family routine started on the Watch is for the wearer alone.
- **Correcting a set.** One logged on the Watch is the same item with a higher `rev`. The server answers a repeated key
  with the set as first saved, so `WatchQueue` compares what it answered (`told`) and sends a PATCH when they differ;
  the page queues an `EDIT_SET` behind the create for the same reason. One logged on the iPhone goes by its server id
  (`WatchEdit`), which the plan has only for exercises whose sets this page has read (`watchSets.js#withSetIds`):
  without one the set can be read but not changed. What was corrected on the Watch wins there until the iPhone's plan
  shows it (`replaced`, `edits`); after that the plan is believed, so a correction made there since shows on the Watch.
- **A set waiting to sync is marked**, wherever it was logged: still in the Watch's outbox, stored on the iPhone and
  not yet saved (`PhoneContext.unsaved`), or in the page's queue (`waiting` in the plan). `WatchLink` tells the Watch
  again when it saves one, or a set saved with the iPhone locked would keep its mark until Huddle is opened. The arrow
  alone says a set can be corrected. Until 2.5 the word "Saving" stood for "can't be corrected here", so in Offline
  mode the sets from the iPhone had it and the one from the Watch didn't (Nate, 2026-12-27). A correction made on the
  Watch loses its mark once the page has queued it.
- **Swapping an exercise** in a self-paced routine is the iPhone's own Swap (`routineSwaps`), whichever device made it: the
  step stays, sets already logged at it count, each set is saved under what was done, with the step's id. The Watch
  sends it as a routine move (`WatchRoutine.swaps`, swapping back included) and lays it over the plan (`Place.swaps`)
  until a plan from a page that takes swaps (`active.swaps`) arrives: that plan's steps have it, or one made on the
  iPhone since. The iPhone's open exercise goes along as with Next, except in the middle of a set, whose set then counts
  at the step and must not swap it back (`routineMovedFrom.exerciseId`). The Watch offers the routine's own exercise
  and its alternatives first (`others`, with their targets). Up to build 104 a swap stayed on the Watch, the count
  started again there, and its sets named no step (Nate, 2026-12-28).
- **The same tap does the same on both** (Nate, 2026-12-28: "we want to have the phone and watch behave identically").
  So a rest goes on after Next, another exercise or a swap, and only starting a routine clears it; until 2.5 the Watch
  ended it, and the wrist got no tap. A set taken back on the Watch takes its rest and the iPhone's alert along. A group
  routine is still only followed (above).
- **The last tap wins, not the last one heard.** A Watch out of reach delivers its moves late, so each says when it was
  (`WatchRoutine.movedAt`, `WatchSwap.at`, `TimedState.lastActionAt`), and the page leaves one older than its own
  (`routineMovedAt`). Sets and steps logged there count either way.
- **Targets in a self-paced routine** come as `sets` and `aims` (`watchPlan.js#aimsOf`), counted at the step, by the Log
  screen's rules (`WatchWorkout.draft`, `doneAt`). They show only as "Log set 2/3" and "1 of 3 sets".
- **A set deleted on the iPhone** goes from the Watch once a plan that had it no longer does for ten seconds
  (`goneAfter`): the page's own list loses a set for a moment while it syncs. Taking back a step's last set, on either
  side, un-does the step on both.
- **Whose wrist.** `wearer` is the person chosen in App settings > Apple Health. Somebody else's workout on the same
  iPhone then doesn't open the Watch or go into the wearer's Health; one logged for them on the Watch still taps for
  their rest, and is thrown away. With nobody chosen it isn't known, and every workout counts as the wearer's.
- **Health refused** is said once (`HealthOffView`): without a workout session, a tap can come late with the wrist down.
  Only after a definite no, looked at again for three seconds. A failed question or no answer yet says nothing and is
  asked again at the next set: in 2.4 it counted as a no, and Nate was told Health was off just after allowing it.
- **Screens are a `Page`, not a `List`**, whose gaps are too wide here, and a question is a screen (`AskView`), because
  the system's dialog hides the "no" behind an X. What loses something is never the bright button or a double tap.
  Last buttons keep `Fit.side` and `Fit.bottom` from the edge, clear of the ring.
- **Drawings** are the Watch app's own PNGs (`HuddleWatch/exercise-images`, a folder reference). watchOS can't open
  WebP, so the iPhone's files all showed the dumbbell, up to and including build 103. `scripts/watch-exercise-images.py` makes them,
  `watchDrawings.test.js` fails when one is missing or out of date, and mobile-ci when a simulated Watch can't
  open one. RepDB's credit is in Help.
- **Wrist down.** With a workout running watchOS redraws about once a second, so clocks keep counting; without one
  (Health refused), once a minute, so they say the time it ends (`seldom`).
- **Any exercise.** The search runs on the Watch (`ExerciseSearch.swift`, the page's rules, checked by
  `shared/exercise-search/cases.json`). Speaking is Apple's own text entry, which may need a connection, so the lists
  come first. With no routine, "next" is what they did after this exercise last time.
- **A workout nobody finishes** is dropped after three hours with nothing done (`forgottenAfter`), or it would hold the
  Health workout open for days.
- **The watch face shortcut** (`HuddleWatchFace`) only opens the app. Naming the next routine on it needs an App
  Group, which the App Store Connect key can't create.
- **Opening on the Watch**: `startWatchApp`, for a routine started on the iPhone, once Health is allowed. Its answer
  can hang when the Watch is off, so nothing waits for it.
- **An iPad has none of it**: a Watch pairs only with an iPhone.
- **Seeing it without a Mac:** `mobile-ci.yml` photographs the main screens on every run (`scripts/watch-screens.sh`). For
  every screen and size, pass `all`, about 35 minutes on `macos-26-intel`.

**32-bit Ints.** Series 4 to 8 run apps with a 32-bit `Int`; every simulator and newer Watch has 64. Build 81
(2026-12-24) used `Int(now)`, a time in milliseconds, as an item's `rev` when a workout started. It passed
every check and crashed on a Series 8, then again at every launch, because watchOS brings back the workout a
crash left running. The rules tests now look for any whole number over 32 bits in what is kept and sent. They
can't see the screens, so read any new `Int(…)` there with this in mind.

## A browser sheet's return trip is the app's job, not the web page's

The in-app sheet (`openExternal`) is a separate browser with **its own storage**: the person is
signed out of Huddle inside it, always. So anything a sheet-hosted page links back to on
`app.huddle.fitness` is a signed-out web app in the sheet. Stripe's Customer Portal is the case
that exists: the app asks `POST /portal-session?returnTo=app`, and the portal's "Return to Huddle"
lands on `/billing-done`, a public page that says to close the sheet (its top-left button: an X on
iOS 26, "Done" before). It has **no link back into the web app** -- that link would be the
signed-out copy -- and no "open the app" button, since the app is already behind the sheet. That
path is deliberately **not** in the association file, so iOS keeps it in the sheet. Coming back is
noticed by `openExternal`'s `onClose`, never by a page or a visibility event.

## WebView settings (`capacitor.config.json`)

- **`ios.allowsLinkPreview: false`.** WKWebView's default previews a link on long press, and the
  tab bar is links, so a long press on History previewed an internal `capacitor://localhost` page.
- **`plugins.SocialLogin.providers`: Apple and Google on; Facebook and Twitter off.**
  `@capgo/capacitor-social-login` bundles every provider's SDK unless told otherwise, so builds
  1.0-1.3 shipped Facebook's login SDK unused. Its `capacitor:sync:before` hook reads this block and
  comments the disabled SDKs out of its own `Package.swift` (a sync log should say so); a new
  provider needs `true` here before its SDK ships at all.
- Capacitor sets `scrollView.bounces = false` itself. Nothing here needs the bounce:
  `PullToRefresh` measures finger distance, not overscroll.
- `capacitorConfig.test.js` pins the values with their reasons.

## The app build has no service worker, and that is correct

`vite build --mode native` passes `disable: true` to VitePWA. WKWebView will not run a service
worker on `capacitor://`, and on Android one would serve the previous bundle after a store update.
The app does not need one: its files are on the device, so offline cold boot never depends on a
precache. `virtual:pwa-register` stays importable as a no-op, so `main.jsx` and the update banner
are the same code on both builds. **Updates reach the app only through the store** (see the
version-skew rules once they land).

## `config.json` is baked in, and `NATIVE_API_URL` has no default

`scripts/write-native-config.mjs` writes `dist/config.json` after the build. It refuses to run
without an `https://` `NATIVE_API_URL`, deliberately: a store binary pointed at the wrong backend
is not a redeploy away from fixed.

It also writes **`embedOrigin`**, the web host whose `/embed/youtube.html` the app frames for
how-to videos (`config.js#getEmbedOrigin`): a YouTube player framed from `capacitor://localhost`
refuses to play (error 153), so the app frames the web host's copy instead. It is
`NATIVE_EMBED_ORIGIN`, or the API host with `api.` swapped for `app.`, and the script refuses to
run when it can derive neither. The web build has no `embedOrigin`, so its path stays relative.

## Keyboard: `resize: "native"`, plus `keepFocusedFieldVisible`

**`"none"` is NOT "leave it to WKWebView".** `@capacitor/keyboard` removes WKWebView's own keyboard
observers on load (so its resize modes can work), and WebKit's "scroll the focused field into
view" goes with them. Under `"none"` nothing replaces it: the first TestFlight build (2026-10-24)
left the login form's fields under the keyboard with no way to see them. Don't go back to it.

- **`"native"` shrinks the WebView to end at the top of the keyboard.** A short screen re-centres
  in what is left (the login form). The cost: `vh`/`dvh` change while typing, and the fixed
  `SessionBar` rides on top of the keyboard instead of hiding behind it, as in most native apps.
- **`keepFocusedFieldVisible`** (`lib/native/keyboard.js`, mounted by `FocusedFieldKeeper` in
  `App.jsx`) covers longer pages: on `keyboardDidShow`, and on `focusin` (moving between fields
  with the keyboard up fires no keyboard event), a field that is off screen, under the sticky tab
  bar, or under the `SessionBar` (`--bottom-bar-height`) is scrolled to the centre. A field already
  in view never moves. It only decides WHEN: the reveal itself is `lib/visibleViewport.js`'s, shared
  with the web, which also handles a field inside a dialog (`frontend-core.md`, "The keyboard and
  scrolling").
- **Still to confirm on a device:** the Log screen's weight and reps fields with a workout running
  (the `SessionBar` case), and a long modal such as Contact Us.

## The app draws under the status bar; the page leaves room with `--safe-top`

Capacitor's WebView fills the whole screen, so the page starts **behind** the iOS clock, signal and
battery. Safari and the home-screen web app start it below the status bar, where
`env(safe-area-inset-top)` is 0, so none of this changes the web. The first TestFlight build drew
the Huddle header and the account menu under the clock (2026-10-24).

- `body` is padded by `--safe-top`, and `body::before` is an opaque strip of that height
  (`--z-status-bar`, above the chrome and below every scrim) so content scrolling up under the clock
  stays out of it.
- `.app-chrome` sticks at `top: var(--safe-top)`, and `--sticky-chrome-clearance` includes it.
- **Never write `100vh` for a screen-filling box; use `var(--viewport-min-height)`.** With the body
  padded, a bare `100vh` overflows by the status bar's height and the page scrolls on screens that
  should fit. **Never `top: 0` for new sticky or fixed chrome**; use `var(--safe-top)`.

## The iOS project is committed; its web copy is not

`frontend/ios/` is committed. `ios/App/App/public/` and the generated `capacitor.config.json`
inside it are gitignored and come from `npx cap sync ios`, so **every build runs
`build:native` then `cap sync ios` first**. After adding or removing a Capacitor plugin, run
`npx cap sync ios` and commit the regenerated `ios/App/CapApp-SPM/Package.swift`.

`PrivacyInfo.xcprivacy` is the app target's privacy manifest (Capacitor and each plugin ship their
own). **It must agree with App Store Connect's App Privacy answers** (`docs/app-store-submission.md`):
a new kind of data the app sends to the server means a new entry in both.
The Watch app has its own (`HuddleWatch/PrivacyInfo.xcprivacy`): Apple wants one in every bundle whose code calls a
required-reason API, and the Watch app uses `UserDefaults`.

`Info.plist` declares `ITSAppUsesNonExemptEncryption = false`: Huddle uses only HTTPS, which is
exempt, and declaring it skips App Store Connect's export-compliance question on every upload.

## Launch: one background colour from the launch screen to the first frame

The launch image (`Splash.imageset`), the WebView and its window are all the page's `--color-bg`
(`#faf9f7` light, `#171614` dark) via the `LaunchBackground` colour set and `MainViewController`
(Capacitor's bridge, subclassed only to paint those backgrounds; `SceneDelegate` instantiates it).
Capacitor's default is the system white/black, which flashes against both.

- **The splash is never held until the page renders.** `@capacitor/splash-screen` keeps its
  default auto-hide. Holding it for a `hide()` call from JS would mean a bundle that fails to boot
  sits behind the splash forever, hiding `boot-watchdog.js`'s fallback. Matching colours removes
  the flash without making the splash something boot has to dismiss.
- **The status bar needs no code.** The app follows the system appearance only (no in-app theme
  switch), and iOS already picks dark or light status-bar text for it. If an in-app theme override
  is ever added, it must drive `@capacitor/status-bar` from `lib/native`.
- **The icon PNGs must be opaque (RGB).** App Store Connect rejects an app icon with an alpha
  channel. `AppIcon.appiconset` holds the 1024px icon and its iOS 18 dark variant, which since
  2026-11-22 are the SAME image: the mark on the warm charcoal tile (Nate's choice, after a
  side-by-side in App Store search and on the product page). Both, and the web's home-screen PNGs,
  come from `e2e/tools/app-icons.mjs`, which renders the brand geometry and refuses an alpha
  channel. Never hand-draw them (`docs/brand/README.md`). A new icon reaches people only in the
  next store build.
- `MainViewController.swift` is registered in `project.pbxproj` by hand (no Xcode here). A new
  Swift file needs the same four entries (PBXBuildFile, PBXFileReference, the App group, Sources),
  and `mobile-ci` is what proves it compiles.

## `mobile-ci.yml`: does the app build and start?

There is no Mac here. The workflow builds unsigned for the simulator, boots the newest iPhone (the fresh
one Maestro uses, so it boots once) and
iPad, and uploads light/dark screenshots plus `*-console.log`. **The console comes from
`simctl launch --stdout/--stderr`, not `log show`** (never `--console-pty`, which took the app down
with it when backgrounded): Capacitor prints the WebView console to stdout, so the unified log never
contains it.

- **"It starts" is read off the screen, not the console.** A healthy boot logs nothing, so the
  console cannot tell a working app from a blank one. `scripts/ios-maestro.sh` runs
  `e2e/mobile/launch.yaml` with Maestro, which reads the WebView through iOS accessibility: a
  fresh install must draw the welcome, reach "Sign in" from it, and must not show `boot-watchdog.js`'s "Huddle couldn't load".
  Keep that flow account-free and secret-free; it runs on every push.
- **It gates TestFlight.** `mobile-release.yml` calls it (`workflow_call`) and its `ios` job
  `needs:` it, so a beta that can't start is never uploaded. On push it is still not a required
  check (macOS runners are slow and flakier); a red run there must not block an unrelated web fix.
- **Its concurrency group includes `github.workflow`**, which under `workflow_call` is the caller's
  name. Sharing push's group on `main` would let a newer pending push run cancel a release's gate.
- Maestro is installed from its GitHub release with a pinned SHA-256 (`MAESTRO_VERSION` /
  `MAESTRO_SHA256` in `.github/actions/ios-simulator-app`, which both mobile workflows build
  through); bump both together, never pipe the install script to bash.
- **Maestro runs on a FRESH simulator** (`simctl create`, same model and runtime as the newest
  iPhone), never the one the screenshot step just used. Re-booting that one is where Maestro's
  XCTest driver hung on its first app launch and the simulator's launch service died ("(ipc/mig)
  server died", Xcode 26.3 / iOS 26.2), failing good and broken builds alike before any step ran.
  `ios-maestro.sh` retries at once on "iOS driver not ready". In `mobile-ci.yml`'s launch gate a
  flow that ran and failed is never retried; `mobile-flows.yml` sets `RETRY_FAILED_FLOWS` (below). Its `--debug-output` (XCTest runner logs) is in the artifact.
- **Proven both ways before it gated anything:** a deliberately broken boot failed on `"Sign in" is
  visible`, and a good build passed in about a minute. A gate that can't fail guards nothing.
- **`launch.yaml` relaunches the app ONCE if the welcome hasn't appeared.** A fresh CI simulator
  has drawn a blank WebView (background colour, no watchdog fallback, so no JS ran) for over a
  minute while the same build booted fine in the screenshot step. A real boot failure fails the
  relaunch too, so it still gates; re-prove that with a broken-boot branch after changing the flow.

## Pasting an emailed code

The three places a code is typed (Confirm email, Reset password, Change your email) share `CodeInput`: six drawn
boxes under ONE real field, whose own text and caret are unseen (six fields would lose what follows). An ordinary
paste is the only way in besides typing and the phone's own suggestion.

- TestFlight 1.4 (2026-11-25): tapping the box brought up no Paste menu, and a pasted code arrived cut
  short. Two causes. The box had `maxLength={6}`, which a browser applies to a paste before the app sees it
  ("123 456" became "12345"). And the card was centered, so it jumped as the window shrank above the
  keyboard, and iOS drops its menu when the box moves under it.
- Both were fixed (`codeFromInput`; `.code-screen` holds the card at the top on a phone), but a "Paste code"
  link added for it stayed. It read the clipboard itself, so iOS asked permission every time. Nate
  called it clunky, and it went on 2026-12-26.
- Seen on the simulator that day, iOS 26.5: with the keyboard up, which is how these screens open and how
  they come back from Mail, one tap or a press anywhere in the box shows Paste. With the keyboard put away,
  the first press opens the keyboard and the second shows Paste.
- The flow that was meant to watch this never could: it tapped the LABEL, and Maestro's `setClipboard` left
  the phone's clipboard empty, so "no Paste menu on two taps" proved nothing for a month.
- Only a real phone can show iOS offering the code from Mail above the keyboard.
- Back for a night on 2026-12-30 (never released), in Safari on Nate's iPhone: sign-up's pill was held at the top of
  the visible part by a script, which also scrolled the page for the field that took focus. The box moved, so no
  Paste, and the pill jittered. Nothing on these pages may follow `visualViewport`; they are short enough not to need
  it (`YouPill.jsx`, `verification-code-paste.spec.ts`).

## `mobile-flows.yml`: the app, signed in, on the simulator

`e2e/mobile/flows/` drives the real app against lower through what only the app can break:

| Flow | What it pins |
|---|---|
| `01-sign-in-and-log-a-set` | Login fields and button stay above the keyboard; reps typed with the keypad up and "Log set" tapped straight away keeps the typed value |
| `02-background-and-relaunch` | Background → back, and killed → relaunched: still signed in, workout intact |
| `03-checkout-return-link` | The scheme link lands on Billing and a tab tap **leaves it** (#423, #438). `ios-maestro.sh` pre-approves the app's scheme for simulator-opened links (`com.apple.launchservices.schemeapproval`), so iOS's "Open in Huddle?" prompt never shows: on the runner lsd acted on "Open" 28-90s after the tap, and the link landed after the flow gave up (#434). That prompt is the simulator's; a real return gets Safari's |
| `04-in-app-browser-sheet` | Terms opens in the sheet; closing it returns to the same screen. If the sheet never draws its close control in a minute, the app is relaunched and Terms opened ONCE more: the runner's SafariViewService has hung on its cold start, leaving a blank sheet with nothing to tap (2026-10-31). A sheet that never opens fails both attempts |
| `05-export-share-sheet` | Export opens the share sheet (it covers the app); flicking it away is not an error |
| `06-history-pull-to-refresh` | History survives the pull (on only in installed apps, so no Playwright spec drives it) |
| `10-siri-starts-a-routine` | Apple's Shortcuts app offers "Upper Push" and running it starts that routine in Huddle, running and from a cold start. Speech itself is only checked on a phone |
| `08-paste-the-emailed-code` | Touch and hold the code box, tap iOS's own Paste, and the code is in it with the words around it gone; then the same with one tap after leaving the app and coming back. Goes through Forgot password (sign-up's lower fields sit under the keyboard, where Maestro's taps hit keys). The copied text is the flow's `# clipboard:` line, which `ios-maestro.sh` puts on the phone: Maestro's `setClipboard` only feeds its own `pasteText` |
| `09-search-focus-holds` | Tapping the Log search opens the search SCREEN with its field focused: typing goes straight in with no tap on the field (build 40's layer failed exactly there), results draw under the field, one swipe with the keyboard up moves them, then with the keyboard put away (`pressKey: Enter` = the Search key, which blurs the field; never `hideKeyboard`, whose gesture opened a result) "+ Add your own exercise" is scrolled to and TAPPED and its dialog must open (60s scroll: 9-12s per swipe on the runner), Cancel closes it. ⚠️ Maestro counts an element behind the keyboard as visible -- a bare `scrollUntilVisible` passed with the button still under it -- so a reach check must end in a tap. App evidence: `[search] screen open, field focused true`. History: `docs/architecture/exercise-search-history.md` |
| `07-rest-notification-permission` | The first rest that starts with no celebration asks iOS for permission (so the flow logs TWO sets: the first raises its "First …" card, which is never asked over): afterwards Settings > Apps > Huddle offers **Notifications** (iOS 27 has no top-level Notifications list; the row exists only once the app has asked -- the TestFlight symptom). The only flow launched with notifications **unset** (`NOTIFICATIONS: unset` into `subflows/sign-in.yaml`). Maestro accepts the system alert itself, so the alert is not the check |

- **Maestro GRANTS every permission at launch unless a flow says otherwise, and ACCEPTS a system
  permission alert by itself when one appears.** So no flow ever saw
  iOS ask about notifications, and the rest notification never asking at all (Huddle absent from
  Settings > Notifications on every build through 1.4.0) went unnoticed until a person tested it
  (2026-11-25). A flow about a permission ask must pass that permission as `unset`.
- **Every step of `lib/native/notifications.js` logs under `[rest-notifications]`**, including each
  failure (the catches used to be silent). Flow 07's app evidence reads those lines; on a phone,
  Safari's Web Inspector shows them.

- **Scope: critical path plus what differs from the web.** Everything else is the same React code
  the Playwright suite already covers; don't port specs here.
- **Each flow stands alone, three ways.** Its own household (`seed-household.mjs` seeds one per flow,
  `MAESTRO_EMAIL_<n>`, passed as `EMAIL` to `subflows/sign-in.yaml`); a fresh install
  (`launchApp: clearState`); and its own Maestro session with the app force-quit first
  (`ios-maestro.sh`). Sharing a household let one flow's session change another's screen, and sharing
  a session let a sheet one flow left up fail the next flow's launch ("App did not stop in time").
  Seeding through the API also means the welcome modal is never armed.
- **Four shards, and one retry that classifies.** The flows run one to three per runner, in parallel
  (`mobile-flows.yml`'s matrix; a check fails the job if a flow file isn't in exactly one shard). A
  flow that ran and failed gets ONE more attempt: **passed**, **flaky** (failed, then passed: a
  `::warning::`, not a red run) or **failed** (both). Each shard's step summary and `results.tsv` say
  which, with the flow's **app evidence**: the `# app-evidence:` lines in the flow, checked against
  the app's console (link received, browser asked for, file shared, result came back). Every failure
  from 2026-10-31 to 11-04 was the runner -- lower asleep, lsd's prompt, a hung SafariViewService, a
  sheet drawn differently -- and each was a red night with nothing to fix in Huddle. A flow flaky
  night after night is the thing to look at; read `results.tsv` across runs, not one night.
- **`apsd` is stopped in the test simulator.** iOS's push daemon retried its connection ~22 times a
  second for the whole run (~55% of the simulator's log lines) on a 3-core runner. Since phase 6 the
  app registers for push once permission is granted (and Maestro grants it at launch), so in these
  runs `[push] iOS refused to register` is expected and harmless: no flow tests push, and a failed
  registration only means invitations go by email. `apsd.log` says whether it stayed down.
- **The runner is out of memory, so everything around the simulator is trimmed.** A 3-core, 7 GB
  runner with the simulator up sat at ~7.0 GB used (2.3-2.9 GB compressed) and a load average of
  474-942 for a whole run (2026-11-04). So: host Spotlight indexing off and Xcode's build services
  killed after the build (`ios-simulator-app`), and the app launched once before flow 01 so the first,
  slowest WebView launch happens outside a flow (`app-warm-up.log`). `host-top.log` (CPU, every 30s)
  and `host-mem.log` (memory, every 2 min) show what the runner was doing; read them before blaming
  the app for anything slow.
- **Lower is kept warm while the flows run.** `ios-maestro.sh` waits for `LOWER_HEALTH_URL` to
  answer 200, then pings it every 60s until the last flow ends (`lower-keep-warm.log` in the
  artifact, with each ping's time). Seeding is lower's last request before flow 01, and the
  simulator boot plus Maestro's first driver start took 5-17 minutes: long enough for
  `min-replicas=0` to scale lower to zero, so flow 01's sign-in met the cold start and failed with
  "Couldn't reach Huddle" (2026-11-02, 11-03) while later flows signed in fine. A cold backend is
  covered by the Playwright suite and resilience.md, not here. Don't move the warm-up into a step
  before `Signed-in flows`: the gap is inside the script.
- **Not on push.** It needs `E2E_TEST_SUPPORT_KEY_LOWER`, kept in the `mobile-e2e` environment
  (any branch) apart from the signing secrets (main only). Dispatch it, or `mobile-release.yml`
  calls it, or the **nightly schedule** (07:00 UTC, from main) runs it.
- **Nightly skips itself only when nothing it tests moved** since the last GREEN scheduled run
  (its `changed` job compares `frontend/`, `e2e/mobile/` and its own workflow and action). A red
  night is never skipped past. It runs before worktrac-deploy's 09:00 lower e2e nightly so the two
  never load lower together. Reports only.
- **`changed` reads the Actions API, so it declares `actions: read`**, and a workflow that calls
  this one must grant that on the calling job (`mobile-release.yml`'s `flows` does). A called
  workflow can ask for no more than its caller's job allows, and fails to start otherwise.
- **The key exists twice and must match:** `worktrac-deploy`'s repo secret (what lower's backend is
  given at deploy) and this repo's `mobile-e2e` environment. To rotate, set both from one value
  (`KEY=$(openssl rand -hex 32)`, piped into `gh secret set` for each), then make sure a lower deploy
  **queued after** the change runs. A run queued before it carried the old key through every job:
  on 2026-10-25 its own e2e passed while the seed got 404 on the same revision, because a wrong key
  and a missing code answer identically.
- **Non-blocking for now:** the release runs it beside the upload, and nothing `needs:` it. Make the
  `ios` job need it once it has a track record.
- **What it cannot see** (the on-device checklist keeps these): universal links (the unsigned build
  has no Associated Domains), a real Stripe purchase, Password AutoFill, haptics, keep-awake, the
  real App Store storefront, and hard offline (the simulator shares the Mac's network).
- **Maestro matches the WHOLE accessibility label, as a regex.** iOS often reports a compound control
  as one label: the account menu is `"Alex, account menu"`, a History card is its name plus its set pills. Use
  `.*name.*` or the full label. Section labels use `(?i)` (`text-transform: uppercase`).
- **A field under the keyboard can't be tapped: Maestro taps its frame, which is a keyboard key.**
  Pick flows whose next field stays above the keyboard, or set values without it (the weight's
  `\+` in `log-a-set.yaml`). Typing a weight and then tapping Reps with the number pad up was
  unreliable on the runner for the same reason.
- **Two traps that cost a round each:** `LoginPage` has a visually hidden `<h1>Sign in</h1>` that iOS
  reports over the email field, so target the button `below: 'Forgot password\?'`; and on iOS
  Maestro's `hideKeyboard` presses the keyboard's Go key (submitting the login form) and cannot
  dismiss a numeric keypad at all. Don't use it here.
- **Each flow's app console is in the artifact as `console-<flow>.log`.** Capacitor prints its bridge
  log and the page's `console.*` to stdout, which Maestro's launch throws away, so Debug builds given
  the `huddleConsoleToFile` launch argument (`subflows/sign-in.yaml` passes it) write it to
  `Documents/console.log` and `ios-maestro.sh` copies it out (`AppDelegate.swift`). Release builds
  never do. **Read it before blaming the app**: for #434 it showed iOS never delivered the link.
  **Read its timestamps, not its order.** The file has no clock of its own, so a page that froze
  writes its lines late and they read as on time. On 2026-10-31 that made a page frozen on History
  look like "on `/app/billing` at +1s" (#434). The link and lifecycle lines carry the time, and
  the heartbeat after a link gives `late=` per beat. Check the simulator log too: a frozen page
  has no `WebContent` network or `didSameDocumentNavigation` lines in the window.
- **A system prompt survives the app being quit** and hides the screen from Maestro, so
  `subflows/sign-in.yaml` cancels a stray "Open in Huddle?" before signing in.
- **Known simulator stalls, not app bugs:** the share sheet and the Safari sheet can open and draw
  nothing for 30s+ on the runner; iOS's one-time keyboard tutorial is switched off in
  `ios-maestro.sh`; and the simulator reports the **US** storefront, so the app is on the
  `external` channel there and the `none` (fail-closed) case cannot be exercised.

## Releasing: `mobile-release.yml` + fastlane (first ran green 2026-10-24)

Manual dispatch only, from a protected GitHub Environment per target (`mobile-lower`,
`mobile-production`). Never trigger it on `push`/`pull_request`: the repo is public and those
secrets sign and upload as Huddle.

- **One project, two apps.** The bundle id and the home-screen name are build settings
  (`PRODUCT_BUNDLE_IDENTIFIER`, `APP_DISPLAY_NAME`), overridden per variant by the Fastfile; the
  committed project is the production app. Don't fork the Xcode project per environment.
- **Version and build number are set ONCE, in the workflow**, and reach both the JS bundle
  (`build:native` bakes them into `APP_BUILD` / `X-Huddle-Client`) and `xcodebuild`. The build
  number is `github.run_number` — monotonic, as both stores require. Never set either by hand in
  the project.
- **The Fastfile is plumbing.** What gets built is decided in the workflow and npm scripts, so
  another build service (Capawesome Cloud is the fallback; Appflow is end-of-life) can replace
  fastlane without moving any decision.
- **One Xcode major everywhere, chosen loudly.** Every macOS job (`mobile-ci`, `mobile-flows`,
  the release's `ios`) runs on the runner label for that major (`xcode-27`) and calls
  `scripts/select-xcode.sh 27.0`, which picks the newest non-beta install and **fails** if there is
  none or it lacks that major's iOS SDK. The old step fell back silently to the image default, so builds
  31 and earlier went up on the iOS 26.2 SDK, and Apple warned that from April 2027 uploads need
  the iOS 27 SDK or later (ITMS-90725). Each new Xcode major means bumping the label and the
  argument together, in all three places. The deployment target (iOS 15.0) is still inside
  Xcode 27's upload range (iOS 15–27).
  **Which Macs.** Xcode 27 runs only on Apple chips, so `xcode-27` is the one standard GitHub label that
  has it; the Intel Macs stop at 26. On 2026-12-23 and 24 GitHub was so short of them that jobs were
  dropped after 15 minutes ("cancelled", no steps), four approved production tries among them. The builds
  went back to Xcode 26 on Intel Macs from then until this move, so 2.3.0 (build 77) carries the iOS 26.5
  SDK, while 2.2.0 (build 62) carried 27.3. If the shortage returns before April 2027, reverting the commit
  that moved them here is a safe way out; after that Apple refuses such a build.
  **Which 27.** 27.0, though the Macs carry newer ones. Pictures from the iPhone Duo simulator on
  2026-12-25: built with 27.3, the login card ran under the clock and Wi-Fi symbol down the phone's right
  side; built with 27.0, iOS keeps the app to their left. Before moving to 27.1 or later, the pages must
  leave room for a one-sided `safe-area-inset-right`, and Apple then wants iPhone Duo screenshots too.
  If GitHub drops 27.0 from its Macs first, the build fails loudly here.
- **What the iOS 27 SDK changes for Huddle.** Almost everything on screen is the web page, which looks the
  same whichever SDK built the app. What does depend on it:
  - Scenes are required (`SceneDelegate.swift`) and so is a launch screen; Huddle has both.
  - **iPhone Duo** (the folding one): built with 26 the app sits in a small centered window; with 27.0 it
    stops at the status bar; with 27.1 or later it fills the screen, with the status bar down one side. So
    the left and right safe areas differ. `mobile-ci` takes a picture of it folded; nothing opens it there.
  - **Dynamic Island in landscape and on iPhone Duo**: built with 26, iOS shows the `minimal` view there;
    with 27 it shows the compact pair in less width. Never leave `compactTrailing` empty: iOS 27 draws a gap.
- **`scripts/check-ios-upload.sh` looks inside the signed app before it goes to Apple**: every bundle built
  with the iOS or watchOS 27 SDK or later, and the Watch app and its face carrying both `arm64` (Series 9
  on, which Apple requires) and `arm64_32` (every Watch before that). Losing the second would shut out
  those Watches with nothing on a simulator to show it.
- **`Gemfile.lock` is committed** (from the first release run, 2026-10-24), so every release
  installs the same gems. There is no Ruby here: after bumping fastlane in the `Gemfile`, commit the
  lock the next run uploads as its `gemfile-lock` artifact.

