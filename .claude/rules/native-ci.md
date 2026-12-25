---
paths:
  - ".github/workflows/mobile-*.yml"
  - ".github/workflows/app-store-listing*.yml"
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
  places. It is 26 for now because GitHub drops Xcode 27 jobs; Apple needs 27 from April 2027.
- Commit `Gemfile.lock`; keep decisions out of the Fastfile.

## `app-store-listing.yml`

- **Never submits, and never touches a version that is with Apple.** `Listing::WriteGuard` is the allowlist;
  don't widen it to reach either.
- Its log is public: never print reviewer notes, contact or login. Don't hand text or notes to `deliver`
  (`docs/app-store-listing-automation.md` says what it breaks).
