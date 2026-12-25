#if DEBUG
import Foundation

/// A made-up workout for `scripts/watch-screens.sh`, which photographs each screen in the simulator: the only
/// way to see the Watch app without a Mac. Debug builds only, and only when HUDDLE_DEMO names a screen.
enum Demo {
    static let screen = ProcessInfo.processInfo.environment["HUDDLE_DEMO"]

    static func workout() -> WatchWorkout {
        var workout = WatchWorkout()
        guard screen != "connect" else { return workout }
        let now = nowMs()
        workout.take(plan(now), login: "demo", held: [], now: now)
        let routines = workout.person?.routines ?? []
        switch screen {
        case "routines", "noroutine", "search":
            return workout
        case "timed", "untildone", "timedrest", "timeddone":
            let starts: [String: Double] = ["timed": 16_000, "timedrest": 48_000, "untildone": 98_000]
            let ago = starts[screen ?? ""] ?? 200_000
            workout.start(routines[1], for: [1], now: now - ago)
            if screen == "timeddone" {
                workout.play(1, now: now - 60_000) { $0.done($1) }
                workout.play(1, now: now) { $0.done($1) }
            }
        case "next":
            workout.pick(1, for: 1, now: now - 900_000)
            for ago in [400.0, 300, 200, 64] { workout.log(workout.draft(1), for: 1, now: now - ago * 1000) }
        default:
            workout.start(routines[0], for: [1, 2, 3], now: now - 1_500_000)
            for (id, ago) in [(1, 300.0), (1, 200), (2, 97), (1, screen == "ready" ? 102 : 64)] {
                workout.log(workout.draft(id), for: id, now: now - ago * 1000)
            }
            if screen == "moveon" { workout.log(workout.draft(1), for: 1, now: now - 30_000) }
            if ["set", "hold", "controls"].contains(screen) { workout.endRest(1, now: now) }
            if screen == "hold" { workout.go(to: 1, for: 1, now: now) }
        }
        workout.confirm(Set(workout.outbox.map(\.receipt)))
        return workout
    }

    private static func plan(_ now: Double) -> WatchPlan {
        func facts(_ weight: Double, _ reps: Int, _ seconds: Int? = nil) -> WatchPlan.SetFacts {
            WatchPlan.SetFacts(weight: weight, reps: reps, seconds: seconds)
        }
        func before(_ last: [WatchPlan.SetFacts], then: Int? = nil) -> WatchPlan.Numbers {
            WatchPlan.Numbers(last: last, today: [], then: then)
        }
        let exercises = [
            ("Barbell Bench Press", "Chest", false), ("Plank", "Abs", true), ("Lateral Raise", "Shoulders", false), ("Lat Pulldown", "Back", false),
            ("Incline Bench Press", "Chest", false), ("Incline Dumbbell Press", "Chest", false), ("Machine Incline Press", "Chest", false),
            ("Push-up", "Chest", false), ("Air Squat", "Quads", false)
        ].enumerated().map {
            WatchPlan.Exercise(id: $0.offset + 1, name: $0.element.0, hold: $0.element.2, bodyweight: [2, 8, 9].contains($0.offset + 1),
                               aliases: [], muscles: [$0.element.1], hidden: nil)
        }
        let steps = exercises.prefix(3).map {
            WatchPlan.Step(stepId: $0.id, exerciseId: $0.id, name: $0.name, hold: $0.hold, bodyweight: $0.bodyweight, target: nil)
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
            WatchPlan.Routine(id: 1, name: "Upper Push", family: false, lastDone: now - 3 * 86_400_000, steps: steps, play: nil),
            WatchPlan.Routine(id: 2, name: "Morning Circuit", family: false, lastDone: nil, steps: [], play: play),
            WatchPlan.Routine(id: 3, name: "Legs", family: false, lastDone: nil, steps: steps, play: nil)
        ]
        let noRoutine = ["noroutine", "search", "next"].contains(screen)
        let people = [("Nate", "#b8552f"), ("Max", "#3f6fb5"), ("Lily", "#7a58b3")].enumerated().map {
            WatchPlan.Person(
                id: $0.offset + 1, name: $0.element.0, color: $0.element.1, weightStep: 2.5, secondsStep: 5, rest: true,
                restTarget: 90, resting: nil, active: nil, workout: nil,
                lists: [WatchPlan.Choice(title: "Recent", ids: [1, 4, 3]), WatchPlan.Choice(title: "Favorites", ids: [2])],
                numbers: [1: before([facts(130, 8), facts(135, 8), facts(135, 8), facts(137.5, 6)], then: 4), 2: before([facts(0, 0, 45)]),
                          4: before([facts(110, 10)]), 5: before([facts(115, 8)])],
                routines: noRoutine ? [] : routines)
        }
        return WatchPlan(v: WatchPlan.version, at: now - 2_000_000, unit: "lb", activePersonId: 1, exercises: exercises, people: people)
    }
}
#endif
