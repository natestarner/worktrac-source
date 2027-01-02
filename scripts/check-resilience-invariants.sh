#!/usr/bin/env bash
# Enforces the mechanical half of the degraded-conditions contract (.claude/rules/resilience.md):
# the app must behave the same online, on lie-fi, hard offline, pinned offline, and against a
# backend that is cold-starting, DB-less, overloaded or mid-deploy. The way that stays true is by
# there being exactly ONE way to do each job -- one durable-write path, one connectivity signal,
# one ordering key, one HTTP client. A second way to do an existing job is the bug this catches.
#
# This exists for the same reason scripts/check-jdk-alignment.sh does: the repo accumulated 15
# incidents across only ~6 distinct mechanisms, because every invariant was advisory. Trusting
# review to catch a repeat is how the repeat happens. See docs/architecture/resilience.md.
#
# Like the JDK check, this FAILS CLOSED: if a pattern that is supposed to match known-good code
# suddenly matches nothing, the code moved and this script's assumptions rotted -- that is an
# error, not a pass.
#
# Run: bash scripts/check-resilience-invariants.sh
set -uo pipefail

cd "$(dirname "$0")/.."

FAILED=0
SRC="frontend/src"

fail() {
  FAILED=1
  echo "" >&2
  echo "FAIL: $1" >&2
}

# Product source only: no tests (they legitimately reach for internals), no build output.
product_files() {
  find "$SRC" -type f \( -name '*.js' -o -name '*.jsx' \) \
    ! -name '*.test.js' ! -name '*.test.jsx' ! -path "$SRC/test/*"
}

# One comment-stripped `path:line:code` index of all product source, built once.
#
# Built up front rather than per-check because this script runs on a Stop hook as well as in CI:
# the obvious shape (loop the files, sed+grep each one, for every check) spawns ~1500 processes and
# takes ~30s under Git Bash on Windows, which is far too slow to sit between every turn.
#
# Stripping `//` comments and `*` block-comment continuations matters because several of these
# patterns are discussed at length in explanatory comments -- navigator.onLine and submittedAt each
# appear in half a dozen -- and a comment mentioning a banned call is not a banned call.
INDEX=$(mktemp)
trap 'rm -f "$INDEX"' EXIT
product_files | tr '\n' '\0' | xargs -0 grep -nH '' \
  | sed -e 's%//.*%%' -e 's%^\([^:]*:[0-9]*:\)[[:space:]]*\*.*%\1%' > "$INDEX"

if [ ! -s "$INDEX" ]; then
  echo "check-resilience-invariants: built an empty source index for '$SRC'." >&2
  echo "The frontend source layout moved -- update this script rather than letting it pass." >&2
  exit 1
fi

# Matching index lines whose file is not in the sanctioned allowlist.
# Usage: violations <pattern> <allowed-file>...
violations() {
  local pattern="$1"; shift
  grep -E "$pattern" "$INDEX" | awk -F: -v allow="$(printf '%s\n' "$@")" '
    BEGIN { n = split(allow, A, "\n"); for (i = 1; i <= n; i++) if (A[i] != "") allowed[A[i]] = 1 }
    !($1 in allowed) { print "  " $0 }
  '
}

# Counts matches in one file, so a fail-closed sentinel can assert a sanctioned call site is still
# where this script thinks it is.
count_in() {
  grep -E "$1" "$INDEX" | awk -F: -v f="$2" '$1 == f' | wc -l | tr -d ' '
}

# Counts matches across the index, optionally restricted to (or excluding) a path prefix.
count_where() {
  local pattern="$1" mode="$2" prefix="$3"
  grep -E "$pattern" "$INDEX" | awk -F: -v m="$mode" -v p="$prefix" '
    { inside = (index($1, p) == 1) }
    (m == "under" && inside) || (m == "outside" && !inside) { c++ }
    END { print c + 0 }
  '
}

echo "check-resilience-invariants: verifying one-mechanism-per-job..."

