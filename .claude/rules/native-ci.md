---
paths:
  - ".github/workflows/mobile-*.yml"
  - ".github/workflows/app-store-*.yml"
  - ".github/actions/ios-simulator-app/**"
  - "frontend/scripts/ios-*"
  - "scripts/select-xcode.sh"
  - "e2e/mobile/**"
  - "frontend/fastlane/**"
  - "frontend/Gemfile*"
---

# Native builds, simulator flows and releases

There is no Mac here: CI is the only proof. Full story, the flow table and known runner stalls:
`docs/architecture/native-apps-reference.md`, from "`mobile-ci.yml`" on. **Read it before diagnosing a
red run.**

## `mobile-ci.yml`

- "It starts" is read off the SCREEN by Maestro (`e2e/mobile/launch.yaml`), which stays account-free. The
  console comes from `simctl launch --stdout/--stderr`, never `--console-pty`.
- It gates TestFlight. Its concurrency group includes `github.workflow`.
- Maestro's version and SHA-256 are bumped together, and it runs on a FRESH simulator.
- `launch.yaml` relaunches once; a changed gate must be re-proved with a deliberately broken boot.

## `mobile-flows.yml` (signed in, against lower)

- Only what differs from the web; don't port Playwright specs.
- **Each flow stands alone**: its own household, `clearState`, its own Maestro session. Every flow is in
  exactly one shard. One retry classifies passed, flaky or failed.
- **Maestro grants every permission unless a flow sets it `unset`.** It matches the WHOLE label as a
  regex, and counts elements behind the keyboard as visible: a reach check must end in a TAP. Don't use
  `hideKeyboard`.
- **Read the app console, its timestamps, `host-top.log` and `results.tsv` before blaming the app.**
- Lower is kept warm from inside the script. Nightly skips only when nothing changed since the last GREEN
  run. A caller must grant `actions: read`.
- `E2E_TEST_SUPPORT_KEY_LOWER` exists in both repos and must match; after rotating, a lower deploy queued
  AFTER the change must run.

## `mobile-release.yml`

- **Manual dispatch only**, from a protected environment. Never on `push` or `pull_request`: the repo is
  public.
- One Xcode project, two apps through build settings. Version and build number are set once, in the
  workflow.
- A production build runs as three copies under one approval, because GitHub often has no free Mac; only
  the first to start builds. The run can be red with the build uploaded.
- **One Xcode major everywhere**: bump the runner label and the `select-xcode.sh` argument in all three
  places. Apple needs 27 from April 2027. It is **27.0, not later**: from 27.1 the pages run under iPhone
  Duo's side clock. GitHub can drop an Xcode 27 job that waits 15 minutes for a Mac:
  "cancelled" with no steps means re-run it, not that the app broke.
- `scripts/check-ios-upload.sh` runs before every upload: each bundle's SDK, and both Watch chips
  (`arm64_32` is every Watch before Series 9). Don't drop it.
- Phone jobs use the Mac's own Java, never `setup-java`: it downloads from Adoptium.
- Commit `Gemfile.lock`; keep decisions out of the Fastfile.

## `app-store-listing.yml` and `app-store-submit.yml`

- **Filling in never submits, and never touches a version that is with Apple.** `Listing::WriteGuard` is the allowlist
  per step; don't widen it to reach either.
- **Submitting changes nothing on the page**, and needs Nate's own yes, which approving that run is. It sends only
  what matches the approved files, and puts the page back if Apple refuses.
- Their logs are public: never print reviewer notes, contact or login. Don't hand text or notes to `deliver`
  (`docs/app-store-listing-automation.md` says what it breaks).
