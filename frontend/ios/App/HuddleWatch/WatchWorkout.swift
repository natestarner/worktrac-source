import Foundation

/// The iPhone's account of who is training and what they could do (frontend/src/utils/watchPlan.js).
struct WatchPlan: Codable {
    static let version = 1

    struct SetFacts: Codable, Hashable {
        var weight: Double
        var reps: Int
        var seconds: Int?
        /// When it was logged; only today's have one.
        var at: Double?
        /// The server's own, for one of today's that can be corrected from here.
        var id: Int?
        /// The one it was logged under, when that was here.
        var key: String?

        /// Done to get ready: no set number, and nothing for the sets after it to start from.
        var warmup: Bool?

        /// Not on Huddle's server yet, as far as this Watch has heard: here, or in the iPhone's queue.
        var waiting: Bool?

        /// The 0 in `weight` or `reps` means it wasn't recorded (a timed routine's round), and `took` is how long a
        /// rep exercise took, in seconds. Only today's have them, and only when they apply: an iPhone app from
        /// before them sends none, and the set reads as it did.
        var noWeight: Bool?
        var noReps: Bool?
        var took: Int?

        /// The step of the routine under way it was logged at, where the iPhone says. Only today's; an iPhone app
        /// from before it sends none, and one it has saved is still found by its id.
        var step: Int?

        var canChange: Bool { id != nil || key != nil }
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
        /// The drawing of it, among the app's own files.
        var image: String?
    }

    /// One person's own numbers for an exercise.
    struct Numbers: Codable {
        let last: [SetFacts]
        let today: [SetFacts]
        /// What they wrote to themselves about it.
        var note: String?
    }

    struct Step: Codable {
        let stepId: Int?
        let exerciseId: Int
        let name: String
        let hold: Bool
        let bodyweight: Bool
        let target: String?
        /// The routine's own note for this step.
        var note: String?
        /// How many sets the target is, and what each starts from: one entry per set, or the one that is for
        /// every set. Absent with no target, and from a page older than these.
        var sets: Int?
        var aims: [Aim]?
        /// In a superset or a circuit to go around: where its first step is. The same for each step in it.
        var loop: Int?
        /// In the routine's warm-up, so a set logged here is saved as a warm-up. Nil from a page older than this.
        var warmup: Bool?
        /// The routine's exercise and its other choices for this step, without the one they do.
        var others: [Other]?
    }

    /// Another exercise a step can be done with, and their target for it.
    struct Other: Codable {
        let exerciseId: Int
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
        /// The server's id, once the page has it.
        var setId: Int?
    }

    /// A timed routine, laid out for TimedRun.
    struct Play: Codable {
        struct Segment: Codable {
            enum Kind: String, Codable { case ready, step, rest }
            let kind: Kind
            let step: Int
            /// Nil when it waits for a tap.
            let seconds: Int?
            /// A rest that leads into the next circuit: what that one is called.
            var circuit: String?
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
            /// "Round 2 of 3" or "Set 2 of 3" in its own circuit, in a routine with several.
            var turn: String?
            /// The routine's own exercise here, when they do another instead.
            var written: Int?
            /// In the routine's warm-up, as `Step.warmup`.
            var warmup: Bool?
            /// What their review on the iPhone changed, so Save here saves what it shows: a round turned off or on, and
            /// a hold whose time was set there (it is `seconds`). An iPhone from before this says none of them.
            var off: Bool?
            var on: Bool?
            var timeSet: Bool?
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
        let lastDone: Double?
        /// The program it is next in. An iPhone from before programs doesn't say.
        var nextIn: String?
        /// The workout and week it is next as, which a run started here says with its sets, as one started on the iPhone does.
        var programWorkoutId: Int?
        var programWeek: Int?
        /// Empty on a timed one, which has `play`.
        let steps: [Step]
        let play: Play?
    }

    struct Active: Codable {
        let run: RoutineRun
        let index: Int
        let logged: [Int]
        var sets: [StepSet]?
        /// The iPhone takes swaps, so the routine's steps have every one made here. Absent from an older page.
        var swaps: Bool?
        let timed: Timed?
    }

    struct Timed: Codable {
        let play: Play
        let state: TimedState
        /// Other people are in it, so it is moved on from another device and only shown here.
        let follows: Bool?
        /// Who else is in it.
        var with: [String]?
        /// It runs on someone else's device, not on this iPhone.
        var joined: Bool?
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
    /// Whose Apple Health this iPhone and Watch keep, where they have said so in Huddle's settings.
    var wearer: Int?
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
        /// Another device moves the timed routine on; nothing here may.
        var follows: Bool?
        var with: [String]?
        var joined: Bool?
        /// Swapped here, by step, until the iPhone's plan has it.
        var swaps: [Int: Int]?
        /// When each was, and when they last went to another step, on either device: the later one wins on the iPhone.
        var swappedAt: [Int: Double]?
        var movedAt: Double?
        /// How things stood in its superset when each step was last left.
        var left: [Int: Left]?
        var startedOnWatch = false
        /// Where the Watch was when it was started here.
        var timeZone: String?
        /// The iPhone's plan has had this workout in it, so its absence later means it ended there.
        var known = false
        var rev = 0
        var changedAt: Double

        var key: String? { run.map { "routine:\($0.key)" } }
    }

    /// Sets logged so far at a step, and in the whole superset it is in.
    struct Left: Codable, Equatable {
        let here: Int
        let all: Int
    }

    struct Rest: Equatable {
        let startedAt: Double
        let target: Double

        /// Milliseconds into it.
        func elapsed(_ now: Double) -> Double { max(0, now - startedAt) }
        func isUp(_ now: Double) -> Bool { elapsed(now) >= target * 1000 }
        var upAt: Double { startedAt + target * 1000 }
    }

    /// The numbers of a set. Held to what one can be when it is made and whenever it changes, never as it is saved: the numbers
    /// in the boxes are the ones sent.
    struct Draft: Codable, Equatable {
        private(set) var weight: Double
        private(set) var reps: Int
        private(set) var seconds: Int
        /// No weight is known for an exercise that is done with one: it was never logged, and has no target. The
        /// box then shows no number and Log set asks for it, as on the iPhone (log-entry.md, "What blank means").
        /// Optional: what an app from before it stored has none.
        private var asksWeight: Bool?

        init(weight: Double, reps: Int, seconds: Int, needsWeight: Bool = false) {
            // The boxes, and the database, have two decimals.
            self.weight = min(WatchWorkout.maxWeight, max(0, (weight * 100).rounded() / 100))
            self.reps = min(WatchWorkout.maxReps, max(0, reps))
            self.seconds = max(1, seconds)
            self.asksWeight = needsWeight ? true : nil
        }

        /// Nothing to log yet: the weight has to be given first. A 0 that was turned to or typed is a weight.
        var needsWeight: Bool { asksWeight == true }

        init(_ set: WatchSet) { self.init(weight: set.weight, reps: set.reps, seconds: set.durationSeconds ?? 30) }
        init(_ edit: WatchEdit) { self.init(weight: edit.weight, reps: edit.reps, seconds: edit.durationSeconds ?? 30) }

        /// A set to correct.
        init(_ fact: WatchPlan.SetFacts) { self.init(weight: fact.weight, reps: fact.reps, seconds: fact.seconds ?? 30) }

        enum Field { case weight, reps, seconds }