# ---------------------------------------------------------------------------------------------
# 1. Durable writes go through the two enqueue choke points, both of which stamp enqueueSeq.
#    A bare useMutation skips that stamp, and ordering silently falls back to TanStack's
#    submittedAt -- which is what deadlocked the whole outbox twice (2026-07-29, 2026-08-01).
#    \b keeps this from matching useMutationState, which is a legitimate read-only API.
# ---------------------------------------------------------------------------------------------
OUT=$(violations '\buseMutation\b' "$SRC/hooks/useDurableMutation.js")
if [ -n "$OUT" ]; then
  fail "bare useMutation outside hooks/useDurableMutation.js"
  echo "$OUT" >&2
  echo "  -> Use useDurableMutation (component) or dispatchDurableWrite/enqueueOutboxWrite" >&2
  echo "     (non-component) so the write is stamped with an immutable enqueueSeq." >&2
  echo "     Online-only (Tier-3) writes use useGatedMutation instead." >&2
fi
if [ "$(count_in '\buseMutation\b' "$SRC/hooks/useDurableMutation.js")" -eq 0 ]; then
  fail "useDurableMutation.js no longer calls useMutation -- this check's assumption has rotted."
  echo "  -> The durable-write choke point moved. Update this script to match." >&2
fi

# ---------------------------------------------------------------------------------------------
# 2. One HTTP client. api/client.js is where the request timeout lives and where every outcome
#    feeds reachabilityMonitor -- a raw fetch elsewhere is invisible to lie-fi detection.
#    reachabilityProbe.js and config.js are deliberately outside it (documented in each).
#    \b keeps this from matching refetch(.
# ---------------------------------------------------------------------------------------------
OUT=$(violations '\bfetch\(' "$SRC/api/client.js" "$SRC/lib/reachabilityProbe.js" "$SRC/config.js")
if [ -n "$OUT" ]; then
  fail "raw fetch( outside the sanctioned HTTP paths"
  echo "$OUT" >&2
  echo "  -> Use api/client.js. A raw fetch never reports to reachabilityMonitor, so it cannot" >&2
  echo "     contribute to lie-fi detection, and it has no request timeout." >&2
fi
if [ "$(count_in '\bfetch\(' "$SRC/api/client.js")" -eq 0 ]; then
  fail "api/client.js no longer calls fetch( -- this check's assumption has rotted."
fi

# ---------------------------------------------------------------------------------------------
# 3. One connectivity signal. navigator.onLine is read in exactly one place (offlineMode.js, to
#    seed onlineManager on a boot-while-offline, since online/offline events never fire on initial
#    load). Everything else reads useOnlineStatus, so the manual pin is honoured.
# ---------------------------------------------------------------------------------------------
OUT=$(violations 'navigator\.onLine' "$SRC/lib/offlineMode.js")
if [ -n "$OUT" ]; then
  fail "navigator.onLine read outside lib/offlineMode.js"
  echo "$OUT" >&2
  echo "  -> Use useOnlineStatus (or onlineManager.isOnline() in non-React code). Reading" >&2
  echo "     navigator.onLine directly ignores the user's manual offline pin." >&2
fi
if [ "$(count_in 'navigator\.onLine' "$SRC/lib/offlineMode.js")" -eq 0 ]; then
  fail "offlineMode.js no longer reads navigator.onLine -- this check's assumption has rotted."
fi

# ---------------------------------------------------------------------------------------------
# 3b. Tier-3 (online-only) writes go through useGatedMutation, which is the only thing that should
#     reach for useRequireOnline directly. Every component that used to call it open-coded its own
#     error handling on top -- and most open-coded nothing, so a failed write vanished (Button
#     swallows a rejected onClick by design). OfflineDisabledWrap is unaffected: it greys out an
#     entry point, it does not perform the write.
# ---------------------------------------------------------------------------------------------
OUT=$(violations '\buseRequireOnline\b' "$SRC/hooks/useGatedMutation.js" "$SRC/hooks/useRequireOnline.js")
if [ -n "$OUT" ]; then
  fail "useRequireOnline used outside hooks/useGatedMutation.js"
  echo "$OUT" >&2
  echo "  -> Use useGatedMutation for a Tier-3 write: it composes the same gate and adds the" >&2
  echo "     pending flag and the error toast that every open-coded copy was missing." >&2
