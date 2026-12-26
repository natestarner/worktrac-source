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

    struct Exercise: Codable, Identifiable {
        let id: Int
        let name: String
        let hold: Bool
        let bodyweight: Bool
        let aliases: [String]
        let muscles: [String]
        /// The household has its own of the same name: never listed.
        var hidden: Bool?
    }

    /// One person's own numbers for an exercise.
    struct Numbers: Codable {
        let last: [SetFacts]
        let today: [SetFacts]
        /// The exercise they did after it last time.
        let then: Int?
    }

    struct Step: Codable {
        let stepId: Int?
        let exerciseId: Int
        let name: String
        let hold: Bool
        let bodyweight: Bool
        let target: String?
        /// How many sets the target is, and what each starts from: one entry per set, or the one that is for
        /// every set. Absent with no target, and from a page older than these.
        var sets: Int?
        var aims: [Aim]?
    }

    /// A blank half comes from last time.
    struct Aim: Codable, Equatable {
        let weight: Double?
        let reps: Int?
    }

    /// A set logged at a step of the run under way, by the page's name for it (watchSets.js#watchTempId).
    struct StepSet: Codable, Equatable {
        let id: String
        let stepId: Int
    }

    /// A timed routine, laid out for TimedRun.
    struct Play: Codable {
        struct Segment: Codable {
            enum Kind: String, Codable { case ready, step, rest }
            let kind: Kind
            let step: Int
            /// Nil when it waits for a tap.
            let seconds: Int?
        }

        struct Step: Codable {
            let stepId: Int?
            let exerciseId: Int
            let name: String
            let round: Int?
            let target: String?
            let hold: Bool
            /// What it saves.
            let weight: Double
            let unit: String
            let reps: Int
            let seconds: Int?
            let weightNotRecorded: Bool
            let repsNotRecorded: Bool
        }

        let segments: [Segment]
        let steps: [Step]

        /// About how long, from the steps that have a time.
        var minutes: Int? {
            let seconds = segments.filter { $0.kind != .ready }.compactMap(\.seconds).reduce(0, +)
            return seconds > 0 ? max(1, Int((Double(seconds) / 60).rounded())) : nil
        }
    }

    struct Routine: Codable, Identifiable {
        let id: Int
        let name: String
        /// Starting it asks who is in.
        let family: Bool
        let lastDone: Double?
        /// Empty on a timed one, which has `play`.
        let steps: [Step]
        let play: Play?
    }

    struct Active: Codable {
        let run: RoutineRun
        let index: Int
        let logged: [Int]
        var sets: [StepSet]?
        let timed: Timed?
    }

    struct Timed: Codable {
        let play: Play
        let state: TimedState
    }

    /// The workout under way on the iPhone, and the exercise it is at.
    struct Workout: Codable {
        let startedAt: Double
        let at: Double
        let exerciseId: Int
    }

    /// Exercises to choose from, under a heading.
    struct Choice: Codable {
        let title: String
        let ids: [Int]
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
        let workout: Workout?
        let lists: [Choice]
        let numbers: [Int: Numbers]
        let routines: [Routine]
    }

    let v: Int
    let at: Double
    let unit: String
    let activePersonId: Int?
    let exercises: [Exercise]
    let people: [Person]
}

/// Everything the Watch knows about the workouts in progress. Only the rules, so it needs no Watch to test:
/// the clock is always passed in, and PhoneLink does the sending.
///
/// The Watch works from the last plan alone. What was done here since is laid over it, because the page that
/// writes the plan is frozen while the iPhone is locked.
struct WatchWorkout: Codable {
    /// Where someone is in their workout.
    struct Place: Codable {
        /// Nil when they are training without a routine.
        var run: RoutineRun?
        var startedAt: Double
        var index = 0
        var logged: [Int] = []
        /// The exercise on screen when it isn't the routine's own.
        var exercise: Int?
        var timed: TimedRun?
        var startedOnWatch = false
        /// The iPhone's plan has had this workout in it, so its absence later means it ended there.
        var known = false
        var rev = 0
        var changedAt: Double

        var key: String? { run.map { "routine:\($0.key)" } }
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
    /// Nothing done for this long: they went home without finishing.
    static let forgottenAfter = 3 * 3_600_000.0

    // MARK: Reading

    var people: [WatchPlan.Person] { plan?.people ?? [] }
    var person: WatchPlan.Person? { people.first { $0.id == personId } ?? people.first }

    func person(_ id: Int) -> WatchPlan.Person? { people.first { $0.id == id } }

    /// Their routine, when it is one the Watch can still draw.
    func routine(_ id: Int) -> WatchPlan.Routine? {
        guard let run = places[id]?.run else { return nil }
        return person(id)?.routines.first { $0.id == run.routineId && !$0.steps.isEmpty }
    }