        /// The crown, or a swipe with VoiceOver, turned this many clicks.
        func turned(_ field: Field, by clicks: Int, for person: WatchPlan.Person) -> Draft {
            Draft(
                weight: field == .weight ? weight + Double(clicks) * person.weightStep : weight,
                reps: field == .reps ? reps + clicks : reps,
                seconds: field == .seconds ? seconds + clicks * person.secondsStep : seconds,
                needsWeight: field != .weight && needsWeight)
        }

        /// The set in one line, as the dimmed screen says it.
        func said(hold: Bool) -> String {
            needsWeight ? "– × \(reps)" : Say.set(weight: weight, reps: reps, seconds: hold ? seconds : nil)
        }

        /// The box's own text.
        func shown(_ field: Field) -> String {
            switch field {
            case .weight: return needsWeight ? "–" : Say.weight(weight)
            case .reps: return "\(reps)"
            case .seconds: return Say.clock(seconds)
            }
        }
    }

    /// One number being typed on the number pad.
    struct Pad: Equatable {
        let field: Draft.Field
        let from: Draft
        /// Nil until a key is pressed: the first one replaces the number.
        private(set) var typed: String?

        init(_ field: Draft.Field, from: Draft) { (self.field, self.from) = (field, from) }

        /// Whole digits a number can have. A time is h:mm:ss, filled from the right.
        private var most: Int { field == .weight ? 4 : field == .reps ? 3 : 5 }

        mutating func press(_ key: Character) {
            let now = typed == "0" && key != "." ? "" : typed ?? ""
            let parts = now.split(separator: ".", omittingEmptySubsequences: false)
            if key == "." {
                if field == .weight, parts.count < 2 { typed = now.isEmpty ? "0." : now + "." }
            } else if parts.count == 2 ? parts[1].count < 2 : now.count < most {
                typed = now + String(key)
            }
        }

        /// The last digit. Before anything is typed, the last of the number that was there.
        mutating func delete() {
            let whole = field == .seconds ? String(from.shown(field).filter(\.isNumber).drop { $0 == "0" }) : from.shown(field)
            typed = String((typed ?? whole).dropLast())
        }

        /// Nothing typed, or all of it deleted: the number from before stays.
        var isEmpty: Bool { (typed ?? "").isEmpty }

        var shown: String {
            guard let typed = typed, !typed.isEmpty else { return from.shown(field) }
            guard field == .seconds else { return typed }
            let (hours, minutes, seconds) = Self.clock(typed)
            return hours > 0 ? String(format: "%d:%02d:%02d", hours, minutes, seconds) : String(format: "%d:%02d", minutes, seconds)
        }

        /// What 1:75 is on a clock, where that isn't what they typed.
        var means: String? {
            guard field == .seconds, let draft = draft, draft.shown(field) != shown else { return nil }
            return draft.shown(field)
        }

        /// The numbers with this one in them. Nil for a hold of no time, which can't be saved.
        var draft: Draft? {
            guard let typed = typed, !typed.isEmpty else { return from }
            switch field {
            case .weight: return Draft(weight: Double(typed) ?? from.weight, reps: from.reps, seconds: from.seconds)
            case .reps: return Draft(weight: from.weight, reps: Int(typed) ?? from.reps, seconds: from.seconds, needsWeight: from.needsWeight)
            case .seconds:
                let (hours, minutes, seconds) = Self.clock(typed), total = hours * 3600 + minutes * 60 + seconds
                return total > 0 ? Draft(weight: from.weight, reps: from.reps, seconds: total, needsWeight: from.needsWeight) : nil
            }
        }

        private static func clock(_ digits: String) -> (Int, Int, Int) {
            let n = Int(digits) ?? 0
            return (n / 10_000, n / 100 % 100, n % 100)
        }
    }

    /// Numbers they have changed for the set to log next, and the exercise they are for.
    struct Typed: Equatable {
        let spot: String
        let draft: Draft
    }

    /// One line of the workout they are in.
    struct Row: Equatable {
        let index: Int?
        let exerciseId: Int
        let name: String
        let sets: Int
        /// How many the routine asks for.
        let of: Int?
        let isDone: Bool
        let isCurrent: Bool
        /// Today's sets there, in the order done: the line lists them under the exercise's name, so the whole
        /// workout can be read in one place (Nate, 2026-12-30: "I can't see all of the session/workout logs").
        var done: [WatchPlan.SetFacts] = []

        /// What the line says under its sets. They say how many there are, so only what they can't: how far along
        /// it is while the routine asks for more, and before the first set whether it is the one they are on.
        var progress: String? {
            if let of = of, sets <= of, done.isEmpty || sets < of { return "\(sets) of \(of) \(of == 1 ? "set" : "sets")" }
            if !done.isEmpty { return nil }
            if sets > 0 { return "\(sets) \(sets == 1 ? "set" : "sets")" }
            return isCurrent ? "Now" : "Not started"
        }

        var line: Line { Line(index: index, exerciseId: exerciseId) }

        /// A tap on a finished exercise opens its sets and goes nowhere: with the numbers in the list, a tap on them
        /// is to put one right, not to log another (Nate, 2026-12-30). The one they are on, and one not finished,
        /// take them to its set as before; so does one with a check and no set of its own to show.
        var opensSets: Bool { isDone && !isCurrent && !done.isEmpty }
    }

    /// A line of the workout's list, by where a tap on it goes.
    struct Line: Hashable {
        let index: Int?
        let exerciseId: Int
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
    /// Corrections to sets logged elsewhere, by the set's id. Optional: one stored earlier has none.
    private var edits: [Int: WatchEdit]?
    private var editRevs: [Int: Int]?
    /// Sets logged here that the iPhone's plan has had, and since when it no longer does.
    private var seen: Set<String>?
    private var gone: [String: Double]?
    /// Numbers of a set logged here that were corrected here since, until the iPhone shows the new ones.
    private var replaced: [String: [Draft]]?
    /// Keys of what the iPhone has stored and the server doesn't have.
    private var unsaved: Set<String>?

    /// As the page counts it (utils/restTarget.js): past this they have wandered off.
    static let restCeiling = 600_000.0
    static let maxWeight = 9999.99
    static let maxReps = 999
    static let alternativesShown = 12
    /// How long Undo stays on the log screen. After that the set is under the exercise's name.
    static let undoFor = 10_000.0
    /// The page's own list loses a set for a moment while it syncs. Longer than this, it was deleted there.
    static let goneAfter = 10_000.0
    static let daysKept = 0.5
    /// Nothing done for this long: they went home without finishing.
    static let forgottenAfter = 3 * 3_600_000.0
    /// The iPhone opens Huddle here for a workout it has just started, and the plan that says which follows over the
    /// air. Until it lands nobody is training, and the list of routines showed for a moment before the routine did
    /// (Nate, 2026-12-29). For this long the Watch waits instead. After it no plan is coming, and what is here is shown.
    static let openWait = 5_000.0

    /// Whether to wait for the iPhone's plan rather than show what is here. `openedAt`: when the iPhone opened Huddle
    /// here for a workout, if it did. Times in milliseconds.
    static func waitsForPlan(openedAt: Double?, now: Double, training: Bool) -> Bool {
        guard let openedAt = openedAt, !training else { return false }
        return now >= openedAt && now - openedAt < openWait
    }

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
        guard let routine = routine(id) else { return nil }
        return step(min(max(0, place.index), routine.steps.count - 1), of: routine, id)
    }