fi
if [ "$(count_in '\buseRequireOnline\b' "$SRC/hooks/useGatedMutation.js")" -eq 0 ]; then
  fail "useGatedMutation.js no longer uses useRequireOnline -- this check's assumption has rotted."
fi

# ---------------------------------------------------------------------------------------------
# 4. Ordering keys off the immutable enqueueSeq, never TanStack's submittedAt, which is re-stamped
#    to "now" on every re-execute. outboxSequence.js keeps one reference to it as a legacy
#    tie-break for entries queued before enqueueSeq existed. See 2026-08-01-outbox-reorder.
# ---------------------------------------------------------------------------------------------
OUT=$(violations 'submittedAt' "$SRC/lib/outboxSequence.js")
if [ -n "$OUT" ]; then
  fail "submittedAt referenced outside lib/outboxSequence.js"
  echo "$OUT" >&2
  echo "  -> Sort with byEnqueueOrder / read enqueueSeq. submittedAt is a framework timestamp" >&2
  echo "     re-stamped on every retry; keying off it re-deadlocked the outbox (2026-08-01)." >&2
fi

# ---------------------------------------------------------------------------------------------
# 5. Pinned counts. These are duplications we are actively removing, not invariants -- the pin
#    stops them GROWING while the refactor lands. Lower the number when you remove one; a count
#    below the pin is also an error, so the pin can never silently drift out of date.
# ---------------------------------------------------------------------------------------------
# Four legitimately-distinct triggers: online transition, tab visibility, and boot restore
# (App.jsx), plus AuthContext's `establishSession`. Each used to re-derive its own
# `if (onlineManager.isOnline())` gate; that precondition now lives inside flushOutbox alongside
# the auth-token one, so these are bare calls. The pin remains because a FIFTH trigger is a design
# decision -- when should a queued write be retried? -- and deserves to be noticed, not slipped in.
#
# Was 5 until phase 6. It dropped by CONSOLIDATION, not by losing a flush: login and confirmEmail
# each carried their own copy of the six ordered steps that turn a token into a session, and both
# now go through `establishSession` -- along with two new callers, the household picker and
# switching household. All four still flush; there is simply one call site instead of two, and two
# new entry points that could not have been added without one.
EXPECTED_FLUSH_CALLERS=4
ACTUAL_FLUSH_CALLERS=$(count_where '\bflushOutbox\(' outside "$SRC/lib/")
if [ "$ACTUAL_FLUSH_CALLERS" -ne "$EXPECTED_FLUSH_CALLERS" ]; then
  fail "flushOutbox() call-site count is $ACTUAL_FLUSH_CALLERS, pinned at $EXPECTED_FLUSH_CALLERS"
  violations '\bflushOutbox\(' >&2
  echo "  -> flushOutbox already self-gates on connectivity AND the auth token -- do not wrap a" >&2
  echo "     call site in its own precondition. If this is a genuinely new retry trigger, raise" >&2
  echo "     EXPECTED_FLUSH_CALLERS with a comment saying what it is; if you removed one, lower it." >&2
fi

