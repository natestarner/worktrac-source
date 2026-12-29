import Foundation

/// The Watch's rules and the iPhone's queue of Watch items, driven from outside: one JSON request on stdin, one
/// answer on stdout, nothing kept in between. `frontend/src/watchSim` runs the real page against it, with messages
/// that arrive late, twice and out of order (scripts/watch-sim.sh). Only the rules are here: no SwiftUI, no
/// WatchConnectivity. A tap does what its button does (LogScreen, TimedScreens, Screens).
struct Request: Decodable {
    var watch: WatchWorkout?
    var queue: WatchQueue?
    let ops: [Op]
}

struct Op: Decodable {
    let op: String
    var what: String?
    var person: Int?
    var now: Double?
    var plan: WatchPlan?
    var login: String?
    var held: [String]?
    var unsaved: [String]?
    var have: [String]?
    var item: WatchItem?
    var keys: [String]?
    var receipts: [String]?
    var index: Int?
    var exercise: Int?
    var routine: Int?
    var weight: Double?
    var reps: Int?
    var kind: String?
    var since: Double?
    var cards: String?
    var state: TimedState?
}

func object<T: Encodable>(_ value: T) -> Any {
    (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(value), options: [.fragmentsAllowed])) ?? NSNull()
}

func view(_ watch: WatchWorkout, _ id: Int, _ now: Double) -> [String: Any] {
    var out: [String: Any] = ["training": watch.isTraining(id)]
    guard let place = watch.places[id] else { return out }
    out["runKey"] = place.run?.key ?? NSNull()
    out["index"] = place.index
    out["logged"] = place.logged.sorted()
    out["exercise"] = place.exercise ?? NSNull()
    out["movedAt"] = place.movedAt ?? NSNull()
    out["changedAt"] = place.changedAt
    out["follows"] = place.follows == true
    out["swaps"] = Dictionary(uniqueKeysWithValues: (place.swaps ?? [:]).map { ("\($0.key)", $0.value) })
    if let step = watch.step(id) {
        out["step"] = ["exerciseId": step.exerciseId, "stepId": step.stepId ?? NSNull(), "name": step.name] as [String: Any]
        out["setNumber"] = watch.setNumber(id)
        out["isDone"] = watch.isDone(id)
        out["next"] = watch.nextIndex(id) ?? NSNull()
        out["today"] = watch.today(id, step.exerciseId).count
    }
    out["rows"] = watch.rows(id).map { ["index": $0.index ?? NSNull(), "exerciseId": $0.exerciseId, "sets": $0.sets, "done": $0.isDone, "current": $0.isCurrent] as [String: Any] }
    if let rest = watch.rest(id, now: now) { out["rest"] = ["startedAt": rest.startedAt, "target": rest.target] }
    if let timed = place.timed {
        let at = timed.at(now)
        out["timed"] = [
            "stored": object(timed.state), "now": object(at.state), "kind": at.isOver ? "over" : at.segment.kind.rawValue,
            "waits": at.isOver ? false : at.waits, "stepsDone": at.stepsDone, "changes": timed.changes(after: now),
        ] as [String: Any]
    }
    return out
}

