# Following a family routine on your own phone (phase 6)

Phase 6 of "timed and cardio steps in routines" (plan doc `Q8Co2aprfjuB57mxExgn5Q`). Before it, a
family routine played on ONE phone: everyone ticked at "Who's doing this?" followed that phone's
clock and that phone logged for all of them. Now someone with their own login can follow the same
routine on their own phone, in step, and log their own sets there.

Rules that must not break are in `.claude/rules/workout-data-model.md` ("Following a family
routine"), `log-screen.md` (the joined phone's player), `frontend-core.md` (the hand-off) and
`resilience.md`'s register. This file is the why.

## What the person sees

- **Starting.** Dad starts a family routine and ticks Sam and Alex at "Who's doing this?". Huddle
  invites each ticked person who has their own login: a push if that login has a working push
  address (the App Store app, notifications allowed), otherwise an email. Tapping either opens
  `/app/follow/<group>?person=<id>`, which joins and opens the player already in step.
- **Joining uninvited.** A routine someone else is running shows "Dad is doing this now · Join" on
  its card in the Routines list, and wherever a program offers that routine (Log, its card, its page), which opens the same follow page as the person on screen. One way
  in, so an invitation and Join can never behave differently. A routine already in this phone's
  player shows "You're doing this now · Open" (or "Waiting for your review · Review") instead of
  Join and Start, which could only re-enter it or refuse (Duet, Dec 16).
- **The joined phone.** The same player, with **Leave** as its only control (Nate: "make that
  obvious to the end user"). Where the controls were it says who controls the routine: "Dad
  controls this routine", "Paused by Dad", "Waiting for Dad to tap Done" (or "to tap Start" on a
  rest that waits), with "Leave anytime. You'll go to your own review." The clock's caption gives
  no instruction ("so far", never "Tap Done below"). Minimized, the playing bar has no button and
  its tray no check-ins; Leave is where End routine would be (one confirm, `askToLeave.js`). Leave
  goes to the person's own review, which offers **Back to the routine** until it is saved: it opens
  the follow page, which rejoins at the current step (the steps missed counted as skipped) or, if
  the routine is over or out of reach, offers "Back to your review". Opening the invitation again
  does the same.
- **The starter's phone.** Under the names, a line per person with their own sign-in, from Start
  (Duet, Dec 17). No sentence above them: "You're running this for Max" left out everyone else in the
  run, and Nate asked what it meant (Dec 22):
  "Invited, not here yet", "On Sam's phone · Round 2 of 3 · Step 3 of 5", "On their own · Step 5 of 5",
  "Left · Step 4 of 5" (where they are in the player's own words, `playText.js#metaText`), "Finished on their own", or "Not connected", each with a dot for where they are (green in step,
  accent on their own, grey not here). Only the phone that started the run shows it; a phone that
  went its own way never lists itself. Someone on their own phone leaves this phone's run (off the
  lanes, not saved by this phone's review), but stays in view. The review says "Sam reviews and
  saves on their own phone" (said as what happens: this phone stops hearing the group once its
  review is published).
- **The starter drops out.** After 10s with nothing from the starter's phone, a joined phone says
  "Can’t reach Dad’s phone right now. Your timer is still going." (just the first sentence while
  the run is paused: the timer is not going; Duet, Dec 17). After 60s it offers
  "Continue on your own": the run becomes this phone's, its own clock, its own review. Reaching the
  end that way checks in as left with `finished: true` (`routine_group_members.finished_at`, V151),
  so the starter's phone says "Finished on their own" rather than "Left at step 5".
- **A joined phone drops out.** It keeps playing from its own copy and catches up on the next
  answer. On the starter's phone it reads "Not connected" after 10s.
- **After the starter saves.** The routine's end question (with every exercise done, the workout's own: log-screen.md) offers End routine & workout / End routine
  only, no Back to routine (there is no routine left to go back to), and its X ends the routine only
  (`routine.saved`). The Log page's old routine card never shows behind it.

## Design

### The starter's phone owns the clock; the server relays

The timed player was already pure wall-clock state on one device (`utils/timedPlay.js`): from a run
and the time, `viewOf` says where it is. So following is "get the starter's run, keep it current":

- The starter's phone **publishes** a snapshot of its run (`utils/groupRun.js#snapshotOf`) the
  moment it changes (a tap, a Countdown running out, someone moving to their own phone) and every 2s
  besides (`PUT /api/routine-groups/{key}`) until its review is published. The version moves only
  when the run did, so an unchanged heartbeat writes nothing; the run is sent in the clock offset of
  its version, which moves only past a 250ms slack (each round trip measures it a few ms
  differently). Times are converted to
  **server time** with a clock offset measured on each exchange
  (`groupRunSync.js#clockOffset`: serverNow − the midpoint of sent and received), so two phones
  whose clocks disagree by a minute still play the same second.
- A joined phone **checks in** (`POST …/check-in` with person, step and `following | own | left`)
  every second and gets the snapshot back, converted to its own clock (`applySnapshot`). It says
  which version it holds (`have`), and the answer leaves the run out when that is still the newest;
  `watchRun` hands back its own copy, so nothing above the transport knows. "Last seen" is written
  at most every 2s unless the step or state moved.
- **How fast a tap travels** (Duet, Dec 17, measured 1.8-5s against a 1-2s target): it used to wait
  for the starter's next 2s publish AND the follower's next 2s check-in. Now it is one check-in
  interval plus two round trips: about 1.3-1.6s at worst on warm lower.
- **The snapshot has a FORMAT of its own, and only a routine with circuits sends format 2.** A follower works the
  segments out from the steps, and an app from before circuits would rest in the wrong places. It refuses a
  format it doesn't know, so that phone can't join until it is updated.
