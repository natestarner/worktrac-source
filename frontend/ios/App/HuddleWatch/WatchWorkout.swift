import Foundation

/// The iPhone's account of who is training and what they could do (frontend/src/utils/watchPlan.js).
struct WatchPlan: Codable {
    static let version = 1

    struct SetFacts: Codable, Equatable {
        var weight: Double
        var reps: Int
        var seconds: Int?
        /// When it was logged; only today's have one.
        var at: Double?
    }

    struct Step: Codable {
        let stepId: Int?
        let exerciseId: Int
        let name: String
        let hold: Bool
        let bodyweight: Bool
        let target: String?
        let last: [SetFacts]
        let today: [SetFacts]
    }

    struct Routine: Codable, Identifiable {
        let id: Int
        let name: String
        /// Starting it asks who is in.
        let family: Bool
        let steps: [Step]
    }

    struct Active: Codable {
        let run: RoutineRun
        let index: Int
        let logged: [Int]
    }

    struct Person: Codable, Identifiable {
        let id: Int
        let name: String
        let color: String
        let weightStep: Double
        let secondsStep: Int
        let rest: Bool
        let restTarget: Double
        let resting: Double?
        let active: Active?
        let routines: [Routine]
    }

    let v: Int
    let at: Double
    let unit: String
    let activePersonId: Int?
    let people: [Person]
}

/// Everything the Watch knows about the workouts in progress. Only the rules, so it needs no Watch to test:
/// the clock is always passed in, and PhoneLink does the sending.
///
/// The Watch works from the last plan alone. What was done here since is laid over it, because the page that
/// writes the plan is frozen while the iPhone is locked.
struct WatchWorkout: Codable {
    /// Where someone is in their routine.
    struct Place: Codable {
        let run: RoutineRun
        var index: Int
        var logged: [Int]
        let startedOnWatch: Bool
        var rev = 0
        var changedAt: Double

        var key: String { "routine:\(run.key)" }
    }

    struct Rest: Equatable {
        let startedAt: Double
        let target: Double

        /// Milliseconds into it.
        func elapsed(_ now: Double) -> Double { max(0, now - startedAt) }
        func isUp(_ now: Double) -> Bool { elapsed(now) >= target * 1000 }
        var upAt: Double { startedAt + target * 1000 }
    }

    struct Draft: Equatable {
        var weight: Double
        var reps: Int
        var seconds: Int
    }

    struct Summary: Equatable {
        let seconds: Int
        let sets: Int
        let exercises: Int
    }

    private(set) var login: String?
    private(set) var plan: WatchPlan?
    private(set) var personId: Int?
    private(set) var places: [Int: Place] = [:]
    private(set) var sets: [WatchSet] = []
    private(set) var outbox: [WatchItem] = []
    private var restCleared: [Int: Double] = [:]
    private var finishedAt: [Int: Double] = [:]

    /// As the page counts it (utils/restTarget.js): past this they have wandered off.
    static let restCeiling = 600_000.0
    static let maxWeight = 9999.99
    static let daysKept = 0.5

    // MARK: Reading

    var people: [WatchPlan.Person] { plan?.people ?? [] }
    var person: WatchPlan.Person? { people.first { $0.id == personId } ?? people.first }

    func person(_ id: Int) -> WatchPlan.Person? { people.first { $0.id == id } }

    /// Their routine, when it is one the Watch can still draw.
    func routine(_ id: Int) -> WatchPlan.Routine? {
        guard let place = places[id] else { return nil }
        return person(id)?.routines.first { $0.id == place.run.routineId && !$0.steps.isEmpty }
    }

    func step(_ id: Int) -> WatchPlan.Step? {
        guard let routine = routine(id), let place = places[id] else { return nil }
        return routine.steps[min(max(0, place.index), routine.steps.count - 1)]
    }

    var training: [WatchPlan.Person] { people.filter { routine($0.id) != nil } }

    /// Today's sets of an exercise: the plan's, plus those logged here that it doesn't have yet. The same
    /// set carries the same time in both.
    func today(_ id: Int, _ exerciseId: Int) -> [WatchPlan.SetFacts] {
        let since = finishedAt[id] ?? 0
        let mine = sets.filter { $0.personId == id && $0.exerciseId == exerciseId && $0.loggedAt > since }
        let planned = (person(id)?.routines.lazy.flatMap(\.steps).first { $0.exerciseId == exerciseId }?.today ?? [])
            .filter { fact in (fact.at ?? .infinity) > since && !mine.contains { Self.same($0.loggedAt, fact.at) } }
        return (planned + mine.filter { !$0.undone }.map {
            WatchPlan.SetFacts(weight: $0.weight, reps: $0.reps, seconds: $0.durationSeconds, at: $0.loggedAt)
        }).sorted { ($0.at ?? 0) < ($1.at ?? 0) }
    }