func tap(_ watch: inout WatchWorkout, _ op: Op) -> String {
    guard let id = op.person, let now = op.now, let what = op.what else { return "bad" }
    let timed = watch.places[id]?.timed?.at(now)
    switch what {
    case "start":
        guard let routine = watch.person(id)?.routines.first(where: { $0.id == op.routine }) else { return "no routine" }
        if watch.isTraining(id) { watch.finishAndStart(routine, for: id, now: now) } else { watch.start(routine, for: id, now: now) }
    case "log":
        guard watch.step(id) != nil else { return "no step" }
        var draft = watch.numbers(id, nil)
        if let weight = op.weight { draft = WatchWorkout.Draft(weight: weight, reps: op.reps ?? 8, seconds: 30) }
        watch.log(draft, for: id, now: now)
    case "undo":
        guard watch.undoableNow(id, now: now) != nil else { return "nothing to undo" }
        watch.undo(id)
    case "next":
        // The button beside Log set: Next or Skip, or Finish at the end of a routine.
        guard watch.step(id) != nil else { return "no step" }
        if let index = watch.nextIndex(id) { watch.go(to: index, for: id, now: now) } else if watch.routine(id) != nil { watch.finish(id, now: now); return "finished" } else { return "nothing" }
    case "go":
        guard let index = op.index, watch.rows(id).contains(where: { $0.index == index }) else { return "no row" }
        watch.go(to: index, for: id, now: now)
    case "swap":
        guard watch.step(id) != nil, let exercise = op.exercise else { return "no step" }
        watch.swap(to: exercise, for: id, now: now)
    case "pick":
        guard let exercise = op.exercise else { return "bad" }
        watch.pick(exercise, for: id, now: now)
    case "finish":
        if timed != nil { watch.play(id, now: now) { $0.end($1) } } else { watch.finish(id, now: now) }
    case "pause":
        guard let run = timed, !run.isOver, watch.places[id]?.follows != true else { return "no button" }
        watch.play(id, now: now) { $0.togglePause($1) }
    case "main":
        // The second button of a timed routine: Finish, Next step, Skip or Start.
        guard let run = timed, !run.isOver, watch.places[id]?.follows != true else { return "no button" }
        if run.segment.kind == .step, run.next == nil, run.waits {
            watch.play(id, now: now) { $0.done($1) }
        } else {
            watch.play(id, now: now) { run, now in
                if run.waits, run.at(now).segment.kind == .step { run.done(now) } else { run.skip(now) }
            }
        }
    case "jump":
        guard let run = timed, !run.isOver, watch.places[id]?.follows != true, let index = op.index, run.play.steps.indices.contains(index) else { return "no button" }
        watch.play(id, now: now) { if index != run.current { $0.jump(to: index, $1) } }
    case "save", "discard":
        guard let run = timed, run.isOver else { return "no button" }
        if watch.places[id]?.follows == true { watch.finish(id, now: now) } else { watch.finishTimed(id, saving: what == "save" && run.stepsDone > 0, now: now) }
    default:
        return "unknown"
    }
    return "ok"
}

let request = try JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
var watch = request.watch ?? WatchWorkout()
var queue = request.queue ?? WatchQueue()
var out: [Any] = []
for op in request.ops {
    switch op.op {
    case "take":
        // As PhoneLink.take.
        let now = op.now ?? 0
        watch.confirm(Set(op.have ?? []))
        watch.take(op.plan, login: op.login, held: Set(op.held ?? []), unsaved: Set(op.unsaved ?? []), now: now)
        watch.expire(now: now)
        out.append("ok")
    case "expire":
        watch.expire(now: op.now ?? 0)
        out.append("ok")
    case "tap":
        out.append(tap(&watch, op))
    case "view":
        out.append(view(watch, op.person ?? 0, op.now ?? 0))
    case "outbox":
        out.append(watch.outbox.map { ["receipt": $0.receipt, "item": object($0)] as [String: Any] })
    case "sets":
        out.append(object(watch.sets))
    case "confirm":
        watch.confirm(Set(op.receipts ?? []))
        out.append("ok")
    case "plays":
        out.append(watch.plays(op.kind, personId: op.person))
    case "receive":
        out.append(op.item.map { queue.receive($0) } ?? false)
    case "show":
        out.append(queue.show(login: op.login ?? ""))
    case "forget":
        queue.forget(op.keys ?? [])
        out.append("ok")
    case "context":
        let login = op.login ?? ""
        out.append(["have": queue.receipts, "held": queue.heldKeys(login: login), "unsaved": queue.unsavedKeys(login: login)])
    case "card":
        // As LiveActivityCard.follow, for a tap the iPhone heard from the Watch. The time of day stays a mark.
        let faces = op.state.flatMap { state in WatchCards(json: op.cards ?? "")?.faces(after: state) { _ in "{time}" } }
        out.append(faces ?? NSNull())
    case "replaces":
        out.append(op.item?.replacesAlert(op.kind ?? "", personId: op.person ?? 0, since: op.since ?? 0) ?? false)
    default:
        out.append("unknown op")
    }
}
let answer: [String: Any] = ["watch": object(watch), "queue": object(queue), "out": out]
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: answer))