- The server stores the newest snapshot by `version` (an older one is ignored, so a late request
  can't move a group backwards) and each member's last check-in, and never interprets the run
  beyond its status. All timing stays on the phones, which is why a phone that loses the connection
  just keeps playing.

**The step log lives in the snapshot**, not a table: each step's result is part of the run, and a
joined phone rebuilds its person's results from it. A table would be a second record of the same
facts, written by a different code path.

**Back keeps a done step's result aside** (`timedPlay.js#back`'s `undone`, carried in the snapshot
as its own step log). When the redo is left as a skip (End, Leave, Skip in its first 5 seconds, or
the run ending itself), the earlier result comes back; done again, the redo's replaces it. Duet,
Dec 17: Max had done Air Squat, Nate went Back to it, Max left there, and Max's review said
"Skipped". The same rule on the starter's phone. A person who joined ON the redo never inherits the
first go (the log names no one, so `applySnapshot` takes it only for a step they were there for).

### Each person still has their own run

Exactly as phase 2b: a run per person, tied by `groupKey`. The starter's phone mints each picked
person's run key at Start, and a joined phone continues under that key (the snapshot carries it),
so taking part, "Nth time" and the routine report need nothing new. Someone who joins uninvited
gets a new key in the same group.

When someone follows on their own phone, the starter's phone **hands their run off**: marks them
`away` and dispatches `HAND_OFF_ROUTINE_RUN`, which clears their routine fields here and records
the key in `handedOffRuns` so the one `END_ROUTINE_RUN` watcher skips it. Ending it here would end
it on the phone it moved to.

### Invitations: push, else email, once

`RoutineInviteDelivery` is an outbox handler: each invitation is enqueued in the transaction that
records it, then sent from the outbox with its retries. A push goes to every working address the
login has (`push_devices`, APNs over HTTP/2 with the team's `.p8` key, `ApnsPushSender`); with no
address, push not configured, or every address dead, it goes by email instead, and a push the
outbox gives up retrying is emailed too. A dead token (410, `BadDeviceToken`) is forgotten. At most one invitation per person per group (`routine_group_members.invited_at`);
there is no off switch, because the starter chose exactly who to notify (Nate, Dec 14). Only a run
started on a phase-6 build invites: a family run restored from an older build is published (so
anyone can Join) but notifies nobody.

The app registers its push address only once iOS has said yes, and asks the question the first
time it is about something: starting or joining a family routine (`lib/native/push.js`). A tapped
notification opens its `url` only if it is a follow page.

### Why polling, and how to swap it

Nate asked about WebSockets and SSE. Polling was chosen because it needs nothing new on
Azure Container Apps (several replicas, no sticky sessions, scale to zero on lower), goes through
`api/client.js` like every other request (auth, timeouts, the 401 handler, reachability), and costs
one small request a second per following phone plus the starter's heartbeat, only while a run is
going. (Every 2s each way, Dec 14; the follower went to 1s with the version-skipping answer on Dec
17.) A long-held request would be faster still, but across replicas it would have to poll the
database while it waits. SSE or a socket would need
a cross-replica fan-out (Redis or Web PubSub) to reach a phone connected to another replica.

**It is built to be swapped** ("as long as you build it in a way that it can be easily swapped out
for something else"). Everything transport-specific is in `lib/groupRunSync.js`:

```js
publishRun(key, nextBody, onView, opts) → stop()   // the starter
watchRun(key, nextBody, onView, opts) → stop()     // a joined phone
stop.now()                                         // send at once (the starter, on every change)
```

`nextBody()` returns what to send now (or null to skip), `onView(view, offset)` receives each
answer. A push-based transport implements those two functions with the same contract;
`TimedPlayContext`, the snapshot format and the server's stored state don't change. The server half
would add a stream endpoint beside the existing ones.

## Degraded conditions

Following is online-only by nature: another phone's clock exists only on the server, and nothing
cached can say where it is now. What matters is that nothing degrades into a lie or a loss:

- The run itself is local and persisted synchronously on each phone, in every mode. Sets and
  workouts are the ordinary durable writes. A dropped connection loses the following, never data.
- The follow page is gated on a live read; only a definitive 404 says "isn't running". A read that
  could not reach Huddle says so, with Try again (the ConnectPage pattern).
- Join appears only while the live list of running groups answers.
- **A discarded or finished run is reported until the server has it** (`groupRunSync.js#closeRun`):
  the starter's phone sends its last state again until the group reads as in review, so a lost request
  can't leave "is doing this now" on everyone else's phone. It stops on a refusal, on sign-out and when
  the app closes; the server's own staleness limit covers what is left.
- A late answer after `stop()` is dropped (`groupRunSync.js`), so leaving can't be undone by a
  request already on the wire.

## Setup (push)

- APNs key "Huddle Push" (Key ID `VDK9TB3L7D`, team `R73HV8H48W`, sandbox and production). The
  `.p8` is never committed or pasted anywhere but the secret store.
- Backend env vars (worktrac-deploy): `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` (secret),
  `APNS_TOPIC` (`fitness.huddle.app.lower` on lower, `fitness.huddle.app` on prod), and
  `APNS_ENVIRONMENT` (default `production`, which is what TestFlight and the App Store use). With
  none set, every invitation goes by email.
- The iOS project: Push Notifications on both App IDs, the `aps-environment` entitlement
  (`$(APS_ENVIRONMENT)`, development for Debug, production for Release), the two `AppDelegate`
  forwards. Push reaches phones only from the next store build.
