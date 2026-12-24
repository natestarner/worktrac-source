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
        guard screen != "routines", let routine = workout.person?.routines.first else { return workout }
        workout.start(routine, for: [1, 2, 3], now: now - 1_500_000)
        for (id, ago) in [(1, 300.0), (1, 200), (2, 97), (1, screen == "ready" ? 102 : 64)] {
            workout.log(workout.draft(id), for: id, now: now - ago * 1000)
        }
        if ["set", "hold", "controls"].contains(screen) { workout.endRest(1, now: now) }
        if screen == "hold" { workout.go(to: 1, for: 1, now: now) }
        workout.confirm(Set(workout.outbox.map(\.receipt)))
        return workout
    }

    private static func plan(_ now: Double) -> WatchPlan {
        func facts(_ weight: Double, _ reps: Int, _ seconds: Int? = nil) -> WatchPlan.SetFacts {
            WatchPlan.SetFacts(weight: weight, reps: reps, seconds: seconds)
        }
        let steps = [
            WatchPlan.Step(stepId: 1, exerciseId: 1, name: "Barbell Bench Press", hold: false, bodyweight: false, target: "135 lb × 8",
                           last: [facts(130, 8), facts(135, 8), facts(135, 8), facts(137.5, 6)], today: []),
            WatchPlan.Step(stepId: 2, exerciseId: 2, name: "Plank", hold: true, bodyweight: true, target: nil, last: [facts(0, 0, 45)], today: []),
            WatchPlan.Step(stepId: 3, exerciseId: 3, name: "Lateral Raise", hold: false, bodyweight: false, target: nil, last: [], today: [])
        ]
        let routines = ["Upper Push", "Legs", "Saturday Strength"].enumerated().map {
            WatchPlan.Routine(id: $0.offset + 1, name: $0.element, family: false, steps: steps)
        }
        let people = [("Nate", "#b8552f"), ("Max", "#3f6fb5"), ("Lily", "#7a58b3")].enumerated().map {
            WatchPlan.Person(
                id: $0.offset + 1, name: $0.element.0, color: $0.element.1, weightStep: 2.5, secondsStep: 5, rest: true,
                restTarget: 90, resting: nil, active: nil, routines: routines)
        }
        return WatchPlan(v: WatchPlan.version, at: now - 2_000_000, unit: "lb", activePersonId: 1, people: people)
    }
}
#endif
