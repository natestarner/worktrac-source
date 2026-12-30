import Foundation

// The rules of the Watch and of the iPhone's queue, with no Apple device: `scripts/test-watch-rules.sh`.
// Runs on macOS and on Linux.
var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
    if !ok { failures += 1 }
    print(ok ? "  ok  \(what)" : "FAIL  \(what) (line \(line))")
}

let t0 = 1_798_113_600_000.0 // 2026-12-24T12:00Z
func plan(at: Double, active: String = "null", today: String = "[]", resting: String = "null", index: Int = 0,
          timed: String = "null", workout: String = "null", logged: String = "[]", wearer: String = "null") -> WatchPlan {
    let activeJson = active == "null" ? "null" : #"{"run":{"key":"\#(active)","routineId":\#(timed == "null" ? 3 : 4),"routineName":"Legs","startedAt":"2026-12-24T12:00:00.000Z","freshWorkout":true},"index":\#(index),"logged":\#(logged),"timed":\#(timed)}"#
    let json = #"""
    {"v":1,"at":\#(at),"unit":"lb","activePersonId":7,"wearer":\#(wearer),"exercises":[
      {"id":1,"name":"Squat","hold":false,"bodyweight":false,"aliases":[],"muscles":["Quads"]},
      {"id":2,"name":"Plank","hold":true,"bodyweight":true,"aliases":[],"muscles":["Abs"]},
      {"id":5,"name":"Lat Pulldown","hold":false,"bodyweight":false,"aliases":[],"muscles":["Back"]}],
     "people":[
      {"id":7,"name":"Sam","color":"#111111","weightStep":2.5,"secondsStep":5,"rest":true,"restTarget":90,"resting":\#(resting),"active":\#(activeJson),
       "workout":\#(workout),"lists":[{"title":"Recent","ids":[1,5]}],
       "numbers":{"1":{"last":[{"weight":95,"reps":5,"seconds":null,"at":null},{"weight":100,"reps":4,"seconds":null}],"today":\#(today),"then":5}},
       "routines":[{"id":3,"name":"Legs","lastDone":null,"nextIn":"Strong Start","programWorkoutId":41,"programWeek":5,"play":null,"steps":[
         {"stepId":11,"exerciseId":1,"name":"Squat","hold":false,"bodyweight":false,"target":null},
         {"stepId":12,"exerciseId":2,"name":"Plank","hold":true,"bodyweight":true,"target":"0:45"}]},
         {"id":4,"name":"Circuit","lastDone":null,"steps":[],"play":\#(circuit)}]},
      {"id":8,"name":"Max","color":"#222222","weightStep":5,"secondsStep":5,"rest":false,"restTarget":90,"resting":null,"active":null,
       "workout":null,"lists":[],"numbers":{},
       "routines":[{"id":3,"name":"Legs","lastDone":null,"play":null,"steps":[{"stepId":11,"exerciseId":1,"name":"Squat","hold":false,"bodyweight":false,"target":null}]}]}
    ]}
    """#
    return try! JSONDecoder().decode(WatchPlan.self, from: Data(json.utf8))
}
/// Push-ups until done, rest 20, a 30-second plank, and a bench press with no numbers.
let circuit = #"""
{"segments":[{"kind":"ready","step":0,"seconds":10},{"kind":"step","step":0,"seconds":null},{"kind":"rest","step":0,"seconds":20},
  {"kind":"step","step":1,"seconds":30},{"kind":"step","step":2,"seconds":null}],
 "steps":[{"stepId":21,"exerciseId":9,"name":"Push-up","round":1,"target":"15 reps","hold":false,"weight":0,"unit":"lb","reps":15,"seconds":null,"weightNotRecorded":false,"repsNotRecorded":false},
  {"stepId":22,"exerciseId":2,"name":"Plank","round":1,"target":null,"hold":true,"weight":0,"unit":"lb","reps":0,"seconds":30,"weightNotRecorded":false,"repsNotRecorded":false},
  {"stepId":23,"exerciseId":3,"name":"Bench","round":null,"target":null,"hold":false,"weight":0,"unit":"lb","reps":0,"seconds":null,"weightNotRecorded":true,"repsNotRecorded":true}]}
"""#
func fresh(_ p: WatchPlan) -> WatchWorkout {
    var w = WatchWorkout()
    w.take(p, login: "1:2", held: [], now: t0)
    return w
}

/// Every whole number inside, however deep, that a Watch with 32-bit Ints couldn't hold.
func tooBig(_ value: Any) -> [Int] {
    if let number = value as? Int { return Int32(exactly: number) == nil ? [number] : [] }
    return Mirror(reflecting: value).children.flatMap { tooBig($0.value) }
}

print("Watch: whole numbers fit the 32 bits of a Series 8 and older")
var small = fresh(plan(at: t0))
small.start(small.person!.routines[0], for: 7, now: t0 + 1000)
small.log(small.draft(7), for: 7, now: t0 + 2000)
small.undo(7)
small.log(small.draft(7), for: 7, now: t0 + 3000)
small.finish(7, now: t0 + 4000)
small.start(small.person!.routines[1], for: 7, now: t0 + 5000)
small.play(7, now: t0 + 16_000) { $0.done($1) }
small.setRecording(from: t0 + 500)
small.setRecording(from: t0 + 500, to: t0 + 3500, outcome: .saved)
check(tooBig(small).isEmpty, "in everything kept and sent \(tooBig(small))")
small.finishTimed(7, saving: true, now: t0 + 90_000)
check(tooBig(small).isEmpty, "and after a timed routine \(tooBig(small))")
check(tooBig(WatchItem(key: "a", rev: Int(t0), login: "")).count == 1, "and this check can see one that doesn't")

// Opened by the iPhone for a workout: the plan that says which lands a moment later (Nate, 2026-12-29: the list of
// routines showed first).
print("Watch: opened by the iPhone for a workout")
check(WatchWorkout.waitsForPlan(openedAt: t0, now: t0 + 700, training: false), "waits for the plan instead of showing the list of routines")
check(!WatchWorkout.waitsForPlan(openedAt: t0, now: t0 + 700, training: true), "shows the workout the moment it is here")
check(WatchWorkout.waitsForPlan(openedAt: t0, now: t0 + 4_900, training: false) && !WatchWorkout.waitsForPlan(openedAt: t0, now: t0 + 5_000, training: false), "for five seconds and no longer")
check(!WatchWorkout.waitsForPlan(openedAt: nil, now: t0, training: false), "never when they opened Huddle themselves")
check(!WatchWorkout.waitsForPlan(openedAt: t0 + 60_000, now: t0, training: false), "nor on a clock that went backwards")

print("Watch: a routine from start to finish")
var w = fresh(plan(at: t0))
check(w.person?.id == 7 && w.training.isEmpty, "opens on the person on the iPhone, nothing running")
check(w.person?.routines.map(\.nextIn) == ["Strong Start", nil], "knows which routine is next in their program, and an older iPhone's plan has none")
w.start(w.person!.routines[0], for: 7, now: t0 + 1000)
check(w.draft(7) == .init(weight: 95, reps: 5, seconds: 30) && w.setNumber(7) == 1, "first set from last time's first")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.draft(7).weight == 100 && w.setNumber(7) == 2, "second from last time's second")
check(w.rest(7, now: t0 + 32_000)?.elapsed(t0 + 32_000) == 30_000, "rest starts by itself")
check(w.rest(7, now: t0 + 93_000)!.isUp(t0 + 93_000), "and is up at the target")
check(w.rest(7, now: t0 + 700_000) == nil, "and is forgotten after ten minutes")
let logged = w.outbox.first { $0.set != nil }!
check(logged.set?.routineRun?.stepId == 11 && logged.login == "1:2" && w.waiting == 1, "the set carries its step and sign-in")
check(logged.set?.routineRun?.programWorkoutId == 41 && logged.set?.routineRun?.programWeek == 5, "and the program workout and week it was next as")
w.undo(7)
let undone = w.outbox.first { $0.set != nil }!
check(undone.key == logged.key && undone.rev > logged.rev && undone.set!.undone && w.waiting == 0, "Undo is the same item, newer")
check(w.rest(7, now: t0 + 3000) == nil && w.setNumber(7) == 1, "Undo takes the rest and the set back")
w.log(w.draft(7), for: 7, now: t0 + 4000)
check(w.nextIndex(7) == 1, "next is the plank")
w.go(to: 1, for: 7, now: t0 + 7000)
check(w.rest(7, now: t0 + 7500)?.startedAt == t0 + 4000, "and the rest goes on there, as on the iPhone")
w.log(.init(weight: 0, reps: 8, seconds: 45), for: 7, now: t0 + 8000)
check(w.sets.last!.durationSeconds == 45 && w.sets.last!.reps == 0, "a hold is seconds, never reps")
check(w.nextIndex(7) == nil, "nothing after the last step")
check(w.summary(7, now: t0 + 61_000) == .init(seconds: 60, sets: 2, exercises: 2), "the summary counts this workout")
w.finish(7, now: t0 + 62_000)
check(w.training.isEmpty && w.outbox.contains { $0.finish?.personId == 7 }, "finished")
check(w.outbox.first { $0.routine != nil }?.routine?.ended == t0 + 62_000, "and the routine ended with its time")

print("Watch: a target with sets")
func aimed(sets: String, active: String = "null", index: Int = 0) -> WatchPlan {
    let json = String(data: try! JSONEncoder().encode(plan(at: t0, active: active, index: index)), encoding: .utf8)!
    var tree = try! JSONSerialization.jsonObject(with: Data(json.utf8)) as! [String: Any]
    var people = tree["people"] as! [[String: Any]]
    var routines = people[0]["routines"] as! [[String: Any]]
    var steps = routines[0]["steps"] as! [[String: Any]]
    steps[0]["sets"] = 2
    steps[0]["aims"] = [["weight": 60, "reps": 12], ["reps": 10]]
    routines[0]["steps"] = steps
    people[0]["routines"] = routines
    if var now = people[0]["active"] as? [String: Any] {
        now["sets"] = try! JSONSerialization.jsonObject(with: Data(sets.utf8))
        people[0]["active"] = now
    }
    tree["people"] = people
    return try! JSONDecoder().decode(WatchPlan.self, from: JSONSerialization.data(withJSONObject: tree))
}
w = fresh(aimed(sets: "[]"))
w.start(w.person!.routines[0], for: 7, now: t0)
check(w.draft(7) == .init(weight: 60, reps: 12, seconds: 30), "the first set starts at its target, not last time")
w.log(w.draft(7), for: 7, now: t0 + 1000)
check(w.draft(7) == .init(weight: 100, reps: 10, seconds: 30), "a blank half comes from last time")
check(!w.isDone(7) && w.nextIndex(7) == 1, "one of two is not done, and Next still works")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.isDone(7), "two of two is")
// Nate, 2026-12-29 ("Yep"): an extra set past the targets opens at the last target, as the iPhone's does.
check(w.draft(7) == .init(weight: 100, reps: 10, seconds: 30), "a set past the targets opens at the last target, and its blank half still comes from last time")
w.undo(7)
check(!w.isDone(7) && w.draft(7).reps == 10, "Undo takes it back")
w = fresh(aimed(sets: #"[{"id":"optimistic-x","stepId":11},{"id":"optimistic-y","stepId":12}]"#, active: "a"))
check(w.draft(7).reps == 10, "a set logged on the iPhone counts, at its own step")
let key = w.sets.last?.key ?? { w.log(w.draft(7), for: 7, now: t0 + 1000); return w.sets.last!.key }()
w.take(aimed(sets: #"[{"id":"optimistic-x","stepId":11},{"id":"optimistic-\#(key)","stepId":11}]"#, active: "a"), login: "1:2", held: [], now: t0 + 2000)
check(w.isDone(7) && w.draft(7).reps == 10, "and one logged here that the iPhone has taken counts once")

w = fresh(aimed(sets: "[]"))
w.start(w.person!.routines[0], for: 7, now: t0)
check(w.setNumber(7) == 1 && w.goal(7) == 2 && w.rows(7)[0].of == 2 && !w.rows(7)[0].isDone, "set 1 of 2")
w.log(w.draft(7), for: 7, now: t0 + 1000)
check(w.setNumber(7) == 2 && w.rows(7)[0].sets == 1 && !w.rows(7)[0].isDone && !w.isAllDone(7), "1 of 2 isn’t the check")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.rows(7)[0].isDone && w.goal(7) == nil && w.setNumber(7) == 3, "2 of 2 is, and a third is just set 3")
w.go(to: 1, for: 7, now: t0 + 3000)
w.go(to: 0, for: 7, now: t0 + 4000)
w.undo(7)
w.swap(to: 5, for: 7, now: t0 + 5000)
check(w.setNumber(7) == 2 && w.goal(7) == 2 && w.rows(7)[0].sets == 1, "a set done before a swap still counts")
check(w.draft(7) == .init(weight: 0, reps: 10, seconds: 30, needsWeight: true), "with the reps planned, and its weight asked for: never the other exercise's")
w.log(w.draft(7), for: 7, now: t0 + 6000)
check(w.isDone(7) && w.rows(7)[0].isDone && w.nextIndex(7) == 1, "one of each is two of two")
check(w.today(7, 1).count == 1 && w.today(7, 5).count == 1 && w.sets.last?.routineRun?.stepId == 11, "each under its own name, at the same step")
w.swap(to: 1, for: 7, now: t0 + 7000)
check(w.step(7)?.name == "Squat" && w.isDone(7) && w.rows(7)[0].sets == 2, "and swapping back changes no count")
w = fresh(aimed(sets: #"[{"id":"70","stepId":11,"setId":70}]"#, active: "a"))
check(w.setNumber(7) == 2, "a set logged on the iPhone counts")
w.change(.init(weight: 1, reps: 1, seconds: nil, at: t0, id: 70), of: w.step(7)!, for: 7, to: nil, now: t0 + 1000)
check(w.setNumber(7) == 1, "until it is deleted here")

print("Watch: a superset")
/// Squat and plank around three times, then Lat Pulldown. `sets`: logged on the iPhone.
func superset(sets: String = "[]", active: String = "null", index: Int = 0) -> WatchPlan {
    var tree = try! JSONSerialization.jsonObject(with: JSONEncoder().encode(aimed(sets: sets, active: active, index: index))) as! [String: Any]
    var people = tree["people"] as! [[String: Any]], routines = people[0]["routines"] as! [[String: Any]]
    var steps = routines[0]["steps"] as! [[String: Any]]
    for i in 0...1 { (steps[i]["sets"], steps[i]["loop"]) = (3, 0) }
    steps.append(["stepId": 13, "exerciseId": 5, "name": "Lat Pulldown", "hold": false, "bodyweight": false])
    routines[0]["steps"] = steps
    people[0]["routines"] = routines
    tree["people"] = people
    return try! JSONDecoder().decode(WatchPlan.self, from: JSONSerialization.data(withJSONObject: tree))
}
w = fresh(superset())
w.start(w.person!.routines[0], for: 7, now: t0)
check(w.goal(7) == 3 && !w.isDone(7) && w.nextIndex(7) == 1, "its rounds are the sets to do")
for round in 1...3 {
    let at = t0 + Double(round) * 100_000
    w.log(w.draft(7), for: 7, now: at)
    check(w.isDone(7) && w.nextIndex(7) == 1 && w.rest(7, now: at + 1000) == nil, "round \(round): one set, on to the next, and no rest yet")
    check(w.sets.last!.noRest == true && w.outbox.last { $0.set != nil }!.set!.noRest == true, "which the iPhone hears")
    w.go(to: 1, for: 7, now: at + 2000)
    check(!w.isDone(7), "round \(round): nothing done here yet")
    w.log(w.draft(7), for: 7, now: at + 3000)
    check(w.isDone(7) && w.rest(7, now: at + 4000) != nil && w.sets.last!.noRest == nil, "round \(round): the last one starts the rest")
    check(w.nextIndex(7) == (round < 3 ? 0 : 2), round < 3 ? "and Next goes back to the first" : "and after the last round Next leaves it")
    if round < 3 {
        w.go(to: 0, for: 7, now: at + 5000)
        check(w.rest(7, now: at + 6000) != nil && !w.isDone(7), "where the rest goes on")
    }
}
w.go(to: 2, for: 7, now: t0 + 310_000)
check(w.rest(7, now: t0 + 311_000) != nil && w.nextIndex(7) == nil, "and so does the rest, when they leave it")

w = fresh(superset())
w.start(w.person!.routines[0], for: 7, now: t0)
w.go(to: 1, for: 7, now: t0 + 1000)
check(w.nextIndex(7) == 2 && !w.isDone(7), "with nothing logged, Next steps on through it")
w.go(to: 0, for: 7, now: t0 + 2000)
w.log(w.draft(7), for: 7, now: t0 + 3000)
w.log(w.draft(7), for: 7, now: t0 + 4000)
check(w.rest(7, now: t0 + 5000) != nil && w.nextIndex(7) == 1, "the same exercise again is a rest too")
w.go(to: 1, for: 7, now: t0 + 6000)
w.log(w.draft(7), for: 7, now: t0 + 7000)
check(!w.isDone(7) && w.nextIndex(7) == 0, "one behind has a set to catch up")
w.go(to: 0, for: 7, now: t0 + 8000)
w.go(to: 1, for: 7, now: t0 + 9000)
check(w.nextIndex(7) == 2, "once around with nothing logged, Next leaves it")
w.go(to: 0, for: 7, now: t0 + 10_000)
w.swap(to: 5, for: 7, now: t0 + 11_000)
w.log(w.draft(7), for: 7, now: t0 + 12_000)
check(w.nextIndex(7) == 1, "an exercise done instead is still in it")

w = fresh(superset(sets: #"[{"id":"1","stepId":11}]"#, active: "a"))
check(w.isDone(7) && w.nextIndex(7) == 1, "a set logged on the iPhone counts")
w.take(superset(sets: #"[{"id":"1","stepId":11},{"id":"2","stepId":12}]"#, active: "a", index: 1), login: "1:2", held: [], now: t0 + 1000)
check(w.isDone(7) && w.nextIndex(7) == 0, "moved on there too")
w.take(superset(sets: #"[{"id":"1","stepId":11},{"id":"2","stepId":12}]"#, active: "a", index: 0), login: "1:2", held: [], now: t0 + 2000)
check(!w.isDone(7) && w.nextIndex(7) == 1, "and round two starts with nothing done")

print("Watch: an exercise twice in a routine")
func twice() -> WatchPlan {
    var tree = try! JSONSerialization.jsonObject(with: JSONEncoder().encode(plan(at: t0))) as! [String: Any]
    var people = tree["people"] as! [[String: Any]], routines = people[0]["routines"] as! [[String: Any]]
    var steps = routines[0]["steps"] as! [[String: Any]]
    var again = steps[0]
    again["stepId"] = 13
    steps.append(again)
    routines[0]["steps"] = steps
    people[0]["routines"] = routines
    tree["people"] = people
    return try! JSONDecoder().decode(WatchPlan.self, from: JSONSerialization.data(withJSONObject: tree))
}
w = fresh(twice())
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
check(w.isDone(7) && w.rows(7).map(\.sets) == [1, 0, 0] && w.rows(7).map(\.isDone) == [true, false, false], "each place has its own sets, and half of last time’s")
w.go(to: 2, for: 7, now: t0 + 2000)
check(!w.isDone(7) && w.nextIndex(7) == nil && w.draft(7).weight == 100, "the second isn’t done yet, and goes on from last time")
w.log(w.draft(7), for: 7, now: t0 + 3000)
w.undo(7)
check(w.places[7]?.logged == [0], "Undo takes back only its own")
w.pick(1, for: 7, now: t0 + 4000)
check(w.places[7]?.index == 2, "picking it goes to the one still to do")

print("Watch: a warm-up in a routine, then the same exercise for real")
let warmupLast = #"[{"weight":45,"reps":10,"seconds":null,"warmup":true},{"weight":95,"reps":5,"seconds":null},{"weight":100,"reps":4,"seconds":null}]"#
func warming(today: String = "[]") -> WatchPlan {
    let json = #"""
    {"v":1,"at":\#(t0),"unit":"lb","activePersonId":7,"wearer":null,"exercises":[{"id":1,"name":"Squat","hold":false,"bodyweight":false,"aliases":[],"muscles":[]}],
     "people":[{"id":7,"name":"Sam","color":"#111111","weightStep":2.5,"secondsStep":5,"rest":true,"restTarget":90,"resting":null,"active":null,"workout":null,"lists":[],
       "numbers":{"1":{"last":\#(warmupLast),"today":\#(today),"then":null}},
       "routines":[{"id":3,"name":"Legs","lastDone":null,"play":null,"steps":[
         {"stepId":11,"exerciseId":1,"name":"Squat","hold":false,"bodyweight":false,"target":null,"warmup":true},
         {"stepId":12,"exerciseId":1,"name":"Squat","hold":false,"bodyweight":false,"target":null}]}]}]}
    """#
    return try! JSONDecoder().decode(WatchPlan.self, from: Data(json.utf8))
}
w = fresh(warming())
w.start(w.person!.routines[0], for: 7, now: t0 + 1000)
check(w.draft(7).weight == 45, "starts from last time's warm-up")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.sets.last?.warmup == true, "the set says it is one")
check(w.rows(7)[0].isDone && w.isDone(7), "and does the step")
w.go(to: 1, for: 7, now: t0 + 3000)
check(w.draft(7).weight == 95 && w.setNumber(7) == 1, "the first set after it is set 1, from last time's first")
w.log(w.draft(7), for: 7, now: t0 + 4000)
check(w.sets.last?.warmup == nil, "which is no warm-up")
let warmed = w.today(7, 1)
check(warmed.map { w.name(of: $0, 7, 1) } == ["Warm-up", "Set 1"], "each by its name")
check(w.summary(7, now: t0 + 5000).sets == 1, "one set in all")
w.take(warming(today: #"[{"weight":45,"reps":10,"seconds":null,"at":\#(t0 + 2000),"id":501}]"#), login: "1:2", held: [], now: t0 + 6000)
check(w.today(7, 1).map { $0.warmup == true } == [false, false], "the mark taken off on the iPhone comes off here")

print("Watch: whose workout it is")
w = fresh(plan(at: t0, active: "a"))
check(w.isForThisWatch && w.wearerIsTraining, "not told, every workout is the wearer’s")
w = fresh(plan(at: t0, active: "a", wearer: "8"))
check(w.person?.id == 8 && !w.isForThisWatch && !w.wearerIsTraining, "somebody else’s on the iPhone is left to the iPhone")
w.log(w.draft(7), for: 7, now: t0 + 1000)
check(w.isForThisWatch && !w.wearerIsTraining, "logged for them here, the Watch taps for their rest, and it stays out of the wearer’s Health")
w.start(w.person!.routines[0], for: 8, now: t0 + 2000)
check(w.wearerIsTraining, "until the wearer trains too")

print("Watch: new plans")
w = fresh(plan(at: t0, active: "a"))
check(w.places[7]?.run?.key == "a", "a routine started on the iPhone is here")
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
w.take(plan(at: t0 + 6000, active: "a", index: 0, logged: "[0]"), login: "1:2", held: [], now: t0 + 6000)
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
w.select(8)
w.start(w.person!.routines[0], for: 8, now: t0)
check(w.training.map(\.id) == [8] && w.places[8]!.run?.groupKey == nil, "started for the one person")
w.log(w.draft(8), for: 8, now: t0 + 1000)
check(w.sets.last?.personId == 8 && w.rest(8, now: t0 + 2000) == nil, "logged for Max, whose rest timer is off")
w.take(plan(at: t0 + 3000), login: "5:6", held: [], now: t0 + 3000)
check(w.sets.isEmpty && w.waiting == 1 && w.outbox.allSatisfy { $0.login == "1:2" }, "a new sign-in sees nothing; the old one's sets still wait")
let kept = try! JSONDecoder().decode(WatchWorkout.self, from: JSONEncoder().encode(w))
check(kept.waiting == 1 && kept.login == "5:6", "all of it survives a restart")

print("Watch: what a number box shows is what is saved")
// The web app's own is e2e/tests/number-boxes.spec.ts.
/// What was just sent, written the way the boxes write it.
func boxes(_ set: WatchSet) -> [String] { [Say.weight(set.weight), set.durationSeconds.map { Say.clock($0) } ?? "\(set.reps)"] }
func boxes(_ edit: WatchEdit) -> [String] { [Say.weight(edit.weight), edit.durationSeconds.map { Say.clock($0) } ?? "\(edit.reps)"] }
func boxes(_ draft: WatchWorkout.Draft, hold: Bool) -> [String] { [draft.shown(.weight), draft.shown(hold ? .seconds : .reps)] }
/// Last time's numbers as a history can hold them, for the first exercise (a lift) or the second (a hold).
func from(_ weight: Double, _ reps: Int, _ seconds: Int?, today: Bool = false) -> WatchPlan {
    var p = plan(at: t0)
    let fact = WatchPlan.SetFacts(weight: weight, reps: reps, seconds: seconds, at: today ? t0 - 60_000 : nil, id: today ? 70 : nil)
    var tree = try! JSONSerialization.jsonObject(with: JSONEncoder().encode(p)) as! [String: Any]
    var people = tree["people"] as! [[String: Any]]
    let set = try! JSONSerialization.jsonObject(with: JSONEncoder().encode(fact))
    people[0]["numbers"] = [seconds == nil ? "1" : "2": ["last": today ? [] : [set], "today": today ? [set] : []] as [String: Any]]
    tree["people"] = people
    p = try! JSONDecoder().decode(WatchPlan.self, from: JSONSerialization.data(withJSONObject: tree))
    return p
}
let starts: [(Double, Int, Int?)] = [
    (0, 0, nil), (95, 5, nil), (102.25, 8, nil), (33.333, 8, nil), (9999.99, 999, nil), (20_000, 2_000, nil), (-5, -1, nil),
    (0, 0, 0), (10.125, 0, 45), (0, 0, 3600)]
let turns = [0, 1, -1, 3, -200, 20_000]
var apart: [String] = []
for start in starts {
    let hold = start.2 != nil, second: WatchWorkout.Draft.Field = hold ? .seconds : .reps
    for up in turns {
        for along in turns {
            // The set to log next.
            w = fresh(from(start.0, start.1, start.2))
            w.start(w.person!.routines[0], for: 7, now: t0)
            if hold { w.go(to: 1, for: 7, now: t0) }
            var typed: WatchWorkout.Typed?
            for (field, clicks) in [(WatchWorkout.Draft.Field.weight, up), (second, along)] where clicks != 0 {
                typed = .init(spot: w.spot(7), draft: w.numbers(7, typed).turned(field, by: clicks, for: w.person!))
            }
            var shown = w.numbers(7, typed)
            w.log(shown, for: 7, now: t0 + 1000)
            if boxes(shown, hold: hold) != boxes(w.outbox.last { $0.set != nil }!.set!) { apart.append("log \(start) \(up) \(along)") }
            // One logged here, then changed.
            shown = WatchWorkout.Draft(w.today(7, hold ? 2 : 1)[0]).turned(.weight, by: up, for: w.person!).turned(second, by: along, for: w.person!)
            w.change(w.today(7, hold ? 2 : 1)[0], of: w.step(7)!, for: 7, to: shown, now: t0 + 2000)
            if boxes(shown, hold: hold) != boxes(w.outbox.last { $0.set != nil }!.set!) { apart.append("change \(start) \(up) \(along)") }
            // One logged on the iPhone, then changed here.
            w = fresh(from(start.0, start.1, start.2, today: true))
            w.start(w.person!.routines[0], for: 7, now: t0)
            if hold { w.go(to: 1, for: 7, now: t0) }
            shown = WatchWorkout.Draft(w.today(7, hold ? 2 : 1)[0]).turned(.weight, by: up, for: w.person!).turned(second, by: along, for: w.person!)
            w.change(w.today(7, hold ? 2 : 1)[0], of: w.step(7)!, for: 7, to: shown, now: t0 + 2000)
            if boxes(shown, hold: hold) != boxes(w.outbox.last { $0.edit != nil }!.edit!) { apart.append("edit \(start) \(up) \(along)") }
        }
    }
}
check(apart.isEmpty, "from every start, turned every way, logged or corrected \(apart.prefix(5))")
w = fresh(from(95, 5, nil))
w.start(w.person!.routines[0], for: 7, now: t0)
let mine = WatchWorkout.Typed(spot: w.spot(7), draft: w.draft(7).turned(.weight, by: 4, for: w.person!))
check(w.numbers(7, mine).weight == 105, "four clicks are four of their steps")
w.take(from(135, 3, nil), login: "1:2", held: [], now: t0 + 1000)
check(w.numbers(7, mine).weight == 105 && w.numbers(7, nil).weight == 135, "numbers they changed stay when the iPhone sends others")
w.go(to: 1, for: 7, now: t0 + 2000)
check(w.numbers(7, mine) == w.draft(7), "and never land on another exercise")

print("Watch: a set the iPhone sends back without its time")
// History's sets carry neither a time nor an id, so this is a set logged here once the page has only that.
let noTime = #"{"weight":95,"reps":5,"seconds":null,"at":null}"#
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.confirm(Set(w.outbox.map(\.receipt)))
w.take(plan(at: t0 + 2000, active: w.places[7]!.run!.key, today: "[\(noTime)]", logged: "[0]"), login: "1:2", held: [], now: t0 + 2000)
check(w.today(7, 1).count == 1 && w.setNumber(7) == 2, "is the one logged here, not a second")
check(w.draft(7).weight == 100, "so the next set starts from last time’s second")
w.expire(now: t0 + 60_000)
check(w.today(7, 1).first?.canChange == true, "and it can still be corrected here a minute later")
w.log(.init(weight: 95, reps: 5, seconds: 30), for: 7, now: t0 + 90_000)
check(w.today(7, 1).count == 2, "a second with the same numbers is a second")
w.confirm(Set(w.outbox.map(\.receipt)))
w.take(plan(at: t0 + 91_000, active: w.places[7]!.run!.key, today: "[\(noTime),\(noTime),\(noTime)]", logged: "[0]"), login: "1:2", held: [], now: t0 + 91_000)
check(w.today(7, 1).count == 3, "and a third, logged on the iPhone, is a third")
w.undo(7)
check(w.today(7, 1).count == 2, "one taken back here goes, before the iPhone has heard")

// Seen with its time while it was queued on the iPhone, then without: not one that was deleted there.
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.confirm(Set(w.outbox.map(\.receipt)))
let withTime = #"[{"weight":95,"reps":5,"seconds":null,"at":\#(Int(t0 + 1000))}]"#
w.take(plan(at: t0 + 2000, active: w.places[7]!.run!.key, today: withTime, logged: "[0]"), login: "1:2", held: [], now: t0 + 2000)
w.take(plan(at: t0 + 3000, active: w.places[7]!.run!.key, today: "[\(noTime)]", logged: "[0]"), login: "1:2", held: [], now: t0 + 3000)
check(w.today(7, 1).count == 1 && !w.hasGone, "one at every moment of its saving")
w.expire(now: t0 + 600_000)
check(w.today(7, 1).map(\.canChange) == [true], "and still theirs to correct")
w.change(w.today(7, 1)[0], of: w.step(7)!, for: 7, to: .init(weight: 97.5, reps: 5, seconds: 30), now: t0 + 601_000)
check(w.today(7, 1).map(\.weight) == [97.5], "corrected, the old numbers aren’t listed beside it")
w.change(w.today(7, 1)[0], of: w.step(7)!, for: 7, to: nil, now: t0 + 602_000)
check(w.today(7, 1).isEmpty, "deleted, nothing is left that looks like a second")

print("Watch: every set still waiting to sync says so, wherever it was logged")
func marks(_ w: WatchWorkout) -> [Bool] { w.today(7, 1).map { $0.waiting == true } }
let queuedThere = #"{"weight":95,"reps":5,"seconds":null,"at":\#(Int(t0 - 60_000)),"waiting":true}"#
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0)
w.take(plan(at: t0 + 600, active: w.places[7]!.run!.key, today: "[\(queuedThere)]"), login: "1:2", held: [], now: t0 + 600)
w.log(w.draft(7), for: 7, now: t0 + 1000)
let keyHere = w.today(7, 1)[1].key!
check(marks(w) == [true, true], "one logged on the iPhone and one here")
check(w.today(7, 1).map(\.canChange) == [false, true], "only the one logged here can be corrected yet")
w.confirm(Set(w.outbox.map(\.receipt)))
let planThen = w.plan
w.take(planThen, login: "1:2", held: [keyHere], unsaved: [keyHere], now: t0 + 1100)
check(marks(w) == [true, true], "stored on the iPhone is not saved")
let heldBack = try! JSONDecoder().decode(WatchWorkout.self, from: JSONEncoder().encode(w))
check(marks(heldBack) == [true, true], "and that lasts through a restart of the Watch app")
w.take(planThen, login: "1:2", held: [keyHere], unsaved: [], now: t0 + 1200)
check(marks(w) == [true, false], "saved with the iPhone locked, its mark goes, though the page hasn’t run")
let takenOver = #"{"weight":95,"reps":5,"seconds":null,"at":\#(Int(t0 + 1000)),"waiting":true}"#
w.take(plan(at: t0 + 2000, active: w.places[7]!.run!.key, today: "[\(queuedThere),\(takenOver)]"), login: "1:2", held: [], now: t0 + 2000)
check(marks(w) == [true, true], "in the page’s own queue, it waits like the other")
func saved(_ id: Int, _ at: Double) -> String { #"{"weight":95,"reps":5,"seconds":null,"at":\#(Int(at)),"id":\#(id)}"# }
w.take(plan(at: t0 + 3000, active: w.places[7]!.run!.key, today: "[\(saved(70, t0 - 60_000)),\(saved(71, t0 + 1000))]"), login: "1:2", held: [], now: t0 + 3000)
check(marks(w) == [false, false] && w.today(7, 1).allSatisfy(\.canChange), "synced, neither does")
w.change(w.today(7, 1)[0], of: w.step(7)!, for: 7, to: .init(weight: 100, reps: 5, seconds: 30), now: t0 + 4000)
check(marks(w) == [true, false], "a correction waits too")

// The same routine again, the workout before it ended here and the iPhone's plan still from before that.
w = fresh(plan(at: t0, today: "[\(noTime)]", workout: #"{"startedAt":\#(t0 - 600_000),"at":\#(t0 - 60_000),"exerciseId":1}"#))
w.finish(7, now: t0 + 1000)
w.start(w.person!.routines[0], for: 7, now: t0 + 2000)
check(w.today(7, 1).isEmpty && w.setNumber(7) == 1, "one from a workout that ended isn’t in the next")
w.take(plan(at: t0 + 3000, active: w.places[7]!.run!.key, today: "[\(noTime)]", workout: #"{"startedAt":\#(t0 + 2500),"at":\#(t0 + 2500),"exerciseId":1}"#), login: "1:2", held: [], now: t0 + 3000)
check(w.today(7, 1).count == 1, "one in the new one is")

let storedApart = try! JSONEncoder().encode(w.withoutPlan)
var back = try! JSONDecoder().decode(WatchWorkout.self, from: storedApart)
back.restore(w.plan!)
check(storedApart.count < 5000 && back.today(7, 1) == w.today(7, 1) && back.places.count == w.places.count, "stored storedApart from its plan, it comes back whole")

print("Watch: typing a number")
func pad(_ field: WatchWorkout.Draft.Field, _ keys: String, from: WatchWorkout.Draft = .init(weight: 37.5, reps: 12, seconds: 45)) -> WatchWorkout.Pad {
    var pad = WatchWorkout.Pad(field, from: from)
    for key in keys { if key == "<" { pad.delete() } else { pad.press(key) } }
    return pad
}
check(pad(.weight, "").shown == "37.5" && pad(.weight, "").isEmpty && pad(.weight, "").draft == .init(weight: 37.5, reps: 12, seconds: 45), "nothing typed keeps the number")
check(pad(.weight, "37").draft == .init(weight: 37, reps: 12, seconds: 45), "37, and the reps stay")
check(pad(.weight, "37<<").draft?.weight == 37.5 && pad(.weight, "37<<<").isEmpty, "all of it deleted, the one from before is back")
check(pad(.weight, "<").shown == "37." && pad(.weight, "<<").draft?.weight == 37, "Delete first takes from the number that was there")
check(pad(.weight, "0").draft?.weight == 0 && pad(.weight, "007").shown == "7" && pad(.reps, "0").draft?.reps == 0, "0 is a number, not in front of one")
check(pad(.weight, "..5").shown == "0.5" && pad(.weight, "2.2.5").draft?.weight == 2.25 && pad(.weight, "12.").draft?.weight == 12, "one point")
check(pad(.weight, "22.6796").draft?.weight == 22.67 && pad(.weight, "99999.999").draft?.weight == 9999.99, "two decimals, and no more than Huddle can keep")
check(pad(.reps, "1.5").draft?.reps == 15 && pad(.reps, "12345").draft?.reps == 123, "reps are whole")
check(pad(.seconds, "").shown == "0:45" && pad(.seconds, "33").shown == "0:33" && pad(.seconds, "130").draft?.seconds == 90, "a time fills from the right")
check(pad(.seconds, "175").shown == "1:75" && pad(.seconds, "175").means == "2:15" && pad(.seconds, "175").draft?.seconds == 135 && pad(.seconds, "130").means == nil, "1:75 says it is 2:15")
check(pad(.seconds, "0").draft == nil && pad(.seconds, "000").draft == nil && pad(.seconds, "0<").draft?.seconds == 45, "a hold of no time can’t be done")
check(pad(.seconds, "999999").draft?.seconds == 9 * 3600 + 99 * 60 + 99 && pad(.seconds, "<", from: .init(weight: 0, reps: 0, seconds: 3725)).shown == "10:20", "an hour and more")
for typed in ["37", "0.5", "12.25", "9999.99", "8", "53", "100.1", "22.67"] {
    w = fresh(plan(at: t0))
    w.start(w.person!.routines[0], for: 7, now: t0)
    let own = WatchWorkout.Typed(spot: w.spot(7), draft: pad(.weight, typed, from: w.draft(7)).draft!)
    w.log(w.numbers(7, own), for: 7, now: t0 + 1000)
    let sent = w.outbox.last { $0.set != nil }!.set!
    check(Say.weight(sent.weight) == typed && w.draft(7).seconds == 30, "\(typed) typed is \(typed) saved")
}

print("Watch: correcting a set")
let three = #"[{"weight":80,"reps":9,"seconds":null,"at":\#(Int(t0 - 90_000)),"id":70},{"weight":85,"reps":9,"seconds":null,"at":\#(Int(t0 - 60_000)),"id":71}]"#
w = fresh(plan(at: t0, today: three))
let open = w.today(7, 1)[1]
w.take(plan(at: t0 + 1000, today: #"[{"weight":85,"reps":9,"seconds":null,"at":\#(Int(t0 - 60_000)),"id":71}]"#), login: "1:2", held: [], now: t0 + 1000)
check(w.find(open, 7, 1)?.id == 71, "the set they opened is still the one, with one before it deleted on the iPhone")
w.take(plan(at: t0 + 2000), login: "1:2", held: [], now: t0 + 2000)
check(w.find(open, 7, 1) == nil, "and none, once it is deleted too")
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
let squat = w.step(7)!
w.change(w.today(7, 1)[0], of: squat, for: 7, to: .init(weight: 97.5, reps: 6, seconds: 30), now: t0 + 2000)
check(w.today(7, 1).map(\.weight) == [97.5] && w.outbox.last!.set!.reps == 6 && w.outbox.last!.rev == 1, "one logged here is the same item, newer")
w.undo(7)
let taken = w.outbox.last { $0.set != nil }!
check(taken.rev == 2 && taken.set!.undone && w.today(7, 1).isEmpty, "and Undo is newer still")
check(w.places[7]?.logged == [] && w.outbox.last?.routine?.loggedSteps == [], "with its only set gone, the exercise isn’t done")
w.log(w.draft(7), for: 7, now: t0 + 3000)
w.confirm(Set(w.outbox.map(\.receipt)))
let changed = #"[{"weight":90,"reps":5,"seconds":null,"at":\#(Int(t0 + 3000)),"id":71},{"weight":80,"reps":9,"seconds":null,"at":\#(Int(t0 - 60_000)),"id":70}]"#
w.take(plan(at: t0 + 4000, today: changed), login: "1:2", held: [], now: t0 + 4000)
check(w.today(7, 1).map(\.weight) == [80, 90], "one corrected on the iPhone is corrected here")
w.change(w.today(7, 1)[0], of: squat, for: 7, to: .init(weight: 85, reps: 9, seconds: 30), now: t0 + 5000)
check(w.today(7, 1).map(\.weight) == [85, 90] && w.outbox.last!.edit?.setId == 70, "one logged on the iPhone goes by its id")
w.change(w.today(7, 1)[0], of: squat, for: 7, to: nil, now: t0 + 6000)
check(w.today(7, 1).map(\.weight) == [90] && w.outbox.last!.edit!.deleted && w.outbox.last!.rev == 2 && w.outbox.count == 1, "and can be deleted")
w.take(plan(at: t0 + 7000, today: changed), login: "1:2", held: [], now: t0 + 7000)
check(w.today(7, 1).map(\.weight) == [90], "and stays so while the iPhone catches up")
check(tooBig(w).isEmpty, "and all of it fits in 32 bits")

// Corrected here and then on the iPhone: the last one stands.
func both(_ mine: Int, _ theirs: Int, at: Double) -> WatchPlan {
    plan(at: at, today: #"[{"weight":\#(mine),"reps":5,"seconds":null,"at":\#(Int(t0 + 6000)),"id":72},{"weight":\#(theirs),"reps":9,"seconds":null,"at":\#(Int(t0 - 60_000)),"id":70}]"#)
}
w = fresh(both(95, 80, at: t0))
w = fresh(plan(at: t0, today: #"[{"weight":80,"reps":9,"seconds":null,"at":\#(Int(t0 - 60_000)),"id":70}]"#))
w.pick(1, for: 7, now: t0 + 5000)
w.log(.init(weight: 95, reps: 5, seconds: 30), for: 7, now: t0 + 6000)
w.change(w.today(7, 1)[0], of: squat, for: 7, to: .init(weight: 85, reps: 9, seconds: 30), now: t0 + 7000)
w.change(w.today(7, 1)[1], of: squat, for: 7, to: .init(weight: 100, reps: 5, seconds: 30), now: t0 + 7000)
w.confirm(Set(w.outbox.map(\.receipt)))
w.take(both(95, 80, at: t0 + 8000), login: "1:2", held: [], now: t0 + 8000)
check(w.today(7, 1).map(\.weight) == [85, 100], "the iPhone's list from before the correction changes nothing")
w.take(both(100, 85, at: t0 + 9000), login: "1:2", held: [], now: t0 + 9000)
w.take(both(105, 90, at: t0 + 10_000), login: "1:2", held: [], now: t0 + 10_000)
check(w.today(7, 1).map(\.weight) == [90, 105], "one corrected there since does")
w.take(both(95, 80, at: t0 + 11_000), login: "1:2", held: [], now: t0 + 11_000)
check(w.today(7, 1).map(\.weight) == [80, 95], "back to the first numbers too")

w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.confirm(Set(w.outbox.map(\.receipt)))
let here = #"[{"weight":95,"reps":5,"seconds":null,"at":\#(Int(t0 + 1000)),"id":72}]"#
let running = w.places[7]!.run!.key
w.take(plan(at: t0 + 2000, active: running, logged: "[0]"), login: "1:2", held: [], now: t0 + 2000)
w.expire(now: t0 + 60_000)
check(w.today(7, 1).count == 1, "a set the iPhone hasn’t shown yet stays")
w.take(plan(at: t0 + 61_000, active: running, today: here, logged: "[0]"), login: "1:2", held: [], now: t0 + 61_000)
w.take(plan(at: t0 + 62_000, active: running), login: "1:2", held: [], now: t0 + 62_000)
check(w.today(7, 1).count == 1 && w.hasGone, "one it loses for a moment stays too")
w.expire(now: t0 + 73_000)
check(w.today(7, 1).isEmpty && w.setNumber(7) == 1 && w.places[7]?.logged == [], "one deleted on the iPhone goes, and its exercise isn’t done")

print("Watch: another exercise for today")
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0)
w.swap(to: 5, for: 7, now: t0 + 1000)
check(w.step(7)?.name == "Lat Pulldown" && w.rows(7).map(\.exerciseId) == [5, 2] && w.places[7]?.index == 0, "it takes the step's place")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.places[7]?.logged == [0] && w.sets.last?.exerciseId == 5 && w.sets.last?.routineRun?.stepId == 11 && w.nextIndex(7) == 1, "counts as the step, under its own name")
check(w.rows(7)[0].isDone && w.rows(7)[0].sets == 1 && !w.isAllDone(7), "and shows as done")
w.pick(5, for: 7, now: t0 + 3000)
check(w.places[7]?.exercise == nil && w.places[7]?.index == 0, "picking it again is that step")
w.swap(to: 1, for: 7, now: t0 + 4000)
check(w.step(7)?.exerciseId == 1 && w.outbox.last?.routine?.swaps == [WatchSwap(index: 0, from: 1, exerciseId: 1, exerciseName: "Squat", hold: false, at: t0 + 4000)],
      "and swapping back is the routine's own, which the iPhone hears too")
check(w.undoableNow(7, now: t0 + 5000) == nil, "Undo is offered only for the exercise on screen")

/// As the page writes the routine: `doing` at the first step, which can be a squat or a pulldown.
func choices(at: Double, doing: Int, index: Int = 0, swaps: String = "true", active: String = "a") -> WatchPlan {
    var tree = try! JSONSerialization.jsonObject(with: JSONEncoder().encode(aimed(sets: "[]", active: active, index: index))) as! [String: Any]
    var people = tree["people"] as! [[String: Any]], routines = people[0]["routines"] as! [[String: Any]]
    var steps = routines[0]["steps"] as! [[String: Any]]
    steps[0]["exerciseId"] = doing
    steps[0]["name"] = doing == 1 ? "Squat" : "Lat Pulldown"
    steps[0]["others"] = [["exerciseId": doing == 1 ? 5 : 1, "sets": 3, "aims": [["weight": 70, "reps": 9]]]]
    routines[0]["steps"] = steps
    people[0]["routines"] = routines
    if var now = people[0]["active"] as? [String: Any] {
        now["swaps"] = swaps == "true" ? true : nil
        people[0]["active"] = now
    }
    (tree["people"], tree["at"]) = (people, at)
    return try! JSONDecoder().decode(WatchPlan.self, from: JSONSerialization.data(withJSONObject: tree))
}
w = fresh(choices(at: t0, doing: 1))
check(w.options(7).map(\.id) == [5] && !w.alternatives(7).contains { $0.id == 5 }, "the routine's other choices are offered, once")
w.swap(to: 5, for: 7, now: t0 + 1000)
check(w.outbox.last?.routine?.swaps == [WatchSwap(index: 0, from: 1, exerciseId: 5, exerciseName: "Lat Pulldown", hold: false, at: t0 + 1000)], "the iPhone hears of a swap")
check(w.goal(7) == 3 && w.draft(7) == .init(weight: 70, reps: 9, seconds: 30) && w.options(7).map(\.id) == [1], "with their own target for it, and the way back first")
let sent = Set(w.outbox.map(\.key))
w.confirm(Set(w.outbox.map(\.receipt)))
w.take(choices(at: t0 + 2000, doing: 1), login: "1:2", held: sent, now: t0 + 2000)
check(w.step(7)?.exerciseId == 5, "it stays while the iPhone's page has yet to take it")
w.take(choices(at: t0 + 3000, doing: 5), login: "1:2", held: [], now: t0 + 3000)
check(w.step(7)?.exerciseId == 5 && w.places[7]?.swaps == nil, "and then the iPhone's routine has it")
w.take(choices(at: t0 + 4000, doing: 1), login: "1:2", held: [], now: t0 + 4000)
check(w.step(7)?.exerciseId == 1, "so one made there since is followed")
w.swap(to: 5, for: 7, now: t0 + 5000)
w.confirm(Set(w.outbox.map(\.receipt)))
w.take(choices(at: t0 + 6000, doing: 1, swaps: "null"), login: "1:2", held: [], now: t0 + 6000)
check(w.step(7)?.exerciseId == 5, "an older iPhone app doesn't undo it")
w = fresh(choices(at: t0, doing: 1))
w.log(w.draft(7), for: 7, now: t0 + 1000)
check(w.outbox.last?.routine?.movedAt == t0, "where they are is as old as the iPhone's word for it")
w.go(to: 1, for: 7, now: t0 + 2000)
w.log(w.draft(7), for: 7, now: t0 + 9000)
check(w.outbox.last?.routine?.movedAt == t0 + 2000, "or as their last move here, whatever was logged since")

w = fresh(choices(at: t0, doing: 1, active: "null"))
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.swap(to: 5, for: 7, now: t0 + 2000)
w.pick(1, for: 7, now: t0 + 3000)
check(w.places[7]?.exercise == 1 && w.rows(7).contains { $0.index == 0 && $0.exerciseId == 5 }, "looking at the first one again swaps nothing")
w.log(w.draft(7), for: 7, now: t0 + 4000)
check(w.step(7)?.exerciseId == 1 && w.sets.last?.routineRun?.stepId == 11 && w.rows(7)[0].sets == 2 && w.outbox.contains { $0.routine?.swaps?.first?.exerciseId == 1 },
      "a set of it does, and counts at the step")

// Nate, 2026-12-29 ("Yep"): a first-ever exercise on the Watch leaves the weight blank and asks, like the iPhone.
// It used to open at 0, and "BW × 8" was one tap from being saved for a lat pulldown.
print("Watch: an exercise never done before")
w = fresh(plan(at: t0))
w.pick(5, for: 7, now: t0 + 1000)
var first = w.draft(7)
check(first.needsWeight && first.shown(.weight) == "–" && first.reps == 8, "no weight is offered: it is asked for, and reps still start at 8")
check(w.numbers(7, nil).needsWeight, "so Log set has nothing to log yet")
check(first.said(hold: false) == "– × 8" && WatchWorkout.Draft(weight: 0, reps: 8, seconds: 30).said(hold: false) == "BW × 8", "and the dimmed screen never says BW for it")
check(first.turned(.reps, by: 2, for: w.person!).needsWeight && first.turned(.reps, by: 2, for: w.person!).reps == 10, "setting the reps first still leaves the weight to give")
check(!first.turned(.weight, by: 4, for: w.person!).needsWeight && first.turned(.weight, by: 4, for: w.person!).weight == 10, "the crown gives one, from 0")
check(!first.turned(.weight, by: -1, for: w.person!).needsWeight && first.turned(.weight, by: -1, for: w.person!).weight == 0, "and a 0 turned to is a weight: bodyweight")
var asked = WatchWorkout.Pad(.weight, from: first)
check(asked.shown == "–" && asked.draft?.needsWeight == true, "the number pad opens on no number, and Done with nothing typed changes nothing")
asked.press("0")
check(asked.draft == .init(weight: 0, reps: 8, seconds: 30), "a typed 0 counts")
var repsFirst = WatchWorkout.Pad(.reps, from: first)
repsFirst.press("6")
check(repsFirst.draft == .init(weight: 0, reps: 6, seconds: 30, needsWeight: true), "typed reps leave the weight to give")
w.pick(2, for: 7, now: t0 + 2000)
check(!w.draft(7).needsWeight, "a hold, or a bodyweight move, asks for none")
w.pick(1, for: 7, now: t0 + 3000)
check(!w.draft(7).needsWeight && w.draft(7).weight == 95, "and one done before starts from last time, as it did")
first = try! JSONDecoder().decode(WatchWorkout.Draft.self, from: Data(#"{"weight":50,"reps":5,"seconds":30}"#.utf8))
check(!first.needsWeight && first.weight == 50, "numbers stored by the app before this one still open")

// Today's sets of a timed routine's round: what wasn't recorded is left out, as on the iPhone (formatSet.js). The
// list said "BW × 0".
print("Watch: a set with a number that wasn't recorded")
func facts(_ json: String) -> WatchPlan.SetFacts { try! JSONDecoder().decode(WatchPlan.SetFacts.self, from: Data(json.utf8)) }
check(Say.set(facts(#"{"weight":0,"reps":0,"seconds":null,"noWeight":true,"noReps":true,"took":40}"#), unit: "lb") == "0:40", "only the time it took")
check(Say.set(facts(#"{"weight":35,"reps":0,"seconds":null,"noReps":true,"took":40}"#), unit: "lb") == "35 lb · 0:40", "the weight and the time")
check(Say.set(facts(#"{"weight":0,"reps":12,"seconds":null,"noWeight":true,"took":40}"#), unit: "kg") == "12 reps · 0:40", "the reps and the time, and no BW for a weight nobody knows")
check(Say.set(facts(#"{"weight":0,"reps":1,"seconds":null,"noWeight":true}"#), unit: "lb") == "1 rep", "one rep is one rep")
check(Say.set(facts(#"{"weight":0,"reps":0,"seconds":null,"noWeight":true,"noReps":true}"#), unit: "lb") == "–", "nothing at all is a dash, never BW × 0")
check(Say.set(facts(#"{"weight":95,"reps":5,"seconds":null}"#), unit: "lb") == "95 × 5" && Say.set(facts(#"{"weight":0,"reps":12,"seconds":null}"#), unit: "lb") == "BW × 12"
    && Say.set(facts(#"{"weight":0,"reps":0,"seconds":45}"#), unit: "lb") == "0:45", "every other set reads as it did, and so does all of an older iPhone app's plan")
// And such a set is never what the next one starts from: each number from today's latest set that has it.
func neverDone(today: String) -> WatchWorkout {
    let json = String(data: try! JSONEncoder().encode(plan(at: t0, today: today)), encoding: .utf8)!
    var tree = try! JSONSerialization.jsonObject(with: Data(json.utf8)) as! [String: Any]
    var people = tree["people"] as! [[String: Any]]
    var numbers = people[0]["numbers"] as! [String: [String: Any]]
    numbers["1"]!["last"] = [[String: Any]]()
    people[0]["numbers"] = numbers
    tree["people"] = people
    var workout = fresh(try! JSONDecoder().decode(WatchPlan.self, from: JSONSerialization.data(withJSONObject: tree)))
    workout.pick(1, for: 7, now: t0 + 60_000)
    return workout
}
w = neverDone(today: #"[{"weight":95,"reps":5,"seconds":null,"at":\#(t0 + 1000)},{"weight":0,"reps":0,"seconds":null,"at":\#(t0 + 2000),"noWeight":true,"noReps":true,"took":40}]"#)
check(w.draft(7) == .init(weight: 95, reps: 5, seconds: 30), "the next set starts from today's latest set that has numbers")
w = neverDone(today: #"[{"weight":0,"reps":12,"seconds":null,"at":\#(t0 + 1000),"noWeight":true,"took":40}]"#)
check(w.draft(7) == .init(weight: 0, reps: 12, seconds: 30, needsWeight: true), "its reps if those were recorded, and the weight is asked for")
w = neverDone(today: #"[{"weight":0,"reps":0,"seconds":null,"at":\#(t0 + 1000),"noWeight":true,"noReps":true,"took":40}]"#)
check(w.draft(7) == .init(weight: 0, reps: 8, seconds: 30, needsWeight: true), "with none recorded, reps are 8 and the weight is asked for")
w = neverDone(today: #"[{"weight":0,"reps":0,"seconds":null,"at":\#(t0 + 1000)}]"#)
check(w.draft(7) == .init(weight: 0, reps: 0, seconds: 30), "an older iPhone app marks none, and the set starts as it did")

print("Watch: no routine")
w = fresh(plan(at: t0))
w.pick(1, for: 7, now: t0 + 1000)
check(w.step(7)?.name == "Squat" && w.draft(7).weight == 95 && w.outbox.isEmpty, "any exercise, with last time's numbers, and nothing to tell yet")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.sets.last?.routineRun == nil && w.outbox.count == 1, "its set belongs to no routine")
check(!w.isDone(7) && w.nextIndex(7) == nil, "and nothing says what is next: that is theirs to pick")
w.log(w.draft(7), for: 7, now: t0 + 3000)
check(w.isDone(7), "as many sets as last time is done")
w.pick(5, for: 7, now: t0 + 4000)
check(w.rest(7, now: t0 + 4500) != nil && w.step(7)?.exerciseId == 5, "moving on keeps the rest")
w.start(w.person!.routines[0], for: 7, now: t0 + 4600)
check(w.rest(7, now: t0 + 4700) == nil, "a routine starts with none")
w = fresh(plan(at: t0))
w.pick(1, for: 7, now: t0 + 1000)
w.log(w.draft(7), for: 7, now: t0 + 2000)
w.log(w.draft(7), for: 7, now: t0 + 3000)
w.pick(5, for: 7, now: t0 + 4000)
w.take(plan(at: t0 + 3500), login: "1:2", held: [], now: t0 + 5000)
check(w.step(7)?.exerciseId == 5, "a plan that knows nothing of it leaves it alone")
w.log(w.draft(7), for: 7, now: t0 + 6000)
check(w.doneToday(7).map(\.exerciseId) == [5, 1] && w.summary(7, now: t0 + 61_000) == .init(seconds: 60, sets: 3, exercises: 2), "all of it counts")
w.confirm(Set(w.outbox.map(\.receipt)))
let onPhone = #"{"startedAt":\#(Int(t0 + 2000)),"at":\#(Int(t0 + 6000)),"exerciseId":5}"#
w.pick(2, for: 7, now: t0 + 7000)
w.take(plan(at: t0 + 8000, workout: onPhone), login: "1:2", held: [], now: t0 + 8000)
check(w.step(7)?.exerciseId == 2, "the iPhone catching up doesn't pull them back")
w.take(plan(at: t0 + 9000), login: "1:2", held: [], now: t0 + 9000)
check(w.training.isEmpty, "ended on the iPhone, ended here")
w = fresh(plan(at: t0 + 7000, workout: onPhone))
check(w.step(7)?.exerciseId == 5 && w.setNumber(7) == 1, "started on the iPhone, here at the same exercise")
w.finish(7, now: t0 + 9000)
check(w.outbox.map { $0.finish?.personId } == [7], "finishing it ends the workout, and no routine")
w.take(plan(at: t0 + 10_000, workout: onPhone), login: "1:2", held: [], now: t0 + 10_000)
check(w.training.isEmpty, "and it stays finished")
w = fresh(plan(at: t0, workout: #"{"startedAt":1,"at":1,"exerciseId":5}"#))
check(w.training.isEmpty, "one left open days ago isn't one")

print("Watch: another exercise during a routine")
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0)
w.pick(5, for: 7, now: t0 + 1000)
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.sets.last?.routineRun?.key == w.places[7]?.run?.key && w.sets.last?.routineRun?.stepId == nil && w.places[7]?.logged == [], "in the routine, at none of its steps")
check(w.nextIndex(7) == 0, "next is back where they were")
w.go(to: 0, for: 7, now: t0 + 3000)
check(w.step(7)?.exerciseId == 1, "and goes there")
w.pick(2, for: 7, now: t0 + 4000)
check(w.places[7]?.index == 1 && w.places[7]?.exercise == nil, "one the routine has is its own step")
w.expire(now: t0 + 4 * 3_600_000)
check(w.training.isEmpty, "a workout nobody finished is let go")

print("Watch: a timed routine")
w = fresh(plan(at: t0))
w.start(w.person!.routines[1], for: 7, now: t0, timeZone: "America/New_York")
func timed(_ now: Double) -> TimedRun { w.places[7]!.timed!.at(now) }
check(w.training.count == 1 && w.step(7) == nil && timed(t0 + 4000).remaining(t0 + 4000) == 6000, "counts them in")
check(w.places[7]!.timed!.changes(after: t0 + 1000) == [t0 + 10_000], "and taps the wrist when it starts, then waits")
check(timed(t0 + 25_000).waits && timed(t0 + 25_000).elapsed(t0 + 25_000) == 15_000, "a step with no clock counts up")
w.play(7, now: t0 + 40_000) { $0.done($1) }
check(w.outbox.last?.routine?.timed?.seg == 2 && w.outbox.count == 1, "the iPhone hears where it is")
check(w.places[7]!.timed!.changes(after: t0 + 41_000) == [t0 + 60_000, t0 + 90_000], "rest, then the plank, each on time")
check(timed(t0 + 95_000).step.name == "Bench" && timed(t0 + 95_000).stepsDone == 2, "both run out by themselves")
check(w.plays("step", personId: 7) && w.plays("rest", personId: 7), "the iPhone's alerts for it stay off the Watch playing it")
check(!w.plays("step", personId: 8) && !w.plays("step", personId: nil) && !w.plays("reminder", personId: 7) && !w.plays(nil, personId: 7), "but not someone else's, a group's or any other")
w.play(7, now: t0 + 65_000) { $0.togglePause($1) }
check(timed(t0 + 500_000).remaining(t0 + 500_000) == 25_000, "paused, it stands still")
w.play(7, now: t0 + 75_000) { $0.togglePause($1) }
w.play(7, now: t0 + 76_000) { $0.addTime($1) }
check(timed(t0 + 76_000).remaining(t0 + 76_000) == 54_000, "and carries on, with 30 more seconds")
w.play(7, now: t0 + 77_000) { $0.skip($1) }
check(timed(t0 + 77_000).stepsDone == 1 && timed(t0 + 77_000).step.name == "Bench", "skipping a countdown isn't doing it")
w.play(7, now: t0 + 78_000) { $0.back($1) }
check(timed(t0 + 78_000).step.name == "Plank", "Back at once is the step before")
w.play(7, now: t0 + 120_000) { $0.done($1) } // the plank ran out at 108
check(timed(t0 + 120_000).isOver && timed(t0 + 120_000).worked(t0 + 200_000) == 110_000, "finished, and the pause isn't counted")
w.finishTimed(7, saving: true, now: t0 + 130_000)
let saved = w.outbox.compactMap(\.set)
check(saved.map(\.reps) == [15, 0, 0] && saved.map(\.durationSeconds) == [nil, 30, nil] && saved.map(\.elapsedSeconds) == [30, nil, 12], "saved as the review saves it")
check(saved[1].clockTimed == true && saved[2].repsNotRecorded == true && saved[2].weightNotRecorded == true && saved[0].weightNotRecorded == nil, "what nobody knows is marked")
check(saved[0].key.hasPrefix("review-") && saved[0].key.hasSuffix("-0") && saved[0].loggedAt == t0 + 40_000 && saved[0].routineRun?.stepId == 21, "each under the review's key, when it ended")
check(saved.allSatisfy { $0.timeZone == "America/New_York" }, "each where the routine was started")
check(w.training.isEmpty && w.outbox.contains { $0.finish != nil } && w.outbox.contains { $0.routine?.ended != nil }, "and the workout is over")

// Nate, 2026-12-29: numbers changed in the iPhone's review were lost when Save was tapped on the Watch.
print("Watch: Save after the review was changed on the iPhone")
do {
    let edited = circuit
        .replacingOccurrences(of: #""name":"Push-up","#, with: #""name":"Push-up","off":true,"#)
        .replacingOccurrences(of: #""name":"Plank","#, with: #""name":"Plank","timeSet":true,"#)
        .replacingOccurrences(of: #""name":"Bench","#, with: #""name":"Bench","on":true,"#)
    check(edited != circuit, "the plan in this test has the three steps")
    let over = #"{"play":\#(edited),"state":{"seg":4,"segStartedAt":\#(Int(t0 + 90_000)),"pausedAt":null,"extra":0,"startedAt":\#(Int(t0)),"pausedMs":0,"lastActionAt":\#(Int(t0 + 95_000)),"over":true,"endedAt":\#(Int(t0 + 95_000)),"results":{"0":{"seconds":30,"skipped":false,"endedAt":\#(Int(t0 + 40_000)),"clockTimed":false,"saved":false},"1":{"seconds":22,"skipped":false,"endedAt":\#(Int(t0 + 90_000)),"clockTimed":true,"saved":false},"2":{"seconds":null,"skipped":true,"endedAt":\#(Int(t0 + 95_000)),"clockTimed":false,"saved":false}},"undone":{}}}"#
    w = fresh(plan(at: t0 + 96_000, active: "a", timed: over))
    w.finishTimed(7, saving: true, now: t0 + 100_000)
    let kept = w.outbox.compactMap(\.set)
    check(kept.map(\.exerciseId) == [2, 3], "a round turned off isn't saved, and one turned on is")
    check(kept.first?.durationSeconds == 30 && kept.first?.clockTimed == true, "a hold's time set in the review is the one saved, not the clock's")
    check(kept.last?.loggedAt == t0 + 95_000 && kept.last?.elapsedSeconds == nil && kept.last?.key.hasSuffix("-2") == true, "one turned on is saved as a round nobody timed")
    let plain = over.replacingOccurrences(of: edited, with: circuit)
    w = fresh(plan(at: t0 + 96_000, active: "a", timed: plain))
    w.finishTimed(7, saving: true, now: t0 + 100_000)
    let usual = w.outbox.compactMap(\.set)
    check(usual.map(\.exerciseId) == [9, 2] && usual.last?.durationSeconds == 22, "with nothing changed it saves what was done, as before")
}

let state = #"{"play":\#(circuit),"state":{"seg":3,"segStartedAt":\#(Int(t0 + 60_000)),"pausedAt":null,"extra":0,"startedAt":\#(Int(t0)),"pausedMs":0,"lastActionAt":\#(Int(t0 + 40_000)),"over":false,"endedAt":null,"results":{"0":{"seconds":30,"skipped":false,"endedAt":\#(Int(t0 + 40_000)),"clockTimed":false,"saved":true}},"undone":{}}}"#
w = fresh(plan(at: t0 + 61_000, active: "a", timed: state))
check(timed(t0 + 70_000).remaining(t0 + 70_000) == 20_000 && w.title(7) == "Legs", "started on the iPhone, it runs on here")
w.play(7, now: t0 + 95_000) { $0.end($1) }
check(w.places[7]!.timed!.sets(for: 7, run: w.places[7]!.run!).map(\.exerciseId) == [2, 3], "a set already logged on the iPhone isn't saved twice")
w.finishTimed(7, saving: false, now: t0 + 96_000)
check(w.waiting == 0 && w.training.isEmpty, "not saving saves nothing")
w = fresh(plan(at: t0 + 61_000, active: "a", timed: state))
w.play(7, now: t0 + 70_000) { $0.skip($1) }
let movedTo = w.places[7]!.timed!.state, jump = w.outbox.last!.receipt
check(movedTo.seg == 4 && movedTo.segStartedAt == t0 + 70_000, "moved on here")
w.confirm([jump])
w.take(plan(at: t0 + 71_000, active: "a", timed: state), login: "1:2", held: [], now: t0 + 71_000)
check(w.places[7]!.timed!.state.seg == 4 && w.places[7]!.timed!.state.segStartedAt == t0 + 70_000, "an iPhone that hasn't heard of the tap doesn't undo it")
check(w.outbox.count == 1 && w.outbox.last?.routine?.timed?.lastActionAt == t0 + 70_000, "and is told again")
w.confirm([w.outbox.last!.receipt])
w.take(plan(at: t0 + 71_000, active: "a", timed: state), login: "1:2", held: [], now: t0 + 72_000)
check(w.outbox.isEmpty, "once for each plan")
w.take(plan(at: t0 + 75_000, active: "a", timed: state.replacingOccurrences(of: "\(Int(t0 + 40_000)),\"over\"", with: "\(Int(t0 + 74_000)),\"over\"")), login: "1:2", held: [], now: t0 + 75_000)
check(w.places[7]!.timed!.state.seg == 3 && w.outbox.isEmpty, "a later tap on the iPhone wins")
w = fresh(plan(at: t0 + 61_000, active: "a", timed: String(state.dropLast()) + #","follows":true}"#))
check(w.training.count == 1 && timed(t0 + 70_000).remaining(t0 + 70_000) == 20_000, "with other people in it, it is shown here too")
check(w.plays("step", personId: nil), "and a group's alerts stay off it")
w.play(7, now: t0 + 65_000) { $0.skip($1) }
w.finishTimed(7, saving: true, now: t0 + 66_000)
check(timed(t0 + 70_000).remaining(t0 + 70_000) == 20_000 && w.outbox.isEmpty, "but only the iPhone moves it on, or saves it")
w.finish(7, now: t0 + 67_000)
check(w.training.isEmpty && w.outbox.isEmpty, "put away here, it carries on there")
check(!w.plays("step", personId: nil) && !w.plays("step", personId: 7), "and its alerts come again")
w.take(plan(at: t0 + 68_000, active: "a", timed: String(state.dropLast()) + #","follows":true}"#), login: "1:2", held: [], now: t0 + 68_000)
check(w.training.isEmpty, "and doesn't come back")
w = fresh(plan(at: t0))
w.start(w.person!.routines[1], for: 7, now: t0)
check(timed(t0 + 5 * 3_600_000).state.endedAt == t0 + 10_000 && timed(t0 + 5 * 3_600_000).stepsDone == 0, "left waiting, it ends when they left")

w = fresh(plan(at: t0))
w.start(w.person!.routines[1], for: 7, now: t0)
w.play(7, now: t0 + 40_000) { $0.done($1) }
w.play(7, now: t0 + 45_000) { $0.jump(to: 2, $1) }
check(timed(t0 + 46_000).step.name == "Bench" && timed(t0 + 46_000).stepsDone == 1, "straight to a step from the list")
w.play(7, now: t0 + 50_000) { $0.jump(to: 0, $1) }
check(timed(t0 + 50_000).step.name == "Push-up" && timed(t0 + 50_000).stepsDone == 0, "and back to one, which is then done again")
w.play(7, now: t0 + 60_000) { $0.done($1) }
w.finishAndStart(w.person!.routines[0], for: 7, now: t0 + 61_000)
check(w.title(7) == "Legs" && w.places[7]?.timed == nil && w.waiting == 1 && w.rest(7, now: t0 + 62_000) == nil, "starting another routine saves this one first")
check(w.summary(7, now: t0 + 62_000).sets == 0, "and the new one starts from nothing")

print("Watch: the iPhone player's own cases")
struct PlayerCases: Decodable {
    struct After: Decodable {
        let seg: Int, segStartedAt: Double, paused: Bool, extra: Int, pausedMs: Double, over: Bool, endedAt: Double?
        let results: [Int: TimedState.Result]?, exercises: Int? // after the last tap
    }
    enum Part: Decodable {
        case tap(String), at(Double)
        init(from decoder: Decoder) throws {
            let value = try decoder.singleValueContainer()
            if let tap = try? value.decode(String.self) { self = .tap(tap) } else { self = .at(try value.decode(Double.self)) }
        }
    }
    struct Case: Decodable { let taps: [[Part]], after: [After] }
    let startedAt: Double, play: WatchPlan.Play, cases: [Case]
}
let player = try! JSONDecoder().decode(PlayerCases.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2])))
for (i, one) in player.cases.enumerated() {
    var run = TimedRun(player.play, at: player.startedAt), wrong: String?
    for (parts, after) in zip(one.taps, one.after) {
        guard case .tap(let tap) = parts[0], case .at(let ms) = parts[1] else { fatalError("not a tap") }
        let now = player.startedAt + ms
        switch tap {
        case "done": run.done(now)
        case "skip": run.skip(now)
        case "back": run.back(now)
        case "addTime": run.addTime(now)
        case "pause": run.togglePause(now)
        case "end": run.end(now)
        default: run.catchUp(now)
        }
        let got = run.state
        let same = got.seg == after.seg && got.segStartedAt - player.startedAt == after.segStartedAt && (got.pausedAt != nil) == after.paused
            && got.extra == after.extra && got.pausedMs == after.pausedMs && got.over == after.over
            && got.endedAt.map { $0 - player.startedAt } == after.endedAt && after.results.map { $0 == got.results } ?? true
            && after.exercises.map { $0 == run.exercisesDone } ?? true
        if !same, wrong == nil { wrong = "after \(tap) at \(ms): \(got), not \(after)" }
    }
    check(wrong == nil, "case \(i + 1)\(wrong.map { ": " + $0 } ?? "")")
}

print("Watch: finding an exercise")
struct Cases: Decodable {
    struct Row: Decodable { let name: String, aliases: [String]?, isGlobal: Bool }
    struct Search: Decodable { let term: String, expect: [String] }
    let catalog: [Row], search: [Search]
}
let cases = try! JSONDecoder().decode(Cases.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let own = Set(cases.catalog.filter { !$0.isGlobal }.map { $0.name.lowercased() })
let library = cases.catalog.enumerated().map { i, row in
    WatchPlan.Exercise(id: i, name: row.name, hold: false, bodyweight: false, aliases: row.aliases ?? [], muscles: [],
                       hidden: row.isGlobal && own.contains(row.name.lowercased()))
}
for wanted in cases.search {
    let found = ExerciseSearch.find(wanted.term, in: library).map(\.name)
    check(found == wanted.expect, "\(wanted.term): \(found)")
}
let spoken = ["Lat Pulldown", "Push-up", "Émile Press"].enumerated().map {
    WatchPlan.Exercise(id: $0.offset, name: $0.element, hold: false, bodyweight: false, aliases: [], muscles: ["Chest"], hidden: nil)
}
func heard(_ term: String) -> String? { ExerciseSearch.find(term, in: spoken).first?.name }
check(heard("Lat pull down.") == "Lat Pulldown" && heard("pushups") == "Push-up" && heard("push ups") == "Push-up", "as dictation writes them")
check(heard("emile") == "Émile Press" && ExerciseSearch.find("chest", in: spoken).count == 3 && heard("zzz") == nil && heard(" ") == nil, "accents, muscles, and nothing")

print("The time zone")
w = fresh(plan(at: t0))
w.start(w.person!.routines[0], for: 7, now: t0 + 1000, timeZone: "America/New_York")
check(w.outbox.last?.routine?.timeZone == "America/New_York", "a workout says where it was started")
w.log(w.draft(7), for: 7, now: t0 + 2000, timeZone: "America/Denver")
check(w.sets.last?.timeZone == "America/Denver", "a set where the Watch was at the tap")
w.log(w.draft(7), for: 7, now: t0 + 3000)
check(w.sets.last?.timeZone == TimeZone.current.identifier, "which is asked for each time")
let older = #"{"key":"k","personId":7,"exerciseId":1,"exerciseName":"Squat","unit":"lb","weight":95,"reps":5,"loggedAt":1,"undone":false}"#
check((try? JSONDecoder().decode(WatchSet.self, from: Data(older.utf8))).map { $0.timeZone == nil } == true, "one stored before this still opens")

print("iPhone: the queue")
func item(_ key: String, _ at: Double = t0, undone: Bool = false, login: String = "1:2") -> WatchItem {
    WatchItem(key: key, rev: undone ? 1 : 0, login: login, set: WatchSet(
        key: key, personId: 7, exerciseId: 1, exerciseName: "Squat", unit: "lb", weight: 95, reps: 5,
        durationSeconds: nil, loggedAt: at, routineRun: nil, undone: undone))
}
let ok = Data(#"{"set":{"id":55},"session":{"id":9}}"#.utf8)
func kinds(_ q: inout WatchQueue, _ kind: String) -> [[String: Any]] { q.show(login: "1:2")[kind] as! [[String: Any]] }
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
check(q.unsavedKeys(login: "1:2").contains("a") && q.unsavedKeys(login: "9:9").isEmpty, "still to be saved, for its own sign-in")
_ = q.answer("a", .save(a), status: 200, body: ok)
check(!q.unsavedKeys(login: "1:2").contains("a") && q.heldKeys(login: "1:2").contains("a"), "saved, and still held for the page")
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
check(q.receive(WatchItem(key: "other:a", login: "1:2")) && q.entries.count == 3 && q.receipts.contains("other:a#0"), "one it doesn't know is answered, never kept")

print("iPhone: whose alert is old news")
let resting = item("r", t0 + 1000)
check(resting.replacesAlert("rest", personId: resting.set!.personId, since: t0), "a set on the Watch since: the Watch has the new rest")
check(!resting.replacesAlert("rest", personId: resting.set!.personId, since: t0 + 2000), "an older one that arrives late takes nothing")
check(!resting.replacesAlert("rest", personId: 99, since: t0) && !resting.replacesAlert("step", personId: resting.set!.personId, since: t0), "nor somebody else's, nor a routine's")
check(!item("r", t0 + 1000, undone: true).replacesAlert("rest", personId: resting.set!.personId, since: t0), "an undone one started no rest")
check(item("r", t0, undone: true).replacesAlert("rest", personId: resting.set!.personId, since: t0), "and its own goes with it")
func moved(_ at: Double) -> WatchItem {
    let run = RoutineRun(key: "k", routineId: 3, routineName: nil, startedAt: nil, groupKey: nil)
    return WatchItem(key: "k", login: "1:2", routine: WatchRoutine(personId: 7, run: run, index: 0, loggedSteps: [], startedOnWatch: false,
        timed: TimedState(segStartedAt: at, startedAt: t0, lastActionAt: at)))
}
check(moved(t0 + 5000).replacesAlert("step", personId: 7, since: t0) && !moved(t0 - 1).replacesAlert("step", personId: 7, since: t0), "a routine paused or skipped on the Watch since")
let over = WatchItem(key: "f", login: "1:2", finish: WatchFinish(personId: 7, endedAt: t0 + 5000))
check(over.replacesAlert("rest", personId: 7, since: t0) && over.replacesAlert("step", personId: 7, since: t0), "finished there: neither")

print("iPhone: a set corrected on the Watch")
func corrected(_ key: String, _ weight: Double, rev: Int) -> WatchItem {
    var set = item(key).set!
    (set.weight, set.rev) = (weight, rev)
    return WatchItem(key: key, rev: rev, login: "1:2", set: set)
}
let row = Data(#"{"set":{"id":55,"weight":95.00,"reps":5,"durationSeconds":null},"session":{"id":9}}"#.utf8)
var e = WatchQueue()
_ = e.receive(item("a"))
_ = e.receive(corrected("a", 100, rev: 1))
check(e.next(login: "1:2")!.send == .save(corrected("a", 100, rev: 1).set!), "before it was sent, it is saved as corrected")
_ = e.answer("a", .save(corrected("a", 100, rev: 1).set!), status: 200, body: row)
check(e.next(login: "1:2")!.send == .edit(setId: 55, .init(weight: 100, reps: 5, seconds: nil)), "the server had the first one already: corrected there")
check(kinds(&e, "sets")[0]["edited"] as? Bool == true, "and the page is told, should it get there first")
_ = e.answer("a", .edit(setId: 55, .init(weight: 100, reps: 5, seconds: nil)), status: 200, body: nil)
check(e.next(login: "1:2") == nil && kinds(&e, "sets")[0]["edited"] as? Bool == false, "once")
_ = e.receive(corrected("z", 80, rev: 1))
check(kinds(&e, "sets").first { $0["key"] as? String == "z" }?["sent"] as? Bool == true, "one the page took before may be saved already")
let edit = WatchEdit(setId: 70, personId: 7, exerciseId: 1, exerciseName: "Squat", weight: 85, reps: 9, durationSeconds: nil, at: t0 - 1)
_ = e.receive(WatchItem(key: "edit:70", rev: 1, login: "1:2", edit: edit))
check(e.next(login: "1:2")!.send == .edit(setId: 70, .init(edit)) && kinds(&e, "edits")[0]["done"] as? Bool == false, "one logged on the iPhone, by its id")
_ = e.answer("edit:70", .edit(setId: 70, .init(edit)), status: 404, body: nil)
check(e.next(login: "1:2")?.key == "z" && kinds(&e, "edits")[0]["done"] as? Bool == true, "gone since: nothing left to correct")

print("iPhone: what the Watch has in Apple Health")
let hour = 3_600_000.0
func records(_ all: (Double, Double?, WatchRecording.Outcome?)...) -> WatchQueue {
    var q = WatchQueue()
    for (i, r) in all.enumerated() {
        _ = q.receive(WatchItem(key: "recording:\(i)", login: "1:2", recording: WatchRecording(from: t0 + r.0, to: r.1.map { t0 + $0 }, outcome: r.2)))
    }
    return q
}
func asked(_ q: WatchQueue, at: Double = hour) -> WatchQueue.OnWatch { q.onWatch(from: t0, to: t0 + hour, now: t0 + at) }
check(asked(records()) == .no, "never heard from the Watch: the iPhone saves")
check(asked(records((60_000, nil, nil))) == .notYet, "still recording: wait")
check(asked(records((60_000, hour, .saved))) == .yes && asked(records((60_000, hour, .unsure))) == .yes, "saved, or perhaps: never twice")
check(asked(records((60_000, hour, .failed))) == .no && asked(records((60_000, 90_000, .tooShort))) == .no, "not saved there: saved here")
check(asked(records((hour, 2 * hour, .saved), (-hour, 0, .saved))) == .no, "the workouts either side of it don't count")
check(asked(records((60_000, nil, nil)), at: 13 * hour) == .yes, "never said how it went: left alone")
check(asked(records((-13 * hour, nil, nil))) == .no, "and one lost long before doesn't hold this one up")
check(asked(records((60_000, hour, .failed), (60_000, nil, nil))) == .no, "its start arriving after its end")
check(asked(records((10, nil, nil), (60_000, hour, .failed))) == .no, "a later one closes one a crash left open")
var told = fresh(plan(at: t0))
told.setRecording(from: t0)
told.setRecording(from: t0, to: t0 + 1, outcome: .saved)
told.setRecording(from: t0 + 2)
check(told.outbox.compactMap { $0.recording?.outcome } == [.saved] && told.outbox.count == 2, "each is sent, in its latest form")
let before = Data(#"{"entries":[],"receipts":[]}"#.utf8)
check((try? JSONDecoder().decode(WatchQueue.self, from: before)) != nil, "a queue stored by an older Huddle still opens")

q.prune(now: t0 + 40 * 86_400_000)
check(q.entries.isEmpty, "month-old ones go")

// Nate, 2026-12-30, on build 112: "The sets on the watch are listed in reverse order compared to the phone. The phone
// has the most recent sets at the top".
print("Watch: today's sets, the newest at the top")
w = fresh(plan(at: t0, today: #"[{"weight":45,"reps":10,"seconds":null,"at":\#(t0 - 9000),"id":70,"warmup":true},{"weight":95,"reps":5,"seconds":null,"at":\#(t0 - 5000),"id":71}]"#))
w.pick(1, for: 7, now: t0 + 1000)
w.log(.init(weight: 100, reps: 4, seconds: 30), for: 7, now: t0 + 2000)
w.log(.init(weight: 105, reps: 3, seconds: 30), for: 7, now: t0 + 3000)
check(w.listed(7, 1).map(\.name) == ["Set 3", "Set 2", "Set 1", "Warm-up"], "as on the iPhone, each keeping the number its order gave it")
check(w.listed(7, 1).map(\.fact.weight) == [105, 100, 95, 45], "one logged on the iPhone in its place among the Watch's own")
check(w.today(7, 1).map(\.weight) == [45, 95, 100, 105] && w.setNumber(7) == 4, "and what the next set starts from still counts them oldest first")
w.undo(7)
check(w.listed(7, 1).map(\.name) == ["Set 2", "Set 1", "Warm-up"], "one taken back leaves the top")
check(w.listed(7, 5).isEmpty, "none for an exercise not done today")

print("Watch: the whole workout in its list")
// Nate, 2026-12-30: "how do I even look at today's sets on a watch?" and "I can't see all of the session/workout
// logs". Each line of the workout's list has today's sets under the exercise's name, in the order done.
/// The first person of a plan, changed.
func edited(_ p: WatchPlan, _ change: (inout [String: Any]) -> Void) -> WatchPlan {
    var tree = try! JSONSerialization.jsonObject(with: JSONEncoder().encode(p)) as! [String: Any]
    var people = tree["people"] as! [[String: Any]]
    change(&people[0])
    tree["people"] = people
    return try! JSONDecoder().decode(WatchPlan.self, from: JSONSerialization.data(withJSONObject: tree))
}
func json(_ text: String) -> Any { try! JSONSerialization.jsonObject(with: Data(text.utf8), options: .fragmentsAllowed) }
/// Today's sets of an exercise, as the iPhone has them.
func today(_ exerciseId: Int, _ sets: String, in p: WatchPlan) -> WatchPlan {
    edited(p) { person in
        var numbers = person["numbers"] as! [String: Any]
        numbers["\(exerciseId)"] = ["last": [] as [Any], "today": json(sets)]
        person["numbers"] = numbers
    }
}
let earlier = #"{"startedAt":\#(t0 - 600_000),"at":\#(t0 - 5000),"exerciseId":1}"#
let lines = { (w: WatchWorkout) in w.rows(7).map { $0.done.map(\.weight) } }

w = fresh(plan(at: t0, today: #"[{"weight":45,"reps":10,"seconds":null,"at":\#(t0 - 9000),"id":70,"warmup":true},{"weight":95,"reps":5,"seconds":null,"at":\#(t0 - 5000),"id":71}]"#, workout: earlier))
w.pick(1, for: 7, now: t0 + 1000)
w.log(.init(weight: 100, reps: 4, seconds: 30), for: 7, now: t0 + 2000)
check(lines(w) == [[45, 95, 100]], "an exercise picked on its own has its sets, the iPhone’s among the Watch’s, oldest first")
check(Say.each(w.rows(7)[0].done, unit: "lb") == ["W\u{00A0}45\u{00A0}×\u{00A0}10", "95\u{00A0}×\u{00A0}5", "100\u{00A0}×\u{00A0}4"], "a warm-up with the iPhone’s W, and no set breaks in two where the line wraps")
check(Say.sets(w.rows(7)[0].done, unit: "lb") == "W\u{00A0}45\u{00A0}×\u{00A0}10  95\u{00A0}×\u{00A0}5  100\u{00A0}×\u{00A0}4", "on one line with a gap between them")
check(Say.setsSpoken(w.rows(7)[0].done, unit: "lb") == "Warm-up 45 × 10, 95 × 5, 100 × 4", "and read aloud with a pause between them")
check(w.rows(7)[0].progress == nil && w.rows(7)[0].sets == 3, "the sets say how many there are, so no count under them")
w.pick(5, for: 7, now: t0 + 3000)
check(w.rows(7).map(\.exerciseId) == [1, 5] && w.rows(7).map(\.progress) == [nil, "Now"] && w.rows(7).map(\.isDone) == [true, false], "the next one is under it, with nothing yet")
w.log(.init(weight: 80, reps: 8, seconds: 30), for: 7, now: t0 + 4000)
check(w.rows(7)[1].done.map(\.reps) == [8] && w.rows(7)[1].progress == nil, "its first set shows at once")
w.pick(1, for: 7, now: t0 + 5000)
w.log(.init(weight: 105, reps: 3, seconds: 30), for: 7, now: t0 + 6000)
check(w.rows(7).map(\.exerciseId) == [1, 5] && lines(w) == [[45, 95, 100, 105], [80]], "more of the first one later leaves it where it was: a line never moves")
w.pick(5, for: 7, now: t0 + 7000)
w.log(.init(weight: 85, reps: 6, seconds: 30), for: 7, now: t0 + 8000)
w.undo(7)
check(lines(w) == [[45, 95, 100, 105], [80]], "and a set taken back is gone from its line")
w.pick(2, for: 7, now: t0 + 9000)
check(w.rows(7).map(\.exerciseId) == [1, 5, 2] && w.rows(7)[2].progress == "Now", "one picked and not begun is the last line")
w.log(.init(weight: 0, reps: 0, seconds: 45), for: 7, now: t0 + 10_000)
check(Say.sets(w.rows(7)[2].done, unit: "lb") == "0:45", "a hold reads as its time")

// In a routine: what a step lists is what its count is of.
w = fresh(aimed(sets: "[]"))
w.start(w.person!.routines[0], for: 7, now: t0)
check(w.rows(7).map(\.progress) == ["0 of 2 sets", "Not started"] && w.rows(7).allSatisfy { $0.done.isEmpty }, "a routine starts with its counts, as before")
w.log(w.draft(7), for: 7, now: t0 + 1000)
check(w.rows(7)[0].done.count == 1 && w.rows(7)[0].progress == "1 of 2 sets", "while the routine asks for more, the count stays under the sets")
w.log(w.draft(7), for: 7, now: t0 + 2000)
check(w.rows(7)[0].done.count == 2 && w.rows(7)[0].progress == nil && w.rows(7)[0].isDone, "done, the check says it and the sets are all there is to read")
w.log(w.draft(7), for: 7, now: t0 + 3000)
check(w.rows(7)[0].done.count == 3 && w.rows(7)[0].progress == nil, "and one more than asked is listed like the others")
check(WatchWorkout.Row(index: 0, exerciseId: 1, name: "Squat", sets: 0, of: 1, isDone: false, isCurrent: true).progress == "0 of 1 set", "one set asked for is one set")

// Done in this workout before the routine began: listed, under the routine, never counted at a step.
var beforeIt = today(1, #"[{"weight":95,"reps":5,"seconds":null,"at":\#(t0 - 5000),"id":71}]"#, in: aimed(sets: "[]"))
beforeIt = today(5, #"[{"weight":80,"reps":8,"seconds":null,"at":\#(t0 - 300_000),"id":72}]"#, in: beforeIt)
beforeIt = edited(beforeIt) { $0["workout"] = json(earlier) }
w = fresh(beforeIt)
w.start(w.person!.routines[0], for: 7, now: t0)
check(w.rows(7).map(\.exerciseId) == [1, 2, 5, 1] && lines(w) == [[], [], [80], [95]], "an exercise done before the routine has its line under it, in the order done")
check(w.rows(7)[0].progress == "0 of 2 sets" && w.setNumber(7) == 1, "and a set of the routine’s own exercise from before it isn’t under a step that doesn’t count it")
check(w.rows(7).map(\.index) == [0, 1, nil, nil] && w.rows(7)[3].isDone, "it is a line of its own")

// A step with no number of sets, its exercise in the routine once: all of today's are its own, warm-ups too.
w = fresh(plan(at: t0, today: #"[{"weight":45,"reps":10,"seconds":null,"at":\#(t0 - 9000),"id":70,"warmup":true},{"weight":95,"reps":5,"seconds":null,"at":\#(t0 - 5000),"id":71}]"#, workout: earlier))
w.start(w.person!.routines[0], for: 7, now: t0)
check(lines(w) == [[45, 95], []] && w.setNumber(7) == 2 && w.rows(7)[0].sets == 1, "a step that counts all of today’s lists all of today’s")

// Swapped after a set: it still counts at the step (Nate, 2026-12-29), and is never under the new exercise's name.
w = fresh(aimed(sets: "[]"))
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.swap(to: 5, for: 7, now: t0 + 2000)
check(w.rows(7).map(\.exerciseId) == [5, 2, 1] && w.rows(7)[0].done.isEmpty && w.rows(7)[0].progress == "1 of 2 sets", "a set done before a swap counts at the step, and isn’t listed as the new exercise")
check(w.rows(7)[2].done.count == 1 && w.rows(7)[2].index == nil, "it is under its own name, with the rest of the workout")

// The same exercise twice in a routine: each set under the step it was logged at, never under both.
w = fresh(twice())
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.go(to: 2, for: 7, now: t0 + 2000)
w.log(.init(weight: 110, reps: 3, seconds: 30), for: 7, now: t0 + 3000)
check(lines(w) == [[95], [], [110]] && w.rows(7).map(\.sets) == [1, 0, 1], "an exercise in the routine twice has each set under its own step")
func twiceOnTheIPhone(today sets: String, at steps: String, run: String = "a") -> WatchPlan {
    today(1, sets, in: edited(twice()) {
        $0["active"] = json(#"{"run":{"key":"\#(run)","routineId":3,"routineName":"Legs","startedAt":"2026-12-24T12:00:00.000Z","freshWorkout":true},"index":0,"logged":[],"sets":\#(steps),"timed":null}"#)
    })
}
// Logged on the iPhone and not saved yet, so it has no id: the plan says the step.
w = fresh(twiceOnTheIPhone(today: #"[{"weight":90,"reps":5,"seconds":null,"at":\#(t0 + 100),"waiting":true,"step":13}]"#, at: #"[{"id":"temp-1","stepId":13}]"#))
check(lines(w) == [[], [], [90]] && w.rows(7).map(\.sets) == [0, 0, 1], "one logged on the iPhone and not saved yet is under the step the iPhone says")
// An iPhone app from before it said: a saved one is found by its id, and one that can't be placed is still listed.
w = fresh(twiceOnTheIPhone(
    today: #"[{"weight":90,"reps":5,"seconds":null,"at":\#(t0 + 100)},{"weight":120,"reps":2,"seconds":null,"at":\#(t0 + 200),"id":71}]"#,
    at: #"[{"id":"71","stepId":13,"setId":71}]"#))
check(w.rows(7).map(\.exerciseId) == [1, 2, 1, 1] && lines(w) == [[], [], [120], [90]], "from an older iPhone app a saved set is placed by its id, and one that can’t be placed is listed under the routine")
// A correction made here keeps the set where it is.
w.change(w.today(7, 1)[1], of: w.step(7)!, for: 7, to: .init(weight: 125, reps: 2, seconds: 30), now: t0 + 1000)
check(lines(w) == [[], [], [125], [90]], "one corrected on the Watch stays under its step")

// A warm-up step, then the same exercise for real.
w = fresh(warming())
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.go(to: 1, for: 7, now: t0 + 2000)
w.log(w.draft(7), for: 7, now: t0 + 3000)
check(lines(w) == [[45], [95]] && Say.sets(w.rows(7)[0].done, unit: "lb").hasPrefix("W"), "the warm-up is under the warm-up step and the set under the other")

print("Watch: a finished exercise's sets, from the workout's list")
// Nate, 2026-12-30 ("5 makes sense"): with the numbers in the list, a tap on a finished exercise is to put one
// right. It opens its sets and they stay where they were in the workout.
w = fresh(aimed(sets: "[]"))
w.start(w.person!.routines[0], for: 7, now: t0)
check(!w.rows(7)[0].opensSets && !w.rows(7)[1].opensSets, "nothing logged: every line takes them to its set")
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.go(to: 1, for: 7, now: t0 + 2000)
check(!w.rows(7)[0].opensSets, "one not finished takes them to its set, as before")
w.go(to: 0, for: 7, now: t0 + 3000)
w.log(.init(weight: 60, reps: 80, seconds: 30), for: 7, now: t0 + 4000)
check(w.rows(7)[0].isDone && !w.rows(7)[0].opensSets, "the one they are on takes them back to it, finished or not")
w.go(to: 1, for: 7, now: t0 + 5000)
check(w.rows(7)[0].opensSets && !w.rows(7)[1].opensSets, "finished, and they are somewhere else: its sets")
let squatLine = w.rows(7)[0].line, sentBefore = w.outbox
check(w.step(at: squatLine, 7)?.exerciseId == 1 && w.step(at: squatLine, 7)?.hold == false && w.step(7)?.exerciseId == 2, "the sets are its own, while they stay on the plank")
check(w.places[7]?.index == 1 && w.outbox == sentBefore, "looking moves nothing and sends nothing")
check(w.nextSet(at: squatLine, 7).number == 3 && w.nextSet(at: squatLine, 7).of == nil, "its button says the set they would log there")
check(w.step(in: squatLine, 7)?.exerciseId == 1 && w.step(in: nil, 7)?.exerciseId == 2, "a set's screens work on the line that is open, and with none on the one they are on")
let wrong = w.today(7, 1)[1]
w.change(wrong, of: w.step(at: squatLine, 7)!, for: 7, to: .init(weight: 60, reps: 8, seconds: 30), now: t0 + 6000)
check(w.today(7, 1).map(\.reps) == [12, 8] && w.places[7]?.index == 1 && w.step(7)?.exerciseId == 2, "the wrong set is put right from there, and they are still on the plank")
w.change(w.today(7, 1)[1], of: w.step(at: squatLine, 7)!, for: 7, to: nil, now: t0 + 7000)
check(w.today(7, 1).count == 1 && !w.rows(7)[0].isDone && !w.rows(7)[0].opensSets && w.places[7]?.index == 1, "one deleted there leaves the exercise unfinished, which then opens as before")
var there = w
there.go(squatLine, for: 7, now: t0 + 8000)
check(there.places[7]?.index == 0 && there.setNumber(7) == w.nextSet(at: squatLine, 7).number && there.goal(7) == w.nextSet(at: squatLine, 7).of, "Log set there goes to it, with the number the button said")
check(w.step(at: .init(index: 0, exerciseId: 5), 7) == nil && w.step(at: .init(index: 9, exerciseId: 1), 7) == nil, "a line that is no longer that exercise has nothing to open")
// An exercise of their own, picked and done, then another.
w = fresh(plan(at: t0))
w.pick(5, for: 7, now: t0)
w.log(.init(weight: 80, reps: 8, seconds: 30), for: 7, now: t0 + 1000)
w.pick(1, for: 7, now: t0 + 2000)
check(w.rows(7).map(\.opensSets) == [true, false] && w.step(at: w.rows(7)[0].line, 7)?.name == "Lat Pulldown" && w.places[7]?.exercise == 1, "one of their own that they have left opens its sets too")
check(w.nextSet(at: w.rows(7)[0].line, 7).number == 2, "and would log its second")
// Swapped after its sets were done: the check is there, the sets are under their own name, so the tap goes to it.
w = fresh(aimed(sets: "[]"))
w.start(w.person!.routines[0], for: 7, now: t0)
w.log(w.draft(7), for: 7, now: t0 + 1000)
w.log(w.draft(7), for: 7, now: t0 + 2000)
w.swap(to: 5, for: 7, now: t0 + 3000)
w.go(to: 1, for: 7, now: t0 + 4000)
check(w.rows(7)[0].isDone && w.rows(7)[0].done.isEmpty && !w.rows(7)[0].opensSets && w.rows(7)[2].opensSets, "a line with a check and no sets of its own goes to its set; the sets are behind their own line")

print("Words")
check(Say.weight(102.5) == "102.5" && Say.weight(100) == "100" && Say.weight(88.18) == "88.18" && Say.clock(64) == "1:04", "numbers")
check(Say.set(weight: 0, reps: 8, seconds: nil) == "BW × 8" && Say.set(weight: 25, reps: 0, seconds: 45) == "25 × 0:45", "sets")

print(failures == 0 ? "All passed." : "\(failures) failed.")
exit(failures == 0 ? 0 : 1)