    private static func same(_ a: Double, _ b: Double?) -> Bool { b.map { abs(a - $0) < 1000 } ?? false }

    /// What the next set starts from. The Log screen's own rule (utils/formulas.js#computePrefillDraft).
    func draft(_ id: Int) -> Draft {
        guard let step = step(id) else { return Draft(weight: 0, reps: 8, seconds: 30) }
        let done = today(id, step.exerciseId)
        guard let from = step.last.isEmpty ? done.last : step.last[min(done.count, step.last.count - 1)] else {
            return Draft(weight: 0, reps: 8, seconds: 30)
        }
        return Draft(weight: from.weight, reps: from.reps, seconds: from.seconds ?? 30)
    }

    func setNumber(_ id: Int) -> Int { step(id).map { today(id, $0.exerciseId).count + 1 } ?? 1 }

    /// The rest someone is in, wherever their last set was logged.
    func rest(_ id: Int, now: Double) -> Rest? {
        guard let person = person(id), person.rest else { return nil }
        let mine = sets.filter { $0.personId == id }
        let planned = person.resting.flatMap { start in
            mine.contains { $0.undone && Self.same($0.loggedAt, start) } ? nil : start
        }
        let last = mine.last { !$0.undone }?.loggedAt
        guard let start = [planned, last].compactMap({ $0 }).max(),
              start > max(restCleared[id] ?? 0, finishedAt[id] ?? 0), now - start < Self.restCeiling else { return nil }
        return Rest(startedAt: start, target: person.restTarget)
    }

    /// The last set logged here that can still be taken back.
    func undoable(_ id: Int) -> WatchSet? {
        sets.last { $0.personId == id && !$0.undone && $0.loggedAt > finishedAt[id] ?? 0 }
    }

    /// Forward only, past steps already done, like the page's own Next (utils/routineProgress.js).
    func nextIndex(_ id: Int) -> Int? {
        guard let routine = routine(id), let place = places[id] else { return nil }
        return routine.steps.indices.first { $0 > place.index && !place.logged.contains($0) }
    }

    func summary(_ id: Int, now: Double) -> Summary {
        let started = places[id].flatMap { Self.ms($0.run.startedAt) } ?? now
        let exercises = Set(routine(id)?.steps.map(\.exerciseId) ?? [])
        let done = exercises.map { exercise in today(id, exercise).filter { ($0.at ?? 0) >= started - 1000 }.count }
        return Summary(
            seconds: Int(max(0, now - started) / 1000), sets: done.reduce(0, +), exercises: done.filter { $0 > 0 }.count)
    }

    /// Sets that exist nowhere but here.
    var waiting: Int { outbox.filter { $0.set?.undone == false }.count }

    // MARK: The iPhone

    /// A new plan. `held`: what the page has yet to take, so the plan can't know about it.
    mutating func take(_ new: WatchPlan?, login newLogin: String?, held: Set<String>, now: Double) {
        if login != newLogin {
            // Another sign-in. The outbox stays: each item names its own.
            let outbox = self.outbox
            self = WatchWorkout()
            (self.outbox, login) = (outbox, newLogin)
        }
        guard let new = new, new.v == WatchPlan.version else {
            plan = nil
            return
        }
        if personId == nil || !new.people.contains(where: { $0.id == personId }) {
            personId = new.activePersonId ?? new.people.first?.id
        }
        let waiting = held.union(outbox.map(\.key))
        for person in new.people {
            if let place = places[person.id], waiting.contains(place.key) || place.changedAt > new.at { continue }
            guard let active = person.active else {
                places[person.id] = nil
                continue
            }
            var place = places[person.id]?.run.key == active.run.key
                ? places[person.id]!
                : Place(run: active.run, index: active.index, logged: [], startedOnWatch: false, changedAt: new.at)
            // Finished here a moment ago, and the iPhone hasn't heard.
            if let finished = finishedAt[person.id], (Self.ms(active.run.startedAt) ?? .infinity) < finished { continue }
            place.index = active.index
            place.logged = Array(Set(place.logged).union(active.logged)).sorted()
            places[person.id] = place
        }
        plan = new
        let oldest = now - Self.daysKept * 86_400_000
        sets.removeAll { set in set.loggedAt < oldest && !outbox.contains { $0.key == set.key } }
    }

    mutating func confirm(_ receipts: Set<String>) { outbox.removeAll { receipts.contains($0.receipt) } }

    // MARK: Training

    mutating func select(_ id: Int) { if person(id) != nil { personId = id } }