    /// The exercise of a line of the workout's list as it would be on screen, without going there, so its sets can be
    /// put right from the list. Nil once the line is some other exercise's.
    func step(at line: Line, _ id: Int) -> WatchPlan.Step? {
        var there = self
        there.go(line, for: id, now: 0)
        guard let step = there.step(id), step.exerciseId == line.exerciseId else { return nil }
        return step
    }

    /// What a set's screens work on: the line whose sets are open, and with none the exercise they are on.
    func step(in line: Line?, _ id: Int) -> WatchPlan.Step? {
        guard let line = line else { return step(id) }
        return step(at: line, id)
    }

    /// The set they would log next at a line, as the button there will say it: "Log set 4", "Log set 2 of 3".
    func nextSet(at line: Line, _ id: Int) -> (number: Int, of: Int?) {
        var there = self
        there.go(line, for: id, now: 0)
        return (there.setNumber(id), there.goal(id))
    }

    /// One of the routine's steps as it is today, by the page's own rule (utils/stepAlternatives.js): the same step, and
    /// sets logged at it before a swap still count. Their own target for what they do instead, or else the sets and reps
    /// of the routine's and never its weight.
    private func step(_ index: Int, of routine: WatchPlan.Routine, _ id: Int) -> WatchPlan.Step {
        let own = routine.steps[index]
        guard let other = places[id]?.swaps?[index].flatMap(exercise), other.id != own.exerciseId else { return own }
        let theirs = own.others?.first { $0.exerciseId == other.id }
        let carried = own.hold == other.hold ? own.aims?.map { WatchPlan.Aim(weight: nil, reps: $0.reps) } : nil
        return WatchPlan.Step(
            stepId: own.stepId, exerciseId: other.id, name: other.name, hold: other.hold, bodyweight: other.bodyweight, target: nil,
            note: own.note, sets: theirs == nil ? own.sets : theirs?.sets, aims: theirs == nil ? carried : theirs?.aims, loop: own.loop,
            warmup: own.warmup, others: own.others)
    }

    /// What the routine has for the step on screen, without the exercise they do: its own first, then its other choices.
    func options(_ id: Int) -> [WatchPlan.Exercise] {
        guard let index = index(id), let own = routine(id)?.steps[index], let now = step(id)?.exerciseId else { return [] }
        return ([own.exerciseId] + (own.others ?? []).map(\.exerciseId)).filter { $0 != now }.compactMap(exercise)
    }

    /// On an exercise of their own that is one of the routine's for the step they left, still to do: a set of it is that
    /// step's, as on the iPhone (LogTab's `standIn`).
    private func standsIn(_ id: Int) -> Int? {
        guard let place = places[id], let picked = place.exercise, let routine = routine(id) else { return nil }
        let index = min(max(0, place.index), routine.steps.count - 1), own = routine.steps[index]
        guard own.stepId != nil, !isDone(index, id), !steps(id).contains(where: { $0.exerciseId == picked }),
              own.exerciseId == picked || own.others?.contains(where: { $0.exerciseId == picked }) == true else { return nil }
        return index
    }

    private func steps(_ id: Int) -> [WatchPlan.Step] {
        routine(id).map { routine in routine.steps.indices.map { step($0, of: routine, id) } } ?? []
    }

    /// The routine's step on screen, or nil on an exercise of their own.
    private func index(_ id: Int) -> Int? {
        guard let place = places[id], place.exercise == nil, let routine = routine(id) else { return nil }
        return min(max(0, place.index), routine.steps.count - 1)
    }

    /// Their workout, in order: the routine's exercises, then any others they have done or are at.
    func rows(_ id: Int) -> [Row] {
        guard let place = places[id], place.timed == nil else { return [] }
        var rows = steps(id).enumerated().map { i, step in
            Row(index: i, exerciseId: step.exerciseId, name: step.name, sets: setsAt(i, id), of: step.sets, isDone: isDone(i, id),
                isCurrent: place.exercise == nil && i == place.index, done: listedAt(i, id))
        }
        // Then everything else done in this workout, in the order it was first done, as the iPhone lists today's:
        // an exercise that isn't in the routine, and sets of one that is which were not logged at its step (done
        // before the routine began, or at a step since swapped to something else). Last, one picked and not begun.
        let began = min(place.startedAt, person(id)?.workout?.startedAt ?? .infinity) - 1000
        var others: [(exerciseId: Int, done: [WatchPlan.SetFacts])] = Set(sets.filter { $0.personId == id }.map(\.exerciseId))
            .union((person(id)?.numbers ?? [:]).filter { !$0.value.today.isEmpty }.keys)
            .compactMap { exerciseId in
                let listed = rows.filter { $0.exerciseId == exerciseId }.flatMap(\.done)
                let left = today(id, exerciseId).filter { ($0.at ?? began + 1000) >= began && !listed.contains($0) }
                return left.isEmpty ? nil : (exerciseId, left)
            }
            .sorted { ($0.done[0].at ?? 0, $0.exerciseId) < ($1.done[0].at ?? 0, $1.exerciseId) }
        if let now = place.exercise, !others.contains(where: { $0.exerciseId == now }), !rows.contains(where: { $0.exerciseId == now }) {
            others.append((now, []))
        }
        for (exerciseId, done) in others {
            guard let exercise = exercise(exerciseId) else { continue }
            rows.append(Row(index: nil, exerciseId: exerciseId, name: exercise.name, sets: done.count, of: nil,
                            isDone: !done.isEmpty && place.exercise != exerciseId, isCurrent: place.exercise == exerciseId, done: done))
        }
        return rows
    }

    /// Nothing of the routine left, so finishing needs no question.
    func isAllDone(_ id: Int) -> Bool {
        let steps = steps(id)
        return !steps.isEmpty && steps.indices.allSatisfy { isDone($0, id) }
    }

    /// What to do instead today: the same muscles, the ones they have done before first.
    func alternatives(_ id: Int) -> [WatchPlan.Exercise] {
        guard let step = step(id), let muscles = exercise(step.exerciseId)?.muscles, !muscles.isEmpty else { return [] }
        let inWorkout = Set(rows(id).map(\.exerciseId))
        let offered = Set(options(id).map(\.id))
        let same = (plan?.exercises ?? []).filter {
            $0.hidden != true && !offered.contains($0.id) && !inWorkout.contains($0.id) && !$0.muscles.isEmpty && $0.muscles.first == muscles.first
        }
        let known = same.filter { !last(id, $0.id).isEmpty }
        return Array((known + same.filter { last(id, $0.id).isEmpty }).prefix(Self.alternativesShown))
    }

    /// What they, and their routine, say about the exercise on screen.
    func notes(_ id: Int) -> (own: String?, routine: String?) {
        guard let step = step(id) else { return (nil, nil) }
        return (person(id)?.numbers[step.exerciseId]?.note, step.note)
    }

    func exercise(_ id: Int) -> WatchPlan.Exercise? { plan?.exercises.first { $0.id == id } }

    func title(_ id: Int) -> String { places[id]?.run?.routineName ?? "Workout" }

    func isTraining(_ id: Int) -> Bool { step(id) != nil || places[id]?.timed != nil }
    var training: [WatchPlan.Person] { people.filter { isTraining($0.id) } }

