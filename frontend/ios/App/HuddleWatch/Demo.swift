#if DEBUG
import SwiftUI

/// A made-up workout for `scripts/watch-screens.sh`, which photographs each screen in the simulator: the only
/// way to see the Watch app without a Mac. Debug builds only, and only when HUDDLE_DEMO names a screen.
enum Demo {
    /// What was said in the search.
    static var term: String? { ["search": "incline press", "nomatch": "jazzercise"][screen ?? ""] }
    static let screen = ProcessInfo.processInfo.environment["HUDDLE_DEMO"]
    /// The household in the App Store pictures, so the Watch shows the same person and numbers as the iPhone's.
    private static let isStore = ProcessInfo.processInfo.environment["HUDDLE_DEMO_STORE"] != nil

    static func workout() -> WatchWorkout {
        var workout = WatchWorkout()
        guard screen != "connect" else { return workout }
        let now = nowMs()
        workout.take(plan(now), login: "demo", held: [], now: now)
        let routines = workout.person?.routines ?? []
        if isStore, let screen = screen, ["set", "resting", "workout", "summary", "everyone"].contains(screen) {
            storeSets(&workout, routines[0], now)
            return workout
        }
        switch screen {
        case "start", "noroutine", "search", "nomatch", "find", "everyone":
            return workout
        case "timed", "timedwait", "timedrest", "timeddone", "timeddrop", "timedlist", "dimtimed", "follow", "followwait":
            let starts: [String: Double] = ["timedrest": 48_000, "timedwait": 98_000, "followwait": 98_000, "timeddone": 200_000, "timeddrop": 200_000]
            workout.start(routines[1], for: 1, now: now - (starts[screen ?? ""] ?? 16_000))
            if ["timeddone", "timeddrop"].contains(screen) {
                workout.play(1, now: now - 60_000) { $0.done($1) }
                workout.play(1, now: now) { $0.done($1) }
            }
            if screen?.hasPrefix("follow") == true { workout.follow(1, with: ["Max", "Lily"]) }
        case "next":
            workout.pick(1, for: 1, now: now - 900_000)
            for ago in [400.0, 300, 200, 64] { workout.log(workout.draft(1), for: 1, now: now - ago * 1000) }
        case "first", "long":
            workout.pick(screen == "first" ? 7 : 10, for: 1, now: now - 1000)
        case "ready", "last", "goal", "hold", "dimset", "padtime", "padnone":
            workout.start(routines[0], for: 1, now: now - 1000)
            if ["hold", "padtime", "padnone"].contains(screen) { workout.go(to: 1, for: 1, now: now) }
            if ["last", "goal"].contains(screen) { workout.go(to: 2, for: 1, now: now) }
            if screen == "goal" { workout.log(workout.draft(1), for: 1, now: now - 30_000) }
        default:
            workout.start(routines[0], for: 1, now: now - 1_500_000)
            if screen == "together" { workout.start(routines[0], for: 2, now: now - 1_500_000) }
            for ago in [300.0, 200, screen == "restup" ? 102 : screen == "logged" ? 3 : 41] { workout.log(workout.draft(1), for: 1, now: now - ago * 1000) }
            if screen == "full" { workout.log(workout.draft(1), for: 1, now: now - 12_000) }
            if ["workout", "now", "ask", "switch"].contains(screen) {
                workout.go(to: 1, for: 1, now: now)
                workout.log(workout.draft(1), for: 1, now: now - 1000)
            }
        }
        if screen == "waiting" { return workout }
        workout.confirm(Set(workout.outbox.map(\.receipt)))
        return workout
    }

    /// Alex on the third set of squats, or further on. Sam rests too where everybody is listed.
    private static func storeSets(_ workout: inout WatchWorkout, _ routine: WatchPlan.Routine, _ now: Double) {
        workout.start(routine, for: 1, now: now - 2_292_000)
        let isFurther = screen == "workout" || screen == "summary"
        for ago in isFurther ? [2100.0, 1900, 1700, 1500] : [220, 41] { workout.log(workout.draft(1), for: 1, now: now - ago * 1000) }
        if isFurther {
            workout.go(to: 1, for: 1, now: now - 1_300_000)
            for ago in [1200.0, 1000, 800] { workout.log(workout.draft(1), for: 1, now: now - ago * 1000) }
        }
        if screen == "summary" {
            workout.go(to: 2, for: 1, now: now - 700_000)
            for ago in [600.0, 400, 200] { workout.log(workout.draft(1), for: 1, now: now - ago * 1000) }
        }
        if screen == "everyone" {
            workout.start(routine, for: 2, now: now - 1_800_000)
            for ago in [200.0, 24] { workout.log(workout.draft(2), for: 2, now: now - ago * 1000) }
        }
        workout.confirm(Set(workout.outbox.map(\.receipt)))
    }