    /// Starts a routine for everyone in `ids`, each with a run of their own (START_ROUTINE_TOGETHER).
    mutating func start(_ routine: WatchPlan.Routine, for ids: [Int], now: Double) {
        let group = ids.count > 1 ? UUID().uuidString.lowercased() : nil
        for id in ids where person(id) != nil {
            // The one they were in, if any, ends by being replaced, as on the iPhone.
            if places[id] != nil { endRoutine(id, now: now) }
            let run = RoutineRun(
                key: UUID().uuidString.lowercased(), routineId: routine.id, routineName: routine.name,
                startedAt: Self.iso(now), groupKey: group)
            places[id] = Place(run: run, index: 0, logged: [], startedOnWatch: true, changedAt: now)
            tell(id)
        }
        if let first = ids.first, !ids.contains(personId ?? -1) { personId = first }
    }

    mutating func log(_ draft: Draft, for id: Int, now: Double) {
        guard let plan = plan, let login = login, let step = step(id), var place = places[id] else { return }
        var run = place.run
        run.stepId = step.stepId
        let set = WatchSet(
            key: UUID().uuidString.lowercased(), personId: id, exerciseId: step.exerciseId, exerciseName: step.name,
            unit: plan.unit, weight: draft.weight, reps: step.hold ? 0 : draft.reps,
            durationSeconds: step.hold ? max(1, draft.seconds) : nil, loggedAt: now, routineRun: run)
        sets.append(set)
        send(WatchItem(key: set.key, login: login, set: set))
        if !place.logged.contains(place.index) {
            place.logged.append(place.index)
            place.changedAt = now
            places[id] = place
            tell(id)
        }
    }

    mutating func undo(_ id: Int) {
        guard let login = login, let set = undoable(id), let i = sets.firstIndex(of: set) else { return }
        sets[i].undone = true
        send(WatchItem(key: set.key, rev: 1, login: login, set: sets[i]))
    }

    /// Ready for the next set: the rest on screen is over.
    mutating func endRest(_ id: Int, now: Double) {
        if let rest = rest(id, now: now) { restCleared[id] = rest.startedAt }
    }

    mutating func go(to index: Int, for id: Int, now: Double) {
        guard let routine = routine(id), routine.steps.indices.contains(index), places[id]?.index != index else { return }
        places[id]?.index = index
        places[id]?.changedAt = now
        tell(id)
    }

    /// The workout is over: their routine, and the workout around it.
    mutating func finish(_ id: Int, now: Double) {
        guard let login = login else { return }
        endRoutine(id, now: now)
        finishedAt[id] = now
        send(WatchItem(key: "finish:\(UUID().uuidString)", login: login, finish: WatchFinish(personId: id, endedAt: now)))
        if personId == id, let other = training.first { personId = other.id }
    }

    mutating func setRunning(_ on: Bool, now: Double) {
        guard let login = login else { return }
        send(WatchItem(key: "running", rev: Int(now), login: login, running: WatchRunning(on: on, at: now)))
    }

    private mutating func endRoutine(_ id: Int, now: Double) {
        guard places[id] != nil else { return }
        places[id]?.changedAt = now
        tell(id, ended: now)
        places[id] = nil
    }

    private mutating func tell(_ id: Int, ended: Double? = nil) {
        guard let login = login, var place = places[id] else { return }
        place.rev += 1
        places[id] = place
        send(WatchItem(key: place.key, rev: place.rev, login: login, routine: WatchRoutine(
            personId: id, run: place.run, index: place.index, loggedSteps: place.logged,
            startedOnWatch: place.startedOnWatch, ended: ended)))
    }

    private mutating func send(_ item: WatchItem) {
        outbox.removeAll { $0.key == item.key }
        outbox.append(item)
    }

    // MARK: Times

    private static func iso(_ ms: Double) -> String {
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return format.string(from: Date(timeIntervalSince1970: ms / 1000))
    }

    private static func ms(_ iso: String?) -> Double? {
        guard let iso = iso else { return nil }
        let format = ISO8601DateFormatter()
        for options: ISO8601DateFormatter.Options in [[.withInternetDateTime, .withFractionalSeconds], .withInternetDateTime] {
            format.formatOptions = options
            if let date = format.date(from: iso) { return date.timeIntervalSince1970 * 1000 }
        }
        return nil
    }
}

/// Numbers as the app writes them.
enum Say {
    static func weight(_ value: Double) -> String {
        let cents = (value * 100).rounded() / 100
        return cents == cents.rounded() ? String(Int(cents)) : String(format: "%.2f", cents).replacingOccurrences(
            of: "0+$", with: "", options: .regularExpression)
    }

    static func clock(_ seconds: Int) -> String { String(format: "%d:%02d", seconds / 60, seconds % 60) }

    static func set(weight value: Double, reps: Int, seconds: Int?) -> String {
        if let seconds = seconds { return value > 0 ? "\(weight(value)) × \(clock(seconds))" : clock(seconds) }
        return "\(value > 0 ? weight(value) : "BW") × \(reps)"
    }
}
