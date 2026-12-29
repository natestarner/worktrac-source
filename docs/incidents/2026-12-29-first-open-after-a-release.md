# The first app open after a release used up every database connection

**2026-12-29, production, 2.5.** 50 seconds after traffic moved to the new version, one family of five
opened the app. All 10 pooled connections were busy: one History sync waited 10 s and got a 503, an AI
connector request got a 500, and about ten requests ended with no status (the callers gave up). By
14:03:44 UTC it was over. The same app synced everybody within 7 s of the 503. Nothing was lost.

## Cause

**The database was planning its statements, not running them.** Query Store shows the plans being compiled
at that moment, on 5 DTU:

| Statement | Compile time | CPU of it |
|---|---|---|
| `RoutineRunRepository.tallyByRoutine` | 15.3 s | 0.15 s |
| History fingerprints, three times | 3.6 to 5.2 s | 0.04 s |
| Latest workout per person | 3.4 s | 0.03 s |

A statement holds its connection while it is planned. One app open sends about 30 requests at once, so one
family is enough to fill the pool. The plans were probably missing because 2.5's migrations rebuilt indexes
on `workout_sets` and some statements had new text (likely, not proven).

Ruled out: locks (longest wait since 16 December: 0.3 s), the app's CPU (35% at most), and the size of
anyone's History (a one-month History took 7 s).

**Reproduced locally**: SQL Server held to 0.03 to 0.035 CPU, `CLEAR PROCEDURE_CACHE`, then one app open for
five people. With its plans kept, nothing failed. With them dropped, 4 to 12 of 31 requests did. A pool of
20 ended the 503s, but as many requests then ran past the client's 15 s: the database is the limit.

## Found on the way: a connection was held until the phone had the answer

Open-in-view plus Spring's default handling mode keeps the connection until the response is written. Ten
clients reading a five-year History slowly held all ten connections while the database was idle, and an
eleventh request got a 503. Whether Azure's ingress hides this by buffering is not known.

`hibernate.connection.handling_mode` now returns it when the transaction ends (`application.yml`,
`ConnectionReturnedBeforeAnswerTest`). It takes away that failure. **It does not prevent the one above**,
because a statement being planned is inside its transaction.

## Fix: the new version opens the app itself first

`FirstOpenWarmup` runs the app-open reads once, for the busiest household active lately, before readiness lets
traffic in. It only reads, and stops waiting after 60 s whatever happened. How it behaves and what to keep:
`docs/architecture/backend-reference.md`, "A new version opens the app itself before it takes traffic".

Four pairs, same build, database at 0.035 CPU with its plans dropped, a new server at 0.5 CPU, then one family
of five opening the app the moment it was ready, with all five Histories to download again:

| | Failed, of 31 requests | Whole app loaded | The warm-up itself |
|---|---|---|---|
| Without | 7, 6, 5, 5 | not within 15 s | |
| With | 0, 0, 0, 0 | 11.4 to 12.4 s | 19 to 26 s |

The statements ran no slower with the warm-up's plans than with those the app's own open made. It does
nothing for a plan the database drops on an ordinary day.

## Takeaways

- The first open after a release that rebuilds indexes or changes a statement's text pays for every plan.
  A database restart does the same. Release at a quiet hour.
- A pool that runs dry while the database sits idle points at planning. Query Store has the compile times.
- A 503 here is safe. In 2.4.0 and 2.5.0, with every request refused once, all five Histories were up to
  date in 5 s. Refused for 30 s: still signed in, History still shown, and a set logged meanwhile arrived
  once, 5 s after the end. Another device's changes came with the next five-minute refresh.