    /// The exercise they are on: the routine's, or the one they picked.
    func step(_ id: Int) -> WatchPlan.Step? {
        guard let place = places[id], place.timed == nil else { return nil }
        if let picked = place.exercise.flatMap(exercise) {
            return WatchPlan.Step(
                stepId: nil, exerciseId: picked.id, name: picked.name, hold: picked.hold, bodyweight: picked.bodyweight, target: nil)
        }
        guard let steps = routine(id)?.steps else { return nil }
        return steps[min(max(0, place.index), steps.count - 1)]
    }

    func exercise(_ id: Int) -> WatchPlan.Exercise? { plan?.exercises.first { $0.id == id } }

    func title(_ id: Int) -> String { places[id]?.run?.routineName ?? "Workout" }

    var training: [WatchPlan.Person] { people.filter { step($0.id) != nil || places[$0.id]?.timed != nil } }

    func last(_ id: Int, _ exerciseId: Int) -> [WatchPlan.SetFacts] { person(id)?.numbers[exerciseId]?.last ?? [] }

    /// Today's sets of an exercise: the plan's, plus those logged here that it doesn't have yet. The same
    /// set carries the same time in both.
    func today(_ id: Int, _ exerciseId: Int) -> [WatchPlan.SetFacts] {
        let since = finishedAt[id] ?? 0
        let mine = sets.filter { $0.personId == id && $0.exerciseId == exerciseId && $0.loggedAt > since }
        let planned = (person(id)?.numbers[exerciseId]?.today ?? [])
            .filter { fact in (fact.at ?? .infinity) > since && !mine.contains { Self.same($0.loggedAt, fact.at) } }
        return (planned + mine.filter { !$0.undone }.map {
            WatchPlan.SetFacts(weight: $0.weight, reps: $0.reps, seconds: $0.durationSeconds, at: $0.loggedAt)
        }).sorted { ($0.at ?? 0) < ($1.at ?? 0) }
    }

    /// The exercises of this workout with their sets, the latest first.
    func doneToday(_ id: Int) -> [(exerciseId: Int, sets: Int)] {
        let started = places[id]?.startedAt ?? 0
        let all = Set(sets.filter { $0.personId == id }.map(\.exerciseId))
            .union((person(id)?.numbers ?? [:]).filter { !$0.value.today.isEmpty }.keys)
        return all.compactMap { exercise -> (Int, Int, Double)? in
            let done = today(id, exercise).filter { ($0.at ?? 0) >= started - 1000 }
            return done.last.map { (exercise, done.count, $0.at ?? 0) }
        }.sorted { $0.2 > $1.2 }.map { ($0.0, $0.1) }
    }

    private static func same(_ a: Double, _ b: Double?) -> Bool { b.map { abs(a - $0) < 1000 } ?? false }

    /// What the next set starts from. The Log screen's own rule (utils/formulas.js#computePrefillDraft).
    func draft(_ id: Int) -> Draft {
        guard let step = step(id) else { return Draft(weight: 0, reps: 8, seconds: 30) }
        let done = today(id, step.exerciseId), last = last(id, step.exerciseId)
        let from = last.isEmpty ? done.last : last[min(done.count, last.count - 1)]
        // A set with a target starts at its target, every time (formulas.js#prefillWithTarget).
        let aim = aim(id)
        return Draft(weight: aim?.weight ?? from?.weight ?? 0, reps: aim?.reps ?? from?.reps ?? 8, seconds: from?.seconds ?? 30)
    }

    /// The next set's own target, or nil past the last of them (timedSteps.js#targetForNextSet).
    private func aim(_ id: Int) -> WatchPlan.Aim? {
        guard let step = step(id), let aims = step.aims, !aims.isEmpty else { return nil }
        let done = doneAt(step, id)
        if let count = step.sets, done >= count { return nil }
        return aims[min(done, aims.count - 1)]
    }

    /// Sets logged at a step of this run, here or on the iPhone.
    private func doneAt(_ step: WatchPlan.Step, _ id: Int) -> Int {
        guard let run = places[id]?.run, let stepId = step.stepId else { return 0 }
        let mine = sets.filter { $0.personId == id && $0.routineRun?.key == run.key }
        let active = person(id)?.active
        let planned = (active?.run.key == run.key ? active?.sets ?? [] : []).filter { set in
            set.stepId == stepId && !mine.contains { "optimistic-\($0.key)" == set.id }
        }
        return planned.count + mine.filter { $0.routineRun?.stepId == stepId && !$0.undone }.count
    }