# A swallowed rejection in the outbox machinery is invisible by construction -- 2026-08-01 named
# this class exactly: "an async dispatch mechanism must never have a code path where 'the task
# didn't run' and 'the task ran and nothing went wrong' are indistinguishable". Every current one
# is deliberate and commented; this pin stops an uncommented one being added.
# Matches the two deliberate-discard idioms: a binding-less `catch {` (not `catch (e) {`, which
# keeps the error and can log it) and an empty `.catch(() => {})` handler.
SWALLOW_RE='catch[[:space:]]*\{|\.catch\(\(\)[[:space:]]*=>[[:space:]]*\{[[:space:]]*\}\)'
# 2026-08-14: 33 -> 35. appStatePersistence.js moved from IndexedDB to localStorage so the write is
# durable at document teardown, which split its two storage try/catches into four: parse (a
# corrupt/truncated value), the localStorage read, the localStorage write, and the one-time legacy
# IndexedDB migration read. Each is commented in place; all four mean the same recoverable thing --
# "there is no restorable UI state", identical to a first-ever boot. None can hide a lost write:
# the write path reports failure through saveAppState's return value, which the migration checks
# before dropping the legacy copy.
# 2026-08-21: 35 -> 39. The Contact Us feature's two diagnostics modules. correlationId.js has one
# (the localStorage read/create); lastClientError.js has three (record, read, clear). All four are
# storage-availability guards -- private mode, quota, storage disabled -- and all four degrade to
# the same benign outcome: no correlation id that survives reload, or no stashed error to offer on
# the contact form. Neither module carries a write, queues anything, or sits on any path a write
# takes, so none of them can hide a lost write the way an outbox swallow could. Diagnostics
# plumbing must never be able to break the app it is diagnosing.
# 2026-08-27: 39 -> 42. The first-run onboarding tour's one-shot flag, lib/onboardingPending.js
# (mark/is/clear), same shape as endedSessions.js / authSnapshot.js. All three are a
# storage-availability guard -- private mode, quota, storage disabled -- degrading to "no welcome
# modal for this account", never to a lost write: the flag carries no queued work and sits on no
# write's path, and the module it gates (AuthContext.confirmEmail) must keep authenticating the
# account whether or not the flag itself could be written.
# 2026-09-02: 42 -> 44. lib/bootFailure.js reads back the record public/boot-watchdog.js leaves
# when the app fails to start (read, clear). Same shape and same reasoning as lastClientError.js
# directly above: a storage-availability guard degrading to "no diagnostics", never to a lost write
# -- it carries no queued work, sits on no write's path, and is READ during a Contact Us render, so
# a throw here would blank the very screen a person is using to report the failure. Diagnostics must
# never be able to break the app they exist to diagnose; that rule is what earns these two.
# 2026-09-03: 44 -> 47. lib/haptics.js (prefersReducedMotion, supportsIosSwitchHaptic, tryHaptic).
# A different shape from the storage guards above, and it earns its place for a different reason: a
# haptic is DECORATION. It exists to acknowledge a personal record and the end of a workout, and it
# is fired from inside showCelebration and from the End Workout handler -- so a throw would take
# down the celebration, or the write that ends the session, for the sake of a buzz. There is also no
# way to feature-detect the whole surface reliably: `navigator.vibrate` is absent on iOS entirely,
# `matchMedia` can throw in restricted contexts, and the iOS switch-element route is an undocumented
# behaviour rather than an API. Losing the error is exactly right here -- the caller cannot act on
# it, the person loses nothing they can perceive beyond a missing tick, and tryHaptic still RETURNS
# which route it took so a test (and a human) can see what happened.
# 54 since BOTH persisted stores were re-keyed by (account, login) for member logins.
#   outboxPersistence (+4): migrationDone / markMigrated swallow an unreadable-storage read, and
#     the per-account adoption's copy+delete are best-effort because readOutboxKey returns the
#     entries either way.
#   appStatePersistence (+3): the same migrationDone / markMigrated pair, plus the adoption read --
#     an unreadable store there means "nothing to adopt", which is the same outcome as a first-ever
#     boot.
# Every one is commented at its site with why losing that error cannot lose anything: a queued
# write in the outbox's case, a restored routine position in app state's.
# 55 with queryClient.js#refreshHistory (History month sync): its fetch is fire-and-forget after a
#   write. A failed or paused fetch loses nothing -- the query keeps the months it holds and was
#   already marked stale in the step before, so the next reader refetches; queryClient.test.js's
#   "leaves History marked stale when the fetch cannot complete" pins exactly that.
# 58 with the iOS app's adapters (lib/native), none of which sits on a write's path:
#   installed.js (+1): isInstalledApp's matchMedia try, MOVED here from PullToRefresh.jsx (outside
#     lib/, so it was never counted) -- the same guard, newly visible to this pin.
#   links.js (+1): opening the in-app browser from a click handler. A sheet that fails to open
#     leaves the person on the screen they were on; nothing is queued, nothing can be lost.
#   haptics.js (+1): the native haptic, with exactly the decoration-only argument lib/haptics.js
#     earned at 44 -> 47.
# 63 with the app's two phone-only extras, neither on any write's path:
#   notifications.js (+3): asking permission, scheduling and cancelling the "rest's up" nudge. A
#     nudge that could not be scheduled is a missing reminder; the rest timer on screen is
#     wall-clock and untouched, and nothing queued or logged is involved.
#   keepAwake.js (+2): holding and releasing the screen during a workout. A failure means the
#     screen may lock between sets, exactly as it does today; iOS releases the hold on background.
# 66 with lib/pendingCheckout.js (+3: remember, read, clear) -- the App Store app's note of which
#   Stripe checkout to confirm on return. Storage-availability guards like correlationId.js's. A lost
#   note costs the instant on-return celebration only: the webhook and the reconciliation watchdog
#   apply the purchase regardless, and nothing queued or logged is involved.
# 68 with lib/native/appLinks.js (+2): an unparseable URL (not ours, so ignored) and a universal
#   link the App plugin failed to deliver. Either way the app opens where tapping its icon would;
#   only the link's destination is lost, never anything queued or logged.
# 69 with lib/native/keyboard.js (+1): the keyboard plugin failed to load. The WebView still shrinks
#   above the keyboard (capacitor.config.json); only the extra scroll on a long page is lost.
# 71 with lib/reviewPrompt.js and lib/native/review.js (+2): the rating schedule's count could not be
#   read or written (private mode, quota), which can only delay or skip an App Store rating request;
#   and a malformed listing URL, which only hides the "Rate Huddle" menu item. Nothing queued or
#   logged depends on either.
# 72 with lib/native/socialSignIn.js (+1): re-arming Sign in with Apple for the NEXT tap failed
#   (its script or init). Nothing is lost: that next tap arms again and reports its own failure.
# 73 with socialSignIn.js#givenNameFromIdToken (+1): an unreadable token only leaves the sign-up name
#   field empty for the person to type, as it always was; the token itself is verified by the backend.
# 76 with lib/storeSync.js and lib/native/purchases.js (+3), In-App Purchase: a failed finish() of a
#   store transaction the backend already accepted (the store hands it back and the backend applying
#   it twice changes nothing); the serialising promise chain's own rejection (each caller still gets
#   its own run's rejection); and removing a store listener during teardown. Nothing is lost by any:
#   an unfinished transaction stays in the store's queue until a later sync finishes it.
# 77 with lib/native/purchases.js#onPurchaseIntent (+1): removing the App Store purchase-request
#   listener during teardown failed. Nothing is lost: the plugin keeps an undelivered request.
# 79 with lib/lastSignInMethod.js's read and write (+2): storage refused (private mode, a full
#   quota) for the sign-in screens' "Last used" hint. Nothing is lost: the hint is simply not
#   shown, and signing in must never fail over a hint.
# 81 with lib/householdAsk.js's read and write (+2): storage refused for the end-workout sheet's
#   "Just me" answer. Nothing is lost: the question is simply asked again, and ending a workout
#   must never fail over it.
# 83 with lib/lastSignInMethod.js's list of every method used (+2): its write refused, or a corrupt
#   stored list. Nothing is lost: the hints on Forgot password and the name step are simply not
#   shown (or fall back to "a different way"), and signing in must never fail over a hint.
# 84 with lib/afterSignIn.js's write (+1): storage refused for "come back to the AI app's consent
#   page after signing in". Nothing is lost: the person lands on Log and opens the AI app's link
#   again; signing in must never fail over a return path. (Its read falls back to Log explicitly.)
# 86 with lib/adminTablePrefs.js's read and write (+2): storage refused, or a value that is not
#   JSON, for the admin portal's per-table sort and filter. Nothing is lost: the table shows the
#   server's order until reload, and a view preference sits on no write's path.
# 92 with lib/cues.js (+4) and lib/timedPlayPersistence.js (+2), the timed routine player: Web Audio
#   missing, a resume refused before a tap, or a beep that fails to schedule (a missed beep, never a
#   missed step: the run is moved by the wall clock), and the audio session type older WebKit
#   lacks; storage refused or a damaged stored run (it plays on in memory and only a reload loses
#   it; a damaged one reads as none). None of it sits on a write's path.
# 93 with lib/afterSignIn.js#returningToSharedRoutine (Duet loop 2): storage refused reads as "not
#   on the way to a shared routine", so a new account's welcome shows at once instead of after Add.
#   It is the same storage the return path itself needs, so it is lost too and nothing waits on it.
# 95 with lib/copyText.js (Duet loop 2, round 1): a refused Clipboard API falls through to copying by
#   selection, and a browser that throws on execCommand answers "not copied", which the share sheet
#   turns into "the link is selected: copy it from there". Copying is not a write; nothing is lost.
# 97 with lib/healthSaving.js's read and write (+2): storage refused or damaged reads as "off", which the
#   Apple Health settings page shows; a refused write only means a workout is saved again, which
#   replaces the first (its sync identifier). No Huddle data is involved.
# 99 with lib/native/restAlertLog.js (+2): a note on this phone of what became of each "Rest's up", shown
#   in Huddle Lower only. Storage refused means there is less to read; no alert or set depends on it.
# 101 with lib/warmupHint.js (+2): whether "Warm-up? Tap its number" has done its job on this device. Storage
#   refused means the line shows again; the mark itself is an ordinary queued edit and never reads it.
# 102 with queryClient.js#saveScreensNow (+1): the screens saved as the app is put away. Refused, the
#   persister's own save a second later is what there was before. Queued writes are stored apart.
# 104 with lib/programReminders.js (+2): who this device reminds on their training days. Storage refused or
#   damaged reads as "off", which the switch then shows. No Huddle data is involved.
# 106 with lib/outsideOffers.js (+2): which step up a timed routine's review has already offered. Storage refused
#   or damaged means it is offered once more. The target it changes is an ordinary queued write.
# 109 with lib/spokenSteps.js (+2) and lib/native/speech.js (+1): whether this device says the next exercise aloud,
#   and hushing it. Storage refused means off, or on only until the app closes; the screen says it all anyway.
# 103 with one record for each queued write: outboxPersistence.js lost the guards that kept its one list whole.
# 106 with lib/motion.js (+3): movement drawn over a finished page. One that fails is stopped, and the page is as
#   React drew it. No data, tap or request is involved.
# 108 with plusReturn.js (keep, take): where a tap on a Plus lock came from, for after a web checkout. Storage guards
#   like afterSignIn.js's: without it an upgrade ends on Plan & billing. It holds no write.
# 111 with lib/pendingSignUp.js (+3): a sign-up waiting for its emailed code, kept so a closed app returns to it.
#   Storage refused or damaged means signing up again, as before; the code page itself never reads it while open.
# 112 with lib/native/speech.js (+1): naming a voice the browser made up (Brave, against tracking). The usual one
#   speaks instead.
# 114 with lib/sheetHistory.js (+2): where a page left from inside an open sheet was scrolled to, and which week it had
#   open. Storage refused or damaged means it opens at its top. No Huddle data is involved.
# 116 with lib/routinesView.js (+2): which view of the Routines tab each person had open. Storage refused or damaged
#   means it opens where it would have the first time.
# 117 with groupRunSync.js (startedTheirOwn): telling the starter's phone that somebody it counts began their own. Once,
#   best effort, as every exchange with a group is: unheard, both phones go on as they did before it existed.
# 115 without lib/householdAsk.js (-2): the end of a workout asks nothing any more.
EXPECTED_LIB_SWALLOWS=115
ACTUAL_LIB_SWALLOWS=$(count_where "$SWALLOW_RE" under "$SRC/lib/")
if [ "$ACTUAL_LIB_SWALLOWS" -gt "$EXPECTED_LIB_SWALLOWS" ]; then
  fail "silently-swallowed errors in $SRC/lib is $ACTUAL_LIB_SWALLOWS, above the pinned $EXPECTED_LIB_SWALLOWS"
  echo "  -> A new bare catch{} / .catch(()=>{}) in the offline machinery needs a comment saying" >&2
  echo "     why losing this error is safe. Then raise EXPECTED_LIB_SWALLOWS with that rationale." >&2