    /// Whether one of the iPhone's alerts is about a timed routine this Watch has on screen, whose changes it taps for
    /// itself (Nate, 2026-12-29). `kind` and `personId` are what the page put in it (lib/native/notifications.js): a step's
    /// names nobody when several people are in the routine, and then the Watch only follows it.
    func plays(_ kind: String?, personId: Int?) -> Bool {
        guard kind == "step" || kind == "rest" else { return false }
        guard let id = personId else { return kind == "step" && places.values.contains { $0.timed != nil && $0.follows == true } }
        return places[id]?.timed != nil
    }

    func last(_ id: Int, _ exerciseId: Int) -> [WatchPlan.SetFacts] { person(id)?.numbers[exerciseId]?.last ?? [] }

    /// Today's sets of an exercise: the plan's, plus those logged here that it doesn't have yet.
    func today(_ id: Int, _ exerciseId: Int) -> [WatchPlan.SetFacts] {
        let since = finishedAt[id] ?? 0
        let mine = sets.filter { $0.personId == id && $0.exerciseId == exerciseId && $0.loggedAt > since }
        let theirs = person(id)?.numbers[exerciseId]?.today ?? []
        let pairs = found(in: theirs, id, exerciseId), ours = Set(pairs.values)
        // One without a time is as old as its workout, which may be the one that ended here.
        let started = person(id)?.workout?.startedAt ?? plan?.at ?? 0
        let planned = theirs.indices.filter { (theirs[$0].at ?? started) > since && !ours.contains($0) }.map { theirs[$0] }
            .compactMap { fact -> WatchPlan.SetFacts? in
                guard let edit = fact.id.flatMap({ edits?[$0] }) else { return fact }
                return edit.deleted ? nil : WatchPlan.SetFacts(
                    weight: edit.weight, reps: edit.reps, seconds: edit.durationSeconds, at: fact.at, id: fact.id,
                    warmup: fact.warmup, waiting: isWaiting(Self.editKey(edit.setId)) ? true : fact.waiting, step: fact.step)
            }
        return (planned + mine.filter { !$0.undone }.map { set in
            // The iPhone knows better once it has the set: the mark comes off there.
            let fact = pairs[set.key].map { theirs[$0] }
            return WatchPlan.SetFacts(
                weight: set.weight, reps: set.reps, seconds: set.durationSeconds, at: set.loggedAt, key: set.key,
                warmup: fact == nil ? set.warmup : fact?.warmup, waiting: isWaiting(set.key) ? true : fact?.waiting,
                noWeight: set.weightNotRecorded == true ? true : nil, noReps: set.repsNotRecorded == true ? true : nil,
                took: set.durationSeconds == nil ? set.elapsedSeconds : nil)
        }).sorted { ($0.at ?? 0) < ($1.at ?? 0) }
    }

    /// The ones like those a step is for: warm-ups at one in the routine's warm-up, all the others elsewhere.
    private func own(_ sets: [WatchPlan.SetFacts], _ step: WatchPlan.Step) -> [WatchPlan.SetFacts] {
        sets.filter { ($0.warmup == true) == (step.warmup == true) }
    }

    /// Today's sets of an exercise as its page lists them: the newest at the top, as on the iPhone, each keeping the
    /// name its order gave it, so "Set 3" is above "Set 1" (Nate, 2026-12-30: the Watch had them the other way up).
    func listed(_ id: Int, _ exerciseId: Int) -> [(name: String, fact: WatchPlan.SetFacts)] {
        today(id, exerciseId).reversed().map { (name(of: $0, id, exerciseId), $0) }
    }

    /// "Set 2", or "Warm-up", which has no number, as on the Log screen.
    func name(of fact: WatchPlan.SetFacts, _ id: Int, _ exerciseId: Int) -> String {
        if fact.warmup == true { return "Warm-up" }
        return "Set \((today(id, exerciseId).filter { $0.warmup != true }.firstIndex(of: fact) ?? 0) + 1)"
    }

    /// Still here, or on the iPhone and not yet saved.
    private func isWaiting(_ key: String) -> Bool { outbox.contains { $0.key == key } || unsaved?.contains(key) == true }

    /// The exercises of this workout with their sets, the latest first. A warm-up is not one of the sets.
    func doneToday(_ id: Int) -> [(exerciseId: Int, sets: Int)] {
        let started = places[id]?.startedAt ?? 0
        let all = Set(sets.filter { $0.personId == id }.map(\.exerciseId))
            .union((person(id)?.numbers ?? [:]).filter { !$0.value.today.isEmpty }.keys)
        return all.compactMap { exercise -> (Int, Int, Double)? in
            let done = today(id, exercise).filter { ($0.at ?? 0) >= started - 1000 }
            return done.last.map { (exercise, done.filter { $0.warmup != true }.count, $0.at ?? 0) }
        }.sorted { $0.2 > $1.2 }.map { ($0.0, $0.1) }
    }

    /// Which of the plan's sets were logged here, by their key. The same set carries the same time in both. One
    /// the iPhone knows only from History has no time: then it is the first with the same numbers.
    private func found(in facts: [WatchPlan.SetFacts], _ id: Int, _ exerciseId: Int) -> [String: Int] {
        let mine = sets.filter { $0.personId == id && $0.exerciseId == exerciseId }
        var found: [String: Int] = [:], taken: Set<Int> = []
        func pair(_ set: WatchSet, _ isIt: (WatchPlan.SetFacts) -> Bool) {
            guard found[set.key] == nil, let i = facts.indices.first(where: { !taken.contains($0) && isIt(facts[$0]) }) else { return }
            found[set.key] = i
            taken.insert(i)
        }
        for set in mine { pair(set) { Self.same(set.loggedAt, $0.at) } }
        // Never one the iPhone hasn't even heard of.
        let known = mine.filter { set in !outbox.contains { $0.key == set.key && $0.rev == 0 } }
        for set in known {
            pair(set) { $0.at == nil && abs($0.weight - set.weight) < 0.005 && $0.reps == set.reps && $0.seconds == set.durationSeconds }
        }
        // Corrected here: the iPhone still has the numbers from before.
        for set in known where set.rev != nil { pair(set) { $0.at == nil } }
        return found
    }

    private static func same(_ a: Double, _ b: Double?) -> Bool { b.map { abs(a - $0) < 1000 } ?? false }

    /// Which exercise someone is on, as a place their changed numbers belong to.
    func spot(_ id: Int) -> String { "\(id)-\(places[id]?.index ?? 0)-\(step(id)?.exerciseId ?? 0)" }

    /// The numbers on screen, and the ones Log set saves: theirs, or what the set starts from.
    func numbers(_ id: Int, _ typed: Typed?) -> Draft {
        guard let typed = typed, typed.spot == spot(id) else { return draft(id) }
        return typed.draft
    }

    /// The same set in today's, wherever it is now: one before it may have been deleted on the iPhone.
    func find(_ fact: WatchPlan.SetFacts, _ id: Int, _ exerciseId: Int) -> WatchPlan.SetFacts? {
        let sets = today(id, exerciseId)
        // One logged here gets the server's id later. Its time stays.
        return sets.first { (fact.id != nil && $0.id == fact.id) || (fact.key != nil && $0.key == fact.key) }
            ?? sets.first { Self.same(fact.at ?? .infinity, $0.at) }
    }

