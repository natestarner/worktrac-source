import Foundation

// The rules of the Watch and of the iPhone's queue, with no Apple device: `scripts/test-watch-rules.sh`.
// Runs on macOS and on Linux.
var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
    if !ok { failures += 1 }
    print(ok ? "  ok  \(what)" : "FAIL  \(what) (line \(line))")
}

let t0 = 1_798_113_600_000.0 // 2026-12-24T12:00Z
func plan(at: Double, active: String = "null", today: String = "[]", resting: String = "null", index: Int = 0) -> WatchPlan {
    let activeJson = active == "null" ? "null" : #"{"run":{"key":"\#(active)","routineId":3,"routineName":"Legs","startedAt":"2026-12-24T12:00:00.000Z","freshWorkout":true},"index":\#(index),"logged":[]}"#
    let json = #"""
    {"v":1,"at":\#(at),"unit":"lb","activePersonId":7,"people":[
      {"id":7,"name":"Sam","color":"#111111","weightStep":2.5,"secondsStep":5,"rest":true,"restTarget":90,"resting":\#(resting),"active":\#(activeJson),
       "routines":[{"id":3,"name":"Legs","family":true,"steps":[
         {"stepId":11,"exerciseId":1,"name":"Squat","hold":false,"bodyweight":false,"target":null,"last":[{"weight":95,"reps":5,"seconds":null,"at":null},{"weight":100,"reps":4,"seconds":null}],"today":\#(today)},
         {"stepId":12,"exerciseId":2,"name":"Plank","hold":true,"bodyweight":true,"target":"0:45","last":[],"today":[]}]}]},
      {"id":8,"name":"Max","color":"#222222","weightStep":5,"secondsStep":5,"rest":false,"restTarget":90,"resting":null,"active":null,
       "routines":[{"id":3,"name":"Legs","family":true,"steps":[{"stepId":11,"exerciseId":1,"name":"Squat","hold":false,"bodyweight":false,"target":null,"last":[],"today":[]}]}]}
    ]}
    """#
    return try! JSONDecoder().decode(WatchPlan.self, from: Data(json.utf8))
}
func fresh(_ p: WatchPlan) -> WatchWorkout {
    var w = WatchWorkout()
    w.take(p, login: "1:2", held: [], now: t0)
    return w
}

print("Watch: a routine from start to finish")
var w = fresh(plan(at: t0))
check(w.person?.id == 7 && w.training.isEmpty, "opens on the person on the iPhone, nothing running")
w.start(w.person!.routines[0], for: [7], now: t0 + 1000)
check(w.draft(7) == .init(weight: 95, reps: 5, seconds: 30) && w.setNumber(7) == 1, "first set from last time's first")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.draft(7).weight == 100 && w.setNumber(7) == 2, "second from last time's second")
check(w.rest(7, now: t0 + 32_000)?.elapsed(t0 + 32_000) == 30_000, "rest starts by itself")
check(w.rest(7, now: t0 + 93_000)!.isUp(t0 + 93_000), "and is up at the target")
check(w.rest(7, now: t0 + 700_000) == nil, "and is forgotten after ten minutes")
let logged = w.outbox.first { $0.set != nil }!
check(logged.set?.routineRun?.stepId == 11 && logged.login == "1:2" && w.waiting == 1, "the set carries its step and sign-in")
w.undo(7)
let undone = w.outbox.first { $0.set != nil }!
check(undone.key == logged.key && undone.rev > logged.rev && undone.set!.undone && w.waiting == 0, "Undo is the same item, newer")
check(w.rest(7, now: t0 + 3000) == nil && w.setNumber(7) == 1, "Undo takes the rest and the set back")
w.log(w.draft(7), for: 7, now: t0 + 4000)
w.endRest(7, now: t0 + 5000)
check(w.rest(7, now: t0 + 6000) == nil, "a rest ended stays ended")
check(w.nextIndex(7) == 1, "next is the plank")
w.go(to: 1, for: 7, now: t0 + 7000)
w.log(.init(weight: 0, reps: 8, seconds: 45), for: 7, now: t0 + 8000)
check(w.sets.last!.durationSeconds == 45 && w.sets.last!.reps == 0, "a hold is seconds, never reps")
check(w.nextIndex(7) == nil, "nothing after the last step")
check(w.summary(7, now: t0 + 61_000) == .init(seconds: 60, sets: 2, exercises: 2), "the summary counts this workout")
w.finish(7, now: t0 + 62_000)
check(w.training.isEmpty && w.outbox.contains { $0.finish?.personId == 7 }, "finished")
check(w.outbox.first { $0.routine != nil }?.routine?.ended == t0 + 62_000, "and the routine ended with its time")

print("Watch: new plans")
w = fresh(plan(at: t0, active: "a"))
check(w.places[7]?.run.key == "a", "a routine started on the iPhone is here")
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.go(to: 1, for: 7, now: t0 + 2000)
w.take(plan(at: t0 + 500, active: "a"), login: "1:2", held: [], now: t0 + 3000)
check(w.places[7]?.index == 1, "an older plan doesn't move them back")
w.confirm(Set(w.outbox.map(\.receipt)))
check(w.outbox.isEmpty, "confirmed items are gone")
w.take(plan(at: t0 + 4000, active: "a"), login: "1:2", held: ["routine:a"], now: t0 + 4000)
check(w.places[7]?.index == 1, "nor does one written before the page took it")
let at = Int(t0 + 1000)
w.take(plan(at: t0 + 5000, active: "a", today: #"[{"weight":95,"reps":5,"seconds":null,"at":\#(at)}]"#, index: 1), login: "1:2", held: [], now: t0 + 5000)
check(w.today(7, 1).count == 1, "a set in both is counted once")
w.take(plan(at: t0 + 6000, active: "a", index: 0), login: "1:2", held: [], now: t0 + 6000)
check(w.places[7]?.index == 0 && w.places[7]?.logged == [0], "moved on the iPhone, moved here")
w.take(plan(at: t0 + 7000), login: "1:2", held: [], now: t0 + 7000)
check(w.training.isEmpty, "ended on the iPhone, ended here")
w = fresh(plan(at: t0, active: "a", resting: "\(Int(t0))"))
check(w.rest(7, now: t0 + 1000) != nil, "a rest from the iPhone runs here")
w.finish(7, now: t0 + 2000)
w.confirm(Set(w.outbox.map(\.receipt)))
w.take(plan(at: t0 + 3000, active: "a"), login: "1:2", held: [], now: t0 + 3000)
check(w.training.isEmpty, "a workout finished here doesn't come back")

print("Watch: other people, other sign-ins")
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: [7, 8], now: t0)
check(w.training.count == 2 && w.places[7]!.run.groupKey == w.places[8]!.run.groupKey && w.places[7]!.run.key != w.places[8]!.run.key, "started together, a run each")
w.select(8)
w.log(w.draft(8), for: 8, now: t0 + 1000)
check(w.sets.last?.personId == 8 && w.rest(8, now: t0 + 2000) == nil, "logged for Max, whose rest timer is off")
w.take(plan(at: t0 + 3000), login: "5:6", held: [], now: t0 + 3000)
check(w.sets.isEmpty && w.waiting == 1 && w.outbox.allSatisfy { $0.login == "1:2" }, "a new sign-in sees nothing; the old one's sets still wait")
let kept = try! JSONDecoder().decode(WatchWorkout.self, from: JSONEncoder().encode(w))
check(kept.waiting == 1 && kept.login == "5:6", "all of it survives a restart")

print("iPhone: the queue")
func item(_ key: String, _ at: Double = t0, undone: Bool = false, login: String = "1:2") -> WatchItem {
    WatchItem(key: key, rev: undone ? 1 : 0, login: login, set: WatchSet(
        key: key, personId: 7, exerciseId: 1, exerciseName: "Squat", unit: "lb", weight: 95, reps: 5,
        durationSeconds: nil, loggedAt: at, routineRun: nil, undone: undone))
}
let ok = Data(#"{"set":{"id":55},"session":{"id":9}}"#.utf8)
func shown(_ q: inout WatchQueue) -> [[String: Any]] { q.show(login: "1:2")["sets"] as! [[String: Any]] }

var q = WatchQueue()
check(q.receive(item("b", t0 + 1)) && q.receive(item("a")) && !q.receive(item("a")), "an item twice is one")
check(q.next(login: "1:2")?.key == "a" && q.next(login: "9:9") == nil, "oldest first, and only for its own sign-in")
check(shown(&q).first { $0["key"] as? String == "a" }?["savedId"] == nil, "an unsaved set has no id")
q.markSent("a")
let a = item("a").set!
check(q.answer("a", .save(a), status: nil, body: nil) == .tryLater && q.next(login: "1:2")?.key == "a", "no answer: again")
check(q.answer("a", .save(a), status: 503, body: nil) == .tryLater, "server busy: again")
check(q.answer("a", .save(a), status: 401, body: nil) == .signedOut, "signed out: stop")
_ = q.answer("a", .save(a), status: 200, body: ok)
check(q.next(login: "1:2")?.key == "b", "saved: on to the next")
check(shown(&q).contains { $0["savedId"] as? Int == 55 && $0["sessionId"] as? Int == 9 }, "the page hears its id")
_ = q.receive(item("a", undone: true))
check(q.next(login: "1:2")!.send == .delete(setId: 55), "undone after saving: deleted")
q.forget(["a"])
check(q.entries.count == 2, "the page can't forget an Undo it wasn't shown")
_ = q.answer("a", .delete(setId: 55), status: 404, body: nil)
_ = shown(&q)
q.forget(["a"])
check(q.entries.count == 1, "deleted, shown, forgotten")
_ = q.receive(item("b", t0 + 1, undone: true))
check(q.next(login: "1:2") == nil, "undone before it was sent: never sent")
_ = q.receive(item("c", undone: true))
check(q.next(login: "1:2")!.send == .save(item("c", undone: true).set!), "an Undo for a set the page took: found by its key, then deleted")
_ = q.receive(item("d"))
_ = q.answer("d", .save(item("d").set!), status: 400, body: nil)
check(!shown(&q).isEmpty && q.next(login: "1:2")?.key == "c", "refused: left for the page, and the rest go on")
_ = q.receive(WatchItem(key: "running", rev: 1, login: "1:2", running: WatchRunning(on: true, at: t0)))
check(q.running?.on == true && q.entries.count == 3, "running is a fact, not an entry")
q.prune(now: t0 + 40 * 86_400_000)
check(q.entries.isEmpty, "month-old ones go")

print("Words")
check(Say.weight(102.5) == "102.5" && Say.weight(100) == "100" && Say.weight(88.18) == "88.18" && Say.clock(64) == "1:04", "numbers")
check(Say.set(weight: 0, reps: 8, seconds: nil) == "BW × 8" && Say.set(weight: 25, reps: 0, seconds: 45) == "25 × 0:45", "sets")

print(failures == 0 ? "All passed." : "\(failures) failed.")
exit(failures == 0 ? 0 : 1)