    /// Opens every exercise drawing the way Thumb does, names the ones watchOS can't, and quits.
    private static func tryDrawings() {
        let paths = Bundle.main.paths(forResourcesOfType: "webp", inDirectory: "exercise-images")
        let broken = paths.filter { UIImage(contentsOfFile: $0)?.cgImage?.dataProvider?.data == nil }
        print("DRAWINGS \(paths.count) in the app, \(broken.count) don't open: \(broken.map { ($0 as NSString).lastPathComponent }.sorted().joined(separator: " "))")
        exit(0)
    }

    /// The way to the screen, as somebody would have tapped it.
    @MainActor
    static func show(_ nav: Nav, finish: () -> Void) async {
        guard let screen = screen else { return }
        if screen == "drawings" { tryDrawings() }
        try? await Task.sleep(for: .milliseconds(600))
        let workout = PhoneLink.shared.workout
        let second = workout.step(1).map { workout.today(1, $0.exerciseId) }?.dropFirst().first ?? WatchPlan.SetFacts(weight: 0, reps: 0, seconds: nil)
        switch screen {
        case "find", "search", "nomatch": nav.path = [.find(.log)]
        case "everyone": nav.path = [.everyone]
        case "workout", "waiting", "timedlist": nav.path = [.workout]
        case "now": nav.path = []
        case "healthoff": nav.path = [.workout, .log, .healthOff]
        case "ask": nav.ask(.finish)
        case "timeddrop": nav.ask(.dropTimed)
        case "switch": nav.path = [.ask(.startInstead(routine: 3))]
        case "delete": nav.path = [.workout, .log, .detail, .edit(second), .ask(.deleteSet(second))]
        case "detail", "saving": nav.path = [.workout, .log, .detail]
        case "chosen": nav.chosen = .init(spot: workout.spot(1), field: .weight)
        case "pad", "padstart", "padlong":
            nav.path = [.workout, .log, .pad(.weight, of: nil)]
        case "padreps": nav.path = [.workout, .log, .pad(.reps, of: nil)]
        case "padtime", "padnone": nav.path = [.workout, .log, .pad(.seconds, of: nil)]
        case "edit": nav.path = [.workout, .log, .detail, .edit(second)]
        case "swap": nav.path = [.workout, .log, .detail, .swap]
        case "next": nav.path = [.workout, .log, .find(.next)]
        case "summary": finish()
        default: break
        }
    }

    /// What has been typed on the number pad.
    static func typed(_ pad: WatchWorkout.Pad) -> WatchWorkout.Pad {
        var pad = pad
        for key in ["pad": "37", "padlong": "1002.75", "padreps": "15", "padtime": "175", "padnone": "0"][screen ?? ""] ?? "" { pad.press(key) }
        return pad
    }

    static var isDimmed: Bool { screen?.hasPrefix("dim") == true }
    static let largeText = ProcessInfo.processInfo.environment["HUDDLE_DEMO_TEXT"] != nil