    /// What the next set starts from. The Log screen's own rule (utils/formulas.js#computePrefillDraft).
    func draft(_ id: Int) -> Draft {
        guard let step = step(id) else { return Draft(weight: 0, reps: 8, seconds: 30) }
        var done = own(today(id, step.exerciseId), step), last = own(last(id, step.exerciseId), step)
        // Never warmed up with it before: from their other sets.
        if step.warmup == true, done.isEmpty, last.isEmpty { (done, last) = (today(id, step.exerciseId), self.last(id, step.exerciseId)) }
        let from = last.isEmpty ? done.last : last[min(done.count, last.count - 1)]
        // A number that wasn't recorded is unknown, never one to offer: today's latest set that has it, each by itself.
        let weight = from.flatMap { $0.noWeight == true ? nil : $0.weight } ?? done.last { $0.noWeight != true }?.weight
        let reps = from.flatMap { $0.noReps == true ? nil : $0.reps } ?? done.last { $0.noReps != true }?.reps
        // A set with a target starts at its target, every time (formulas.js#prefillWithTarget).
        let aim = aim(id)
        // Never done, and no target: there is no weight to offer, so it is asked for, as on the iPhone. An exercise
        // past the plan's limit has no numbers either, and asking is right there too. Reps still start at 8.
        let asks = aim?.weight == nil && weight == nil && !step.bodyweight && !step.hold
        return Draft(weight: aim?.weight ?? weight ?? 0, reps: aim?.reps ?? reps ?? 8, seconds: from?.seconds ?? 30, needsWeight: asks)
    }

    /// The next set's own target. A set past the last of them opens at the last target, as the iPhone's does
    /// (Nate, 2026-12-29; formulas.js#prefillWithTarget): the half it leaves blank still comes from last time.
    private func aim(_ id: Int) -> WatchPlan.Aim? {
        guard let i = index(id), let step = step(id), let aims = step.aims, !aims.isEmpty else { return nil }
        return aims[min(doneAt(i, id), aims.count - 1)]
    }

    /// Sets logged at a step of this run, here or on the iPhone.
    private func doneAt(_ index: Int, _ id: Int) -> Int {
        let steps = steps(id)
        guard let run = places[id]?.run, steps.indices.contains(index) else { return 0 }
        guard let stepId = steps[index].stepId else { return today(id, steps[index].exerciseId).count }
        let mine = sets.filter { $0.personId == id && $0.routineRun?.key == run.key }
        let active = person(id)?.active
        let planned = (active?.run.key == run.key ? active?.sets ?? [] : []).filter { set in
            set.stepId == stepId && !mine.contains { "optimistic-\($0.key)" == set.id } && set.setId.flatMap { edits?[$0]?.deleted } != true
        }
        return planned.count + mine.filter { $0.routineRun?.stepId == stepId && !$0.undone }.count
    }

    /// Today's sets to list under a step of the routine: the ones its count is of, so the two never disagree. A step
    /// with no number of sets, whose exercise is in the routine once, has all of today's of that exercise. Any other
    /// has those logged at it. A set is only ever under its own exercise's name: one logged at a step since swapped
    /// to something else still counts there (Nate, 2026-12-29), and is listed with the rest of the workout below.
    private func listedAt(_ index: Int, _ id: Int) -> [WatchPlan.SetFacts] {
        let step = steps(id)[index], all = today(id, step.exerciseId)
        guard let stepId = step.stepId, step.sets != nil || isRepeated(step.exerciseId, id) else { return all }
        return all.filter { self.stepId(of: $0, id) == stepId }
    }

    /// The step of this run one of today's sets was logged at: the Watch's own knows, the iPhone says for the
    /// others, and an iPhone app from before it did still gives the saved ones away by their id.
    private func stepId(of fact: WatchPlan.SetFacts, _ id: Int) -> Int? {
        guard let run = places[id]?.run else { return nil }
        if let key = fact.key, let mine = sets.first(where: { $0.personId == id && $0.key == key }) {
            return mine.routineRun?.key == run.key ? mine.routineRun?.stepId : nil
        }
        guard let active = person(id)?.active, active.run.key == run.key else { return nil }
        if let step = fact.step { return step }
        guard let setId = fact.id else { return nil }
        return active.sets?.first { $0.setId == setId }?.stepId
    }

    /// The routine has it more than once, so today's sets don't say which of them they were for.
    private func isRepeated(_ exerciseId: Int, _ id: Int) -> Bool { steps(id).filter { $0.exerciseId == exerciseId }.count > 1 }

    /// The sets to show for a step.
    private func setsAt(_ index: Int, _ id: Int) -> Int {
        let step = steps(id)[index]
        let here = doneAt(index, id)
        return step.sets != nil || isRepeated(step.exerciseId, id) ? here : max(here, own(today(id, step.exerciseId), step).count)
    }

    /// A step with a number of sets is done at that many; any other at its first (utils/routineProgress.js).
    private func isDone(_ index: Int, _ id: Int) -> Bool {
        guard let count = steps(id)[index].sets else { return places[id]?.logged.contains(index) == true }
        return doneAt(index, id) >= count
    }

    /// The set to log now: counted at this step where the routine says how many, otherwise all of today's.
    func setNumber(_ id: Int) -> Int {
        guard let step = step(id) else { return 1 }
        if step.sets != nil, let i = index(id) { return doneAt(i, id) + 1 }
        return own(today(id, step.exerciseId), step).count + 1
    }

    /// How many the routine asks for, until they are done.
    func goal(_ id: Int) -> Int? {
        guard let of = step(id)?.sets, setNumber(id) <= of else { return nil }
        return of
    }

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

    /// The one logged a moment ago, which the log screen offers to take back.
    func undoableNow(_ id: Int, now: Double) -> WatchSet? {
        guard let set = undoable(id), now - set.loggedAt < Self.undoFor, set.exerciseId == step(id)?.exerciseId else { return nil }
        return set
    }

    /// The steps of the superset or circuit a step is in, where there is one to go around (utils/routineLoops.js).
    private func loop(_ index: Int, _ id: Int) -> [Int]? {
        let steps = steps(id)
        guard steps.indices.contains(index), let first = steps[index].loop else { return nil }
        let all = steps.indices.filter { steps[$0].loop == first }
        return all.count > 1 ? all : nil
    }

    /// Where Next goes around it: the next one with rounds left. `ready` when this one isn't behind it. Nil once nothing was
    /// logged in it since last time around, so stepping through a routine always gets to its end.
    private func around(_ id: Int) -> (next: Int?, ready: Bool)? {
        guard let here = index(id), let loop = loop(here, id), let at = loop.firstIndex(of: here) else { return nil }
        let left = places[id]?.left?[here], own = doneAt(here, id)
        guard loop.reduce(0, { $0 + doneAt($1, id) }) > left?.all ?? 0 else { return nil }
        let others = (loop[(at + 1)...] + loop[..<at]).filter { !isDone($0, id) }
        let isReady = own > left?.here ?? 0 && own >= others.map { doneAt($0, id) }.min() ?? 0
        return (others.first, isReady)
    }

    /// Whether the set just logged starts the rest: in a superset, only when it ends a round or is the same exercise again.
    private func rests(after index: Int, _ id: Int) -> Bool {
        guard let loop = loop(index, id), index != loop.last else { return true }
        let own = doneAt(index, id), fewest = loop.filter { $0 != index }.map { doneAt($0, id) }.min() ?? 0
        return fewest >= own || own - fewest > 1
    }

