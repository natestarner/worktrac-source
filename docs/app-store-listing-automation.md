# Filling in the App Store listing automatically

`app-store-listing.yml` fills in Huddle's version page in App Store Connect. It **never submits for
review**: that is a separate click, with Nate's yes each time.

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

By hand still: submitting, the header picture (fastlane can't upload it), the category, the age rating,
the privacy answers, and the reviewer's login and contact.

## For each release

1. Add `whats-new/<version>.txt` with the approved text, change any other words, and merge.
2. If pictures or notes change, put them in the private repository first (below).
3. Once the TestFlight build is tested, run **Fill in the App Store listing** from `main` with mode
   `check`. It only reads, and lists what would change.
4. Run it again with `fill-in`. Both ask for the `mobile-production` approval.
5. Look at the page in App Store Connect, then submit by hand.

A run can be repeated: it updates the same page. It stops without changing anything when a version is with
Apple or approved but not live, when a different version is open, when the build isn't ready, or when text
is missing or too long. After filling in, it reads the page back and fails if anything is off, including a
reviewer sign-in that is not required or not filled in.

## The private repository

`natestarner/worktrac-assets` is the home for what can't be public. This step reads only its `app-store` folder:

```
app-store/2.4.0/pictures/en-US/iphone63-01-one-screen.png   number order is store order
app-store/2.4.0/pictures/en-US/ipad-01-one-screen.png
app-store/2.4.0/reviewer-notes.txt
```

**No passwords, signing keys or reviewer sign-in in there**: anything that can read it can read all of it. The
sign-in stays in App Store Connect.

`replace` swaps **every** picture on the page for that folder, so it must hold the whole set: iPhone 6.3"
(1206 x 2622), iPad 13" (2064 x 2752), and Apple Watch once the app has one. The secret
`LISTING_ASSETS_TOKEN`, in the `mobile-production` environment, is a fine-grained token with read-only
Contents access to that repository alone. With `keep` for both, neither is needed.

## Why it doesn't just call `deliver`

fastlane 2.240.1's `deliver` would do four things we can't allow, so `listing.rb` writes the text, the build
and the notes itself and leaves only the pictures to `deliver`:

- It counts a version that is **waiting for review** as editable, and renames it to the new number.
- Given reviewer notes without the login, it turns **"sign-in required" off**.
- It deletes any file attached for the reviewer.
- It attaches a build only while submitting.

`Listing::WriteGuard` is the backstop: a short list of what may be changed, and everything else (submitting,
releasing, cancelling a review) is refused before it leaves the runner. `listing_test.rb` runs the real lane
against a stand-in and covers each of these. Run it with `bundle exec ruby fastlane/listing_test.rb` in
`frontend/`.

**Not yet proven against Apple** (2026-12-25): that the key's role may edit a listing, and that a version
made this way carries over the last one's pictures and reviewer details. `check` tests the reading half; the
first `fill-in` tests the rest, and its read-back says so if something is missing.