elif [ "$ACTUAL_LIB_SWALLOWS" -lt "$EXPECTED_LIB_SWALLOWS" ]; then
  echo "  note: swallowed-error count dropped to $ACTUAL_LIB_SWALLOWS (pinned $EXPECTED_LIB_SWALLOWS)." >&2
  echo "        Lower EXPECTED_LIB_SWALLOWS in this script to lock the improvement in." >&2
fi

# ---------------------------------------------------------------------------------------------
# 5b. Native (Capacitor) code is confined to lib/native/. Every other file calls a function from
#     there whose web branch is exactly the pre-app code, so the web keeps one code path and a
#     component never branches on platform itself (.claude/rules/native-apps.md). A direct
#     @capacitor/* import elsewhere is a second, untested way to reach a device API.
# ---------------------------------------------------------------------------------------------
OUT=$(grep -E "(from|import\()[[:space:]]*['\"]@(capacitor/|capgo/capacitor-)" "$INDEX" \
  | awk -F: -v p="$SRC/lib/native/" 'index($1, p) != 1 { print "  " $0 }')
if [ -n "$OUT" ]; then
  fail "@capacitor/* or @capgo/capacitor-* imported outside $SRC/lib/native/"
  echo "$OUT" >&2
  echo "  -> Add (or reuse) a function in lib/native/ whose web branch is today's code, and call that." >&2