    /// Before they go on to another step.
    private mutating func leave(_ index: Int, _ id: Int) {
        guard let loop = loop(index, id), var left = places[id].map({ $0.left ?? [:] }) else { return }
        left[index] = Left(here: doneAt(index, id), all: loop.reduce(0) { $0 + doneAt($1, id) })
        places[id]?.left = left
    }

    /// Around the superset they are in. Otherwise forward only, past steps already done, like the page's own Next
    /// (utils/routineProgress.js).
    func nextIndex(_ id: Int) -> Int? {
        guard let place = places[id] else { return nil }
        let steps = steps(id), here = min(max(0, place.index), steps.count - 1)
        // Away on an exercise of their own: back to where they were.
        if place.exercise != nil, !steps.isEmpty, !isDone(here, id) { return here }
        return around(id)?.next ?? steps.indices.first { $0 > here && !isDone($0, id) }
    }

    /// As many sets of it as its target, or with none as last time, so what they want now is the next exercise.
    /// In a superset, one set of it.
    func isDone(_ id: Int) -> Bool {
        guard let step = step(id) else { return false }
        if around(id)?.ready == true { return true }
        if let count = step.sets { return setNumber(id) > count }
        let planned = own(last(id, step.exerciseId), step).count
        guard planned > 0 else { return false }
        if let i = index(id), isRepeated(step.exerciseId, id) {
            let times = steps(id).filter { $0.exerciseId == step.exerciseId && ($0.warmup == true) == (step.warmup == true) }.count
            return doneAt(i, id) >= (planned + times - 1) / times
        }
        return own(today(id, step.exerciseId), step).count >= planned
    }

    /// The wearer is in it, or it is being logged on this Watch. Otherwise it is someone else's workout, going on
    /// on the iPhone, and nothing for this Watch to run or to put in the wearer's Apple Health.
    var isForThisWatch: Bool {
        training.contains { person in
            guard let wearer = plan?.wearer, person.id != wearer, let place = places[person.id] else { return true }
            return place.startedOnWatch || sets.contains { $0.personId == person.id && $0.loggedAt >= place.startedAt }
        }
    }

    /// Whether what this Watch measures now belongs in its wearer's Apple Health.
    var wearerIsTraining: Bool { plan?.wearer.map(isTraining) ?? !training.isEmpty }

    func summary(_ id: Int, now: Double) -> Summary {
        let done = doneToday(id)
        return Summary(
            seconds: Int(max(0, now - (places[id]?.startedAt ?? now)) / 1000), sets: done.reduce(0) { $0 + $1.sets }, exercises: done.count)
    }

    /// Sets that exist nowhere but here.
    var waiting: Int { outbox.filter { $0.set?.undone == false }.count }

    // MARK: The iPhone

    /// To store: the plan has a file of its own (PhoneLink).
    var withoutPlan: WatchWorkout {
        var copy = self
        copy.plan = nil
        return copy
    }

    mutating func restore(_ stored: WatchPlan) { if stored.v == WatchPlan.version { plan = stored } }

    /// A new plan. `held`: what the page has yet to take, so the plan can't know about it.
    mutating func take(_ new: WatchPlan?, login newLogin: String?, held: Set<String>, unsaved: Set<String> = [], now: Double) {
        if login != newLogin {
            // Another sign-in. The outbox stays: each item names its own.
            let outbox = self.outbox
            self = WatchWorkout()
            (self.outbox, login) = (outbox, newLogin)
        }
        self.unsaved = unsaved
        guard let new = new, new.v == WatchPlan.version else {
            plan = nil
            return
        }
        if personId == nil || !new.people.contains(where: { $0.id == personId }) {
            personId = [new.wearer, new.activePersonId].compactMap { $0 }.first { id in new.people.contains { $0.id == id } } ?? new.people.first?.id
        }
        let waiting = held.union(outbox.map(\.key))
        let before = places
        for person in new.people { follow(person, at: new.at, waiting: waiting, now: now) }
        plan = new
        // Moved on on the iPhone.
        for (id, was) in before where places[id]?.run?.key == was.run?.key && places[id]?.index != was.index { leave(was.index, id) }
        let oldest = now - Self.daysKept * 86_400_000
        sets.removeAll { set in set.loggedAt < oldest && !outbox.contains { $0.key == set.key } }
        edits = edits?.filter { id, edit in edit.at >= oldest || outbox.contains { $0.key == Self.editKey(id) } }
        for i in sets.indices where !sets[i].undone && !waiting.contains(sets[i].key) {
            let set = sets[i]
            let theirs = person(set.personId)?.numbers[set.exerciseId]?.today ?? []
            guard let fact = found(in: theirs, set.personId, set.exerciseId)[set.key].map({ theirs[$0] }) else {
                if seen?.contains(set.key) == true, gone?[set.key] == nil { gone = (gone ?? [:]).merging([set.key: now]) { $1 } }
                continue
            }
            seen = (seen ?? []).union([set.key])
            gone?[set.key] = nil
            // Corrected on the iPhone since. Not the numbers from before it was corrected here: its list can lag.
            if replaced?[set.key]?.contains(Draft(fact)) == true, Draft(fact) != Draft(set) { continue }
            replaced?[set.key] = nil
            (sets[i].weight, sets[i].reps, sets[i].durationSeconds) = (fact.weight, fact.reps, fact.seconds)
        }
        // The same for one logged there and corrected here: once it shows, the iPhone's numbers are the ones to believe.
        edits = edits?.filter { id, edit in
            edit.deleted || waiting.contains(Self.editKey(id)) || !new.people.contains { person in
                person.id == edit.personId && person.numbers[edit.exerciseId]?.today.contains { $0.id == id && Draft($0) == Draft(edit) } == true
            }
        }
        dropGone(now)
        seen?.formIntersection(sets.map(\.key))
        replaced = replaced?.filter { key, _ in sets.contains { $0.key == key } }
    }

    /// Sets deleted on the iPhone, or that went into History with a workout ended there.
    private mutating func dropGone(_ now: Double) {
        let over = Set((gone ?? [:]).filter { now - $0.value >= Self.goneAfter }.keys)
        guard !over.isEmpty else { return }
        sets.removeAll { over.contains($0.key) }
        gone = gone?.filter { !over.contains($0.key) }
    }

    /// Something to look at again in `goneAfter`.
    var hasGone: Bool { gone?.isEmpty == false }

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
            if place.index != active.index || held?.run?.key != active.run.key { place.movedAt = at }
            place.index = active.index
            // Everything done here is in it by now, and a set deleted there can have taken a step back.
            place.logged = active.logged.sorted()
            // Every swap made here is in its steps, and one made there since.
            if active.swaps == true { (place.swaps, place.swappedAt) = (nil, nil) }
            var isBehind = false
            if let timed = active.timed {
                // The last tap wins, on either device (page side: watchTimed.js#isOlder). A plan written after a tap
                // here can still be from before the iPhone heard of it.
                let mine = held?.run?.key == active.run.key && timed.follows != true ? held?.timed?.state : nil
                isBehind = (mine?.lastActionAt ?? 0) > timed.state.lastActionAt
                place.timed = TimedRun(timed.play, state: isBehind ? mine! : timed.state)
                (place.follows, place.with, place.joined) = (timed.follows, timed.with, timed.joined)
            }
            place.known = true
            // Told again, once for each plan like that, in case the tap was lost there.
            if isBehind { place.changedAt = max(now, at + 1) }
            places[id] = place
            if isBehind { tell(id) }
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
        dropGone(now)
    }