    /// A step with a number of sets is done at that many; any other at its first (utils/routineProgress.js).
    private func isDone(_ index: Int, of routine: WatchPlan.Routine, _ id: Int) -> Bool {
        let step = routine.steps[index]
        guard let count = step.sets else { return places[id]?.logged.contains(index) == true }
        return doneAt(step, id) >= count
    }

    func setNumber(_ id: Int) -> Int { step(id).map { today(id, $0.exerciseId).count + 1 } ?? 1 }

    /// The rest someone is in, wherever their last set was logged.
    func rest(_ id: Int, now: Double) -> Rest? {
        guard let person = person(id), person.rest, places[id]?.timed == nil else { return nil }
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
        // Away on an exercise of their own: back to where they were.
        if place.exercise != nil, !isDone(min(max(0, place.index), routine.steps.count - 1), of: routine, id) { return place.index }
        return routine.steps.indices.first { $0 > place.index && !isDone($0, of: routine, id) }
    }

    /// As many sets of it as its target, or with none as last time, so what they want now is the next exercise.
    func isDone(_ id: Int) -> Bool {
        guard let step = step(id) else { return false }
        if let count = step.sets { return doneAt(step, id) >= count }
        let planned = last(id, step.exerciseId).count
        return planned > 0 && today(id, step.exerciseId).count >= planned
    }

    /// With no routine to say what is next: what they did after this one last time.
    func suggestion(_ id: Int) -> WatchPlan.Exercise? {
        guard routine(id) == nil, let step = step(id), let then = person(id)?.numbers[step.exerciseId]?.then,
              !doneToday(id).contains(where: { $0.exerciseId == then }) else { return nil }
        return exercise(then)
    }

    func summary(_ id: Int, now: Double) -> Summary {
        let done = doneToday(id)
        return Summary(
            seconds: Int(max(0, now - (places[id]?.startedAt ?? now)) / 1000), sets: done.reduce(0) { $0 + $1.sets }, exercises: done.count)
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
        for person in new.people { follow(person, at: new.at, waiting: waiting, now: now) }
        plan = new
        let oldest = now - Self.daysKept * 86_400_000
        sets.removeAll { set in set.loggedAt < oldest && !outbox.contains { $0.key == set.key } }
    }

    /// Where the iPhone says they are, unless they have moved on here since.
    private mutating func follow(_ person: WatchPlan.Person, at: Double, waiting: Set<String>, now: Double) {
        let id = person.id, held = places[id], finished = finishedAt[id] ?? 0
        if let held = held {
            let setWaiting = sets.contains { $0.personId == id && $0.loggedAt >= held.startedAt && waiting.contains($0.key) }
            if held.changedAt > at || held.key.map(waiting.contains) ?? setWaiting { return }
        }
        if let active = person.active {
            let started = Self.ms(active.run.startedAt) ?? at
            // Finished here a moment ago, and the iPhone hasn't heard.
            if started < finished { return }
            var place = held?.run?.key == active.run.key ? held! : Place(run: active.run, startedAt: started, changedAt: at)
            if place.index != active.index { place.exercise = nil }
            place.index = active.index
            place.logged = Array(Set(place.logged).union(active.logged)).sorted()
            if let timed = active.timed { place.timed = TimedRun(timed.play, state: timed.state) }
            place.known = true
            places[id] = place
            return
        }
        guard let workout = person.workout, workout.at > finished, now - workout.at < Self.forgottenAfter else {
            if held?.run != nil || held?.known == true { places[id] = nil }
            return
        }
        var place = held?.run == nil && held != nil ? held! : Place(startedAt: workout.startedAt, exercise: workout.exerciseId, changedAt: at)
        // A set logged on the iPhone after the last thing done here. Otherwise they may have moved on already.
        if workout.at > place.changedAt { place.exercise = workout.exerciseId }
        place.startedAt = min(place.startedAt, workout.startedAt)
        place.known = true
        places[id] = place
    }

    /// Drops workouts nobody finished.
    mutating func expire(now: Double) {
        for id in places.keys where now >= lapsesAt(id) { places[id] = nil }
    }

    /// When a workout counts as forgotten, if nothing more happens in it.
    func lapsesAt(_ id: Int) -> Double {
        let set = sets.last { $0.personId == id }?.loggedAt ?? 0
        return max(places[id]?.changedAt ?? 0, set) + Self.forgottenAfter
    }

    mutating func confirm(_ receipts: Set<String>) { outbox.removeAll { receipts.contains($0.receipt) } }

    // MARK: Training

    mutating func select(_ id: Int) { if person(id) != nil { personId = id } }

