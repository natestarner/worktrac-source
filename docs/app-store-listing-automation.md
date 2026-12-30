# Filling in the App Store listing automatically

`app-store-listing.yml` fills in Huddle's version page in App Store Connect. It **never submits for
review**: `app-store-submit.yml` does, as a run of its own that Nate approves each time.

## What it does

| Part | Where it comes from |
|---|---|
| Name, subtitle, description, keywords, promotional text, links | `frontend/fastlane/listing/*.txt` |
| What's New | `frontend/fastlane/listing/whats-new/<version>.txt`. No file, no run: old text can't go out by mistake |
| Build | The TestFlight build number you type in |
| Pictures | Kept from the last version, or replaced from the private repository |
| Reviewer notes | Kept from the last version, or replaced from the private repository |

**The files win.** Each run overwrites the text in App Store Connect, so change the words here, not there.
The files are public as soon as they are pushed, before the version is live.

By hand still: the header picture (fastlane can't upload it), the category, the age rating,
the privacy answers, and the reviewer's login and contact.

## For each release

1. Add `whats-new/<version>.txt` with the approved text, change any other words, and merge.
2. If pictures or notes change, put them in the private repository first (below).
3. Once the TestFlight build is tested, run **Fill in the App Store listing** from `main` with mode
   `check`. It only reads, and lists what would change.
4. Run it again with `fill-in`. Both ask for the `mobile-production` approval.
5. Run **Submit to the App Store** with the same version and build, first with mode `check`, then `submit`.
   Approving the `submit` run is the yes to submit. Say `kept` for pictures or notes that weren't replaced.

A run can be repeated: it updates the same page. It stops without changing anything when a version is with
Apple or approved but not live, when a different version is open, when the build isn't ready, or when text
is missing or too long. After filling in, it reads the page back and fails if anything is off, including a
reviewer sign-in that is not required or not filled in.

After uploading pictures it watches the page for five quiet minutes: with 2.5.0 a second copy of an iPad picture
turned up minutes after the upload. Copies are taken out.

Apple lists a new build some 15 to 40 minutes after the upload, so don't start a run before that.

## Submitting

The run first compares the whole page with what was approved: the words, the build, every picture and its order,
the reviewer's notes, and that the sign-in is filled in. It stops if anything differs, or if App Store Connect
holds another submission. Then it does what fastlane's `deliver` does, through Apple's review submission API:
opens a submission, adds the version, and submits it. Once Apple approves, the
version waits for **Release this version** in App Store Connect (`release: hold`) or goes live by
itself (`automatic`, the default, as every release so far). Both workflows ask, and submitting stops if the page says otherwise.

If Apple refuses, the run fails, says why, and takes the version out of the submission again, so the page can
be edited. Submit by hand then: https://appstoreconnect.apple.com also opens in a phone's browser. It can't cancel
a review; that is by hand too.

## The private repository

`natestarner/worktrac-assets` is the home for what can't be public. These steps read only its `app-store` folder:

```
app-store/2.4.0/pictures/en-US/iphone63-01-one-screen.png   number order is store order
app-store/2.4.0/pictures/en-US/ipad-01-one-screen.png
app-store/2.4.0/reviewer-notes.txt
```

**No passwords, signing keys or reviewer sign-in in there**: anything that can read it can read all of it. The
sign-in stays in App Store Connect.

`replace` swaps **every** picture on the page for that folder, so it must hold the whole set: iPhone 6.3"
(1206 x 2622), iPad 13" (2064 x 2752), and Apple Watch (416 x 496). The secret
`LISTING_ASSETS_TOKEN`, in the `mobile-production` environment, is a fine-grained token with read-only
Contents access to that repository alone. With `keep` for both, neither is needed.

## Why it doesn't just call `deliver`

fastlane 2.240.1's `deliver` would do four things we can't allow, so `listing.rb` writes the text, the build
and the notes itself and leaves only the pictures to `deliver`:

- It counts a version that is **waiting for review** as editable, and renames it to the new number.
- Given reviewer notes without the login, it turns **"sign-in required" off**.
- It deletes any file attached for the reviewer.
- It attaches a build only while submitting.

`Listing::WriteGuard` is the backstop: a short list of what each step may change, and everything else (submitting
while filling in, releasing, cancelling a review) is refused before it leaves the runner. `listing_test.rb` runs the real lanes
against a stand-in and covers each of these. Run it with `bundle exec ruby fastlane/listing_test.rb` in
`frontend/`.

Filling in was proven against Apple with 2.4.0. **Not yet proven** (2026-12-29): that the key may submit. Apple
lets Account Holder, Admin and App Manager keys do it. If ours can't, the run says so and changes nothing.