    /// When a workout counts as forgotten, if nothing more happens in it.
    func lapsesAt(_ id: Int) -> Double {
        let set = sets.last { $0.personId == id }?.loggedAt ?? 0
        return max(places[id]?.changedAt ?? 0, set) + Self.forgottenAfter
    }

    mutating func confirm(_ receipts: Set<String>) { outbox.removeAll { receipts.contains($0.receipt) } }

    // MARK: Training

    mutating func select(_ id: Int) { if person(id) != nil { personId = id } }

    /// For one person. A routine for several is started, and moved on, from a phone, an iPad or a computer.
    mutating func start(_ routine: WatchPlan.Routine, for id: Int, now: Double, timeZone: String = Self.timeZone) {
        guard person(id) != nil else { return }
        // The one they were in, if any, ends by being replaced, as on the iPhone.
        endRoutine(id, now: now)
        endRest(id, now: now)
        let run = RoutineRun(
            key: UUID().uuidString.lowercased(), routineId: routine.id, routineName: routine.name, startedAt: Self.iso(now), groupKey: nil,
            programWorkoutId: routine.programWorkoutId, programWeek: routine.programWeek)
        places[id] = Place(
            run: run, startedAt: now, timed: routine.play.map { TimedRun($0, at: now) }, startedOnWatch: true,
            timeZone: timeZone, changedAt: now)
        // From the start, or the iPhone takes every word from here as newer than its own Next (watchSim).
        places[id]?.movedAt = now
        tell(id)
    }

    /// The workout they are in ends here, with what was done in it saved, and this one begins.
    mutating func finishAndStart(_ routine: WatchPlan.Routine, for id: Int, now: Double) {
        if let timed = places[id]?.timed?.at(now), places[id]?.follows != true {
            finishTimed(id, saving: timed.stepsDone > 0, now: now)
        } else {
            finish(id, now: now)
        }
        personId = id
        start(routine, for: id, now: now + 1)
    }

    /// Another exercise in place of the routine's, today only. With no routine it is simply the next one.
    mutating func swap(to exerciseId: Int, for id: Int, now: Double) {
        guard let place = places[id], place.exercise == nil, let routine = routine(id), exercise(exerciseId) != nil else {
            return pick(exerciseId, for: id, now: now)
        }
        let index = min(max(0, place.index), routine.steps.count - 1)
        guard step(index, of: routine, id).exerciseId != exerciseId else { return }
        // Swapping back is one too: the iPhone may have the first already.
        setSwap(to: exerciseId, at: index, for: id, now: now)
        places[id]?.changedAt = now
        tell(id)
    }

    private mutating func setSwap(to exerciseId: Int, at index: Int, for id: Int, now: Double) {
        guard var place = places[id] else { return }
        place.exercise = nil
        place.swaps = (place.swaps ?? [:]).merging([index: exerciseId]) { $1 }
        place.swappedAt = (place.swappedAt ?? [:]).merging([index: now]) { $1 }
        places[id] = place
    }

    /// One of today's sets corrected, or with no numbers deleted, wherever it was logged.
    mutating func change(_ fact: WatchPlan.SetFacts, of step: WatchPlan.Step, for id: Int, to draft: Draft?, now: Double) {
        guard let login = login else { return }
        if let i = sets.firstIndex(where: { $0.key == fact.key }) {
            if let draft = draft {
                replaced = (replaced ?? [:]).merging([sets[i].key: [Draft(sets[i])]]) { $0 + $1 }
                sets[i].weight = draft.weight
                sets[i].reps = step.hold ? 0 : draft.reps
                sets[i].durationSeconds = step.hold ? draft.seconds : nil
            } else {
                sets[i].undone = true
            }
            sendAgain(i, login)
            if draft == nil { unlog(id) }
        } else if let setId = fact.id {
            let edit = WatchEdit(
                setId: setId, personId: id, exerciseId: step.exerciseId, exerciseName: step.name, weight: draft?.weight ?? fact.weight,
                reps: step.hold ? 0 : draft?.reps ?? fact.reps, durationSeconds: step.hold ? draft?.seconds ?? max(1, fact.seconds ?? 1) : nil,
                deleted: draft == nil, at: now)
            edits = (edits ?? [:]).merging([setId: edit]) { $1 }
            let key = Self.editKey(setId), rev = (editRevs?[setId] ?? 0) + 1
            editRevs = (editRevs ?? [:]).merging([setId: rev]) { $1 }
            send(WatchItem(key: key, rev: rev, login: login, edit: edit))
            if draft == nil { unlog(id) }
        }
    }

    /// With its last set taken back, a step isn't done any more.
    private mutating func unlog(_ id: Int) {
        guard let logged = places[id]?.logged else { return }
        let steps = steps(id)
        let left = logged.filter { i in
            guard steps.indices.contains(i) else { return true }
            return doneAt(i, id) > 0 || (!isRepeated(steps[i].exerciseId, id) && !today(id, steps[i].exerciseId).isEmpty)
        }
        guard left != logged else { return }
        places[id]?.logged = left
        tell(id)
    }

    private mutating func sendAgain(_ i: Int, _ login: String) {
        sets[i].rev = (sets[i].rev ?? 0) + 1
        send(WatchItem(key: sets[i].key, rev: sets[i].rev!, login: login, set: sets[i]))
    }

    private static func editKey(_ setId: Int) -> String { "edit:\(setId)" }

    /// Any exercise, with a routine or without one. One the routine has is its own step.
    mutating func pick(_ exerciseId: Int, for id: Int, now: Double) {
        guard exercise(exerciseId) != nil else { return }
        let steps = steps(id), same = steps.indices.filter { steps[$0].exerciseId == exerciseId }
        if let index = same.first(where: { !isDone($0, id) }) ?? same.first {
            go(to: index, for: id, now: now)
            return
        }
        if places[id] == nil { places[id] = Place(startedAt: now, startedOnWatch: true, changedAt: now) }
        places[id]?.exercise = exerciseId
        places[id]?.changedAt = now
    }

    mutating func log(_ draft: Draft, for id: Int, now: Double, timeZone: String = Self.timeZone) {
        guard let plan = plan, let login = login else { return }
        let standsIn = standsIn(id)
        if let index = standsIn, let picked = places[id]?.exercise {
            setSwap(to: picked, at: index, for: id, now: now)
        }
        guard let step = step(id), var place = places[id] else { return }
        var run = place.run
        run?.stepId = step.stepId
        var set = WatchSet(
            key: UUID().uuidString.lowercased(), personId: id, exerciseId: step.exerciseId, exerciseName: step.name,
            unit: plan.unit, weight: draft.weight, reps: step.hold ? 0 : draft.reps,
            durationSeconds: step.hold ? draft.seconds : nil, loggedAt: now, routineRun: run,
            timeZone: timeZone, warmup: step.warmup == true ? true : nil)
        sets.append(set)
        if let here = index(id), !rests(after: here, id) {
            restCleared[id] = now
            set.noRest = true
            sets[sets.count - 1] = set
        }
        send(WatchItem(key: set.key, login: login, set: set))
        place.changedAt = now
        let isNew = place.run != nil && place.exercise == nil && !place.logged.contains(place.index)
        if isNew { place.logged.append(place.index) }
        places[id] = place
        if isNew || standsIn != nil { tell(id) }
    }