    /// Starts a routine for everyone in `ids`, each with a run of their own (START_ROUTINE_TOGETHER).
    mutating func start(_ routine: WatchPlan.Routine, for ids: [Int], now: Double) {
        let group = ids.count > 1 ? UUID().uuidString.lowercased() : nil
        for id in ids where person(id) != nil {
            // The one they were in, if any, ends by being replaced, as on the iPhone.
            endRoutine(id, now: now)
            let run = RoutineRun(
                key: UUID().uuidString.lowercased(), routineId: routine.id, routineName: routine.name,
                startedAt: Self.iso(now), groupKey: group)
            places[id] = Place(
                run: run, startedAt: now, timed: routine.play.map { TimedRun($0, at: now) }, startedOnWatch: true, changedAt: now)
            tell(id)
        }
        if let first = ids.first, !ids.contains(personId ?? -1) { personId = first }
    }

    /// Any exercise, with a routine or without one. One the routine has is its own step.
    mutating func pick(_ exerciseId: Int, for id: Int, now: Double) {
        guard exercise(exerciseId) != nil else { return }
        let steps = routine(id)?.steps ?? [], logged = places[id]?.logged ?? []
        let same = steps.indices.filter { steps[$0].exerciseId == exerciseId }
        if let index = same.first(where: { !logged.contains($0) }) ?? same.first {
            go(to: index, for: id, now: now)
            return
        }
        if places[id] == nil { places[id] = Place(startedAt: now, startedOnWatch: true, changedAt: now) }
        places[id]?.exercise = exerciseId
        places[id]?.changedAt = now
        endRest(id, now: now)
    }

    mutating func log(_ draft: Draft, for id: Int, now: Double) {
        guard let plan = plan, let login = login, let step = step(id), var place = places[id] else { return }
        var run = place.run
        run?.stepId = step.stepId
        let set = WatchSet(
            key: UUID().uuidString.lowercased(), personId: id, exerciseId: step.exerciseId, exerciseName: step.name,
            unit: plan.unit, weight: draft.weight, reps: step.hold ? 0 : draft.reps,
            durationSeconds: step.hold ? max(1, draft.seconds) : nil, loggedAt: now, routineRun: run)
        sets.append(set)
        send(WatchItem(key: set.key, login: login, set: set))
        place.changedAt = now
        let isNew = place.run != nil && place.exercise == nil && !place.logged.contains(place.index)
        if isNew { place.logged.append(place.index) }
        places[id] = place
        if isNew { tell(id) }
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
        guard let routine = routine(id), let place = places[id], routine.steps.indices.contains(index),
              place.index != index || place.exercise != nil else { return }
        places[id]?.index = index
        places[id]?.exercise = nil
        endRest(id, now: now)
        places[id]?.changedAt = now
        tell(id)
    }

    /// A tap in a timed routine.
    mutating func play(_ id: Int, now: Double, _ tap: (inout TimedRun, Double) -> Void) {
        guard var run = places[id]?.timed else { return }
        tap(&run, now)
        places[id]?.timed = run
        places[id]?.changedAt = now
        tell(id)
    }

    /// The end of a timed routine: what was done is saved, or nothing is, and the workout is over.
    mutating func finishTimed(_ id: Int, saving: Bool, now: Double) {
        guard let login = login, let place = places[id], let run = place.run, let timed = place.timed?.at(now) else { return }
        for set in saving ? timed.sets(for: id, run: run) : [] {
            sets.append(set)
            send(WatchItem(key: set.key, login: login, set: set))
        }
        finish(id, now: now)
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
        // Only the latest is worth sending. Its time can't be the `rev`: too big for an Int here (WatchItem).
        outbox.removeAll { $0.running != nil }
        send(WatchItem(key: "running:\(UUID().uuidString)", login: login, running: WatchRunning(on: on, at: now)))
    }

    /// What the Watch puts in Apple Health, told when it starts and again when it ends, so the iPhone doesn't
    /// save the same workout. Unlike `setRunning`, every one is worth sending.
    mutating func setRecording(from: Double, to: Double? = nil, outcome: WatchRecording.Outcome? = nil) {
        guard let login = login else { return }
        send(WatchItem(key: "recording:\(from)", rev: to == nil ? 0 : 1, login: login,
                       recording: WatchRecording(from: from, to: to, outcome: outcome)))
    }

    private mutating func endRoutine(_ id: Int, now: Double) {
        if places[id]?.run != nil { tell(id, ended: now) }
        places[id] = nil
    }

    private mutating func tell(_ id: Int, ended: Double? = nil) {
        guard let login = login, var place = places[id], let run = place.run, let key = place.key else { return }
        place.rev += 1
        places[id] = place
        send(WatchItem(key: key, rev: place.rev, login: login, routine: WatchRoutine(
            personId: id, run: run, index: place.index, loggedSteps: place.logged,
            startedOnWatch: place.startedOnWatch, ended: ended, timed: place.timed?.state)))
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