fi
if [ "$(count_in "from[[:space:]]*['\"]@capacitor/core['\"]" "$SRC/lib/native/platform.js")" -eq 0 ]; then
  fail "lib/native/platform.js no longer imports @capacitor/core -- this check's assumption has rotted."
fi

# ---------------------------------------------------------------------------------------------
# 6. The documentation tiering CLAUDE.md describes but nothing enforced: every rule file must be
#    path-scoped (one without paths: loads on every request and defeats the tiering), and
#    CLAUDE.md itself must stay small -- it reached 84 KB once, and a bloated CLAUDE.md causes
#    real instructions to be ignored.
# ---------------------------------------------------------------------------------------------
for rule in .claude/rules/*.md; do
  if ! head -3 "$rule" | grep -q '^paths:'; then
    fail "$rule has no paths: frontmatter -- it would load on every request"
    echo "  -> Add paths: frontmatter scoping it to the files it applies to." >&2
  fi
done

CLAUDE_MD_MAX=250
CLAUDE_MD_LINES=$(wc -l < CLAUDE.md | tr -d ' ')
if [ "$CLAUDE_MD_LINES" -gt "$CLAUDE_MD_MAX" ]; then
  fail "CLAUDE.md is $CLAUDE_MD_LINES lines, over the $CLAUDE_MD_MAX ceiling it sets for itself"
  echo "  -> Route the detail to .claude/rules/*.md, docs/architecture/, or docs/incidents/." >&2
fi

if [ "$FAILED" -ne 0 ]; then
  echo "" >&2
  echo "The contract: one code path for every condition, one mechanism per job." >&2
  echo "Checklist and the register of sanctioned divergences: .claude/rules/resilience.md" >&2
  exit 1
fi

echo "check-resilience-invariants: OK ($CLAUDE_MD_LINES-line CLAUDE.md, $ACTUAL_FLUSH_CALLERS flush caller(s), $ACTUAL_LIB_SWALLOWS commented swallow(s) in lib/)."