    mutating func undo(_ id: Int) {
        guard let login = login, let set = undoable(id), let i = sets.firstIndex(of: set) else { return }
        sets[i].undone = true
        sendAgain(i, login)
        unlog(id)
    }

    /// A routine starts with no rest. Moving on to another exercise keeps it, as on the iPhone (Nate, 2026-12-28).
    private mutating func endRest(_ id: Int, now: Double) {
        if let rest = rest(id, now: now) { restCleared[id] = rest.startedAt }
    }

    mutating func go(to index: Int, for id: Int, now: Double) {
        guard let routine = routine(id), let place = places[id], routine.steps.indices.contains(index),
              place.index != index || place.exercise != nil else { return }
        leave(place.index, id)
        places[id]?.index = index
        places[id]?.exercise = nil
        places[id]?.movedAt = now
        places[id]?.changedAt = now
        tell(id)
    }

    /// To a line of the workout's list: the routine's step, or an exercise of their own.
    mutating func go(_ line: Line, for id: Int, now: Double) {
        if let index = line.index { go(to: index, for: id, now: now) } else { pick(line.exerciseId, for: id, now: now) }
    }

    /// A tap in a timed routine.
    mutating func play(_ id: Int, now: Double, _ tap: (inout TimedRun, Double) -> Void) {
        guard var run = places[id]?.timed, places[id]?.follows != true else { return }
        let before = run.state
        tap(&run, now)
        // The step that is playing, tapped in the list: nothing to say, and nothing newer than the iPhone's last tap.
        guard run.state != before else { return }
        places[id]?.timed = run
        places[id]?.changedAt = now
        tell(id)
    }

    /// The end of a timed routine: what was done is saved, or nothing is, and the workout is over.
    mutating func finishTimed(_ id: Int, saving: Bool, now: Double) {
        guard let login = login, let place = places[id], place.follows != true, let run = place.run,
              let timed = place.timed?.at(now) else { return }
        for set in saving ? timed.sets(for: id, run: run, timeZone: place.timeZone) : [] {
            sets.append(set)
            send(WatchItem(key: set.key, login: login, set: set))
        }
        finish(id, now: now)
    }

    /// The workout is over: their routine, and the workout around it.
    mutating func finish(_ id: Int, now: Double) {
        guard let login = login else { return }
        let follows = places[id]?.follows == true
        endRoutine(id, now: now)
        finishedAt[id] = now
        // Only put away here: the iPhone is still running it, for them too.
        if !follows { send(WatchItem(key: "finish:\(UUID().uuidString)", login: login, finish: WatchFinish(personId: id, endedAt: now))) }
        if personId == id, let other = training.first { personId = other.id }
    }

    /// What the Watch puts in Apple Health, told when it starts and again when it ends, so the iPhone doesn't
    /// save the same workout. Every one is worth sending.
    mutating func setRecording(from: Double, to: Double? = nil, outcome: WatchRecording.Outcome? = nil) {
        guard let login = login else { return }
        send(WatchItem(key: "recording:\(from)", rev: to == nil ? 0 : 1, login: login,
                       recording: WatchRecording(from: from, to: to, outcome: outcome)))
    }

    #if DEBUG
    /// For Demo.swift: as if several people were in it.
    mutating func follow(_ id: Int, with others: [String]) {
        places[id]?.follows = true
        places[id]?.with = others
    }
    #endif

    private mutating func endRoutine(_ id: Int, now: Double) {
        if places[id]?.run != nil, places[id]?.follows != true { tell(id, ended: now) }
        places[id] = nil
    }

    private mutating func tell(_ id: Int, ended: Double? = nil) {
        guard let login = login, var place = places[id], let run = place.run, let key = place.key else { return }
        place.rev += 1
        places[id] = place
        // Until its plan says otherwise, the iPhone has the exercise the routine came with.
        let steps = routine(id)?.steps ?? []
        let swaps = (place.swaps ?? [:]).sorted { $0.key < $1.key }.compactMap { index, exerciseId -> WatchSwap? in
            guard steps.indices.contains(index), let to = exercise(exerciseId) else { return nil }
            return WatchSwap(index: index, from: steps[index].exerciseId, exerciseId: to.id, exerciseName: to.name, hold: to.hold,
                             at: place.swappedAt?[index] ?? place.changedAt)
        }
        send(WatchItem(key: key, rev: place.rev, login: login, routine: WatchRoutine(
            personId: id, run: run, index: place.index, loggedSteps: place.logged,
            startedOnWatch: place.startedOnWatch, ended: ended, timed: place.timed?.state,
            timeZone: place.timeZone, swaps: swaps.isEmpty ? nil : swaps, movedAt: place.movedAt)))
    }

    private mutating func send(_ item: WatchItem) {
        outbox.removeAll { $0.key == item.key }
        outbox.append(item)
    }

    // MARK: Times

    /// Where the Watch is right now, asked at each tap.
    static var timeZone: String { TimeZone.current.identifier }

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

    static func clock(_ seconds: Int) -> String {
        seconds < 3600 ? String(format: "%d:%02d", seconds / 60, seconds % 60)
            : String(format: "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
    }

    static func set(weight value: Double, reps: Int, seconds: Int?) -> String {
        if let seconds = seconds { return value > 0 ? "\(weight(value)) × \(clock(seconds))" : clock(seconds) }
        return "\(value > 0 ? weight(value) : "BW") × \(reps)"
    }

    /// Today's sets as the workout's list shows them under an exercise, in the order done: "W 45 × 10", "135 × 8".
    /// No unit, like the numbers they logged them with; a warm-up has the iPhone's W in front
    /// (SetPillRow.jsx#WarmupMark). Each is one piece that never breaks in two where the line wraps.
    static func each(_ facts: [WatchPlan.SetFacts], unit: String) -> [String] {
        facts.map { ((($0.warmup == true) ? "W " : "") + set($0, unit: unit)).replacingOccurrences(of: " ", with: "\u{00A0}") }
    }

    /// On one line, a gap between them.
    static func sets(_ facts: [WatchPlan.SetFacts], unit: String) -> String { each(facts, unit: unit).joined(separator: "  ") }

    /// The same for VoiceOver, which reads a pause at each comma.
    static func setsSpoken(_ facts: [WatchPlan.SetFacts], unit: String) -> String {
        facts.map { ($0.warmup == true ? "Warm-up " : "") + set($0, unit: unit) }.joined(separator: ", ")
    }

    /// One of today's sets. A number that wasn't recorded is left out, never shown as 0: a timed routine's round
    /// reads "0:40", "35 lb · 0:40" or "12 reps · 0:40" and never "BW × 0" (utils/formatSet.js#formatLift).
    static func set(_ fact: WatchPlan.SetFacts, unit: String) -> String {
        guard fact.seconds == nil, fact.noWeight == true || fact.noReps == true else {
            return set(weight: fact.weight, reps: fact.reps, seconds: fact.seconds)
        }
        var parts: [String] = []
        if fact.noWeight != true {
            parts.append(fact.weight > 0 ? "\(weight(fact.weight)) \(unit)" : "BW")
        } else if fact.noReps != true {
            parts.append("\(fact.reps) \(fact.reps == 1 ? "rep" : "reps")")
        }
        if let took = fact.took { parts.append(clock(took)) }
        return parts.isEmpty ? "–" : parts.joined(separator: " · ")
    }
}
