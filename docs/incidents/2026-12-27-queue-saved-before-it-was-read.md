# The queue was saved before it had been read back

**Found:** 2026-12-27, by a review of offline saving. No customer report, and nothing would have shown one:
the sets were gone without a message.

## Symptom

Sets logged with no signal never reached the server, although the phone had stored every one of them.

## Cause

The whole queue is one record in IndexedDB, and `persistOutboxNow` writes it on every change to the mutation
cache. Its safeguard was about deleting (`reconciledKey`), not about saving. Anything that touched the cache
before the stored queue had been read replaced it:

- **Reading it back was itself such a change.** `restoreOutbox` adds the writes one at a time, so the record went
  from twelve sets to one, then two. Huddle closed in that moment kept only those.
- **A set from the Watch**, handed over as Huddle opened (fixed first, for 2.4.0).
- **Saved screens that couldn't be read.** `PersistQueryClientProvider` then calls `onError`, not `onSuccess`,
  and only `onSuccess` read the queue. The next set logged replaced it.
- **One failed read of the queue itself**, with the same result.
- **Two logins on one device**, each with two or more writes waiting. The first one's leave the cache one at a
  time after the pointer has moved, so its last few were saved under the second one's key.

## Fix

Nothing is saved from the app opening, or from another login taking over, until `restoreOutbox` has finished.
Writes made meanwhile are held in memory, merged by `enqueueSeq`, and saved with the rest. A failed read is
tried once more, and `onError` reads the queue too.

Two browser tabs of one login still shared the one record, so the last to write won. Since then each write has a
record of its own (`docs/architecture/offline-reference.md`, "The durable outbox"), which ended that and removed
these rules: nothing has to be read before anything is saved.

## How it was found

By random mixes of logging, correcting and deleting, with lost requests, lost answers and the app killed and
reopened, comparing the server with what had been tapped. Three of 24 lost a set. Every single-fault test
passed.

## Takeaway

A record that holds everything can only be written by something that has read everything. Until then, the copy on
disk is the only one.