    private static func plan(_ now: Double) -> WatchPlan {
        func facts(_ weight: Double, _ reps: Int, _ seconds: Int? = nil) -> WatchPlan.SetFacts {
            WatchPlan.SetFacts(weight: weight, reps: reps, seconds: seconds)
        }
        func before(_ last: [WatchPlan.SetFacts], today: [WatchPlan.SetFacts] = [], then: Int? = nil, note: String? = nil) -> WatchPlan.Numbers {
            WatchPlan.Numbers(last: last, today: today, then: then, note: note)
        }
        let first: (String, String, Bool, String?) = isStore ? ("Barbell Back Squat", "Glutes", false, "barbell-back-squat") : ("Barbell Bench Press", "Chest", false, "barbell-bench-press")
        let third: (String, String, Bool, String?) = isStore ? ("Leg Press", "Quads", false, "leg-press") : ("Lateral Raise", "Shoulders", false, "dumbbell-lateral-raise")
        let exercises = [
            first, ("Plank", "Abs", true, "plank"), third, ("Lat Pulldown", "Back", false, "lat-pulldown"),
            ("Incline Bench Press", "Chest", false, "incline-barbell-bench-press"), ("Dumbbell Bench Press", "Chest", false, "dumbbell-bench-press"),
            ("Machine Chest Press", "Chest", false, "machine-chest-press"), ("Push-up", "Chest", false, "push-up"), ("Air Squat", "Quads", false, "air-squat"),
            ("Single-Arm Dumbbell Bulgarian Split Squat", "Quads", false, nil as String?)
        ].enumerated().map {
            WatchPlan.Exercise(id: $0.offset + 1, name: $0.element.0, hold: $0.element.2, bodyweight: [2, 8, 9].contains($0.offset + 1),
                               aliases: [], muscles: [$0.element.1], hidden: nil, image: $0.element.3)
        }
        let steps = exercises.prefix(3).map {
            WatchPlan.Step(stepId: $0.id, exerciseId: $0.id, name: $0.name, hold: $0.hold, bodyweight: $0.bodyweight, target: nil,
                           sets: $0.id == 3 ? 3 : nil, aims: $0.id == 3 ? [.init(weight: isStore ? 400 : 15, reps: 12)] : nil)
        }
        func timed(_ i: Int, _ target: String?, _ seconds: Int?) -> WatchPlan.Play.Step {
            WatchPlan.Play.Step(
                stepId: i, exerciseId: i, name: exercises[i - 1].name, round: 1, target: target, hold: seconds != nil, weight: 0, unit: "lb",
                reps: 15, seconds: seconds, weightNotRecorded: false, repsNotRecorded: false)
        }
        let play = WatchPlan.Play(
            segments: [.init(kind: .ready, step: 0, seconds: 10), .init(kind: .step, step: 0, seconds: 30), .init(kind: .rest, step: 0, seconds: 20),
                       .init(kind: .step, step: 1, seconds: nil), .init(kind: .step, step: 2, seconds: nil)],
            steps: [timed(2, nil, 30), timed(8, "15 reps", nil), timed(9, "20 reps", nil)])
        let routines = [
            WatchPlan.Routine(id: 1, name: isStore ? "Squat Day" : "Upper Push", lastDone: now - 3 * 86_400_000, steps: steps, play: nil),
            WatchPlan.Routine(id: 2, name: "Morning Circuit", lastDone: nil, steps: [], play: play),
            WatchPlan.Routine(id: 3, name: isStore ? "Bench Day" : "Legs", lastDone: nil, steps: steps, play: nil)
        ]
        let noRoutine = ["noroutine", "next", "first", "long"].contains(screen)
        let names = isStore ? ["Alex", "Sam", "Jordan"] : ["Nate", "Max", "Lily"]
        let bests = isStore ? [facts(225, 5), facts(225, 5), facts(225, 5), facts(225, 7)] : [facts(130, 8), facts(135, 8), facts(135, 8), facts(137.5, 6)]
        let people = [(names[0], "#b8552f"), (names[1], "#3f6fb5"), (names[2], "#7a58b3")].enumerated().map {
            WatchPlan.Person(
                id: $0.offset + 1, name: $0.element.0, color: $0.element.1, weightStep: 2.5, secondsStep: 5, rest: !(isStore && screen == "set"),
                restTarget: 90, resting: nil, active: nil, workout: nil,
                lists: [WatchPlan.Choice(title: "Recent", ids: [1, 4, 3]), WatchPlan.Choice(title: "Favorites", ids: [2])],
                numbers: [1: before(bests, today: screen == "saving" ? [facts(140, 5)] : [], then: 4, note: "Elbows in. Grip one thumb from the smooth part."), 2: before([facts(0, 0, 45)]),
                          4: before([facts(110, 10)]), 5: before([facts(115, 8)]), 10: before([facts(1002.5, 12)])],
                routines: noRoutine ? [] : routines)
        }
        return WatchPlan(v: WatchPlan.version, at: now - 2_000_000, unit: "lb", activePersonId: 1, exercises: exercises, people: people)
    }
}

/// The largest text, which the simulator can't be asked for.
struct DemoLook: ViewModifier {
    func body(content: Content) -> some View {
        if Demo.largeText {
            content.environment(\.dynamicTypeSize, .accessibility3)
        } else {
            content
        }
    }
}
#endif
