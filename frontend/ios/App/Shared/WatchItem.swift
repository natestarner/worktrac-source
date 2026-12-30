import Foundation

/// What the Watch app tells the iPhone app. Compiled into both.
///
/// An item always says how things ARE, never what changed: a set logged and then undone is the same item
/// sent again, marked undone. So items may arrive twice, late or out of order, and the highest `rev` of a
/// key is always the whole truth about it.
///
/// Times are milliseconds since 1970, as in the page (frontend/src/lib/watchSets.js), and always a Double:
/// up to Series 8, Int on a Watch is 32 bits, and making one from such a time crashes. No simulator shows it.
struct WatchItem: Codable, Equatable {
    /// A set's key is the one the server knows it by, made at the tap.
    let key: String
    var rev = 0
    /// The sign-in the Watch was working for. Never saved to another.
    let login: String
    var set: WatchSet?
    var edit: WatchEdit?
    var routine: WatchRoutine?
    var finish: WatchFinish?
    var recording: WatchRecording?

    /// Names this version of it: how the iPhone says what it has stored.
    var receipt: String { "\(key)#\(rev)" }

    static let messageKey = "item"

    /// Whether this makes an alert waiting on the iPhone old news: they have logged, moved the routine on or
    /// finished on the Watch since, so the Watch says what comes next. `kind` and `personId` are what the page
    /// put in the notification (lib/native/notifications.js), `since` when the thing it is about began.
    func replacesAlert(_ kind: String, personId: Int, since: Double) -> Bool {
        if let finish = finish { return finish.personId == personId && finish.endedAt > since }
        if kind == "rest", let set = set, set.personId == personId {
            // Taken back, its own rest goes with it.
            return set.undone ? abs(set.loggedAt - since) < 1000 : set.loggedAt > since
        }
        if kind == "step", let routine = routine {
            return routine.personId == personId && max(routine.ended ?? 0, routine.timed?.lastActionAt ?? 0) > since
        }
        return false
    }
}

struct WatchSet: Codable, Equatable {
    let key: String
    let personId: Int
    let exerciseId: Int
    let exerciseName: String
    let unit: String
    var weight: Double
    var reps: Int
    var durationSeconds: Int?
    let loggedAt: Double
    let routineRun: RoutineRun?
    var undone = false
    /// A step of a timed routine, as its review saves one (frontend/src/utils/timedReview.js#rowSet).
    var elapsedSeconds: Int?
    var clockTimed: Bool?
    var weightNotRecorded: Bool?
    var repsNotRecorded: Bool?
    /// No rest starts after it: a superset goes on to its next exercise.
    var noRest: Bool?
    /// Changed or undone on the Watch since it was logged, this many times.
    var rev: Int?
    /// Where the Watch was at the tap, or when the timed routine it is from began: an IANA name. Nil in a set
    /// an older Huddle stored, whose workout then doesn't say.
    var timeZone: String?
    /// Done in the routine's warm-up. Nil also from a Watch that can't say, and then the server reads it off the step.
    var warmup: Bool?
}

/// A set the Watch didn't log itself, corrected or deleted there. Known by the server's id.
struct WatchEdit: Codable, Equatable {
    let setId: Int
    let personId: Int
    let exerciseId: Int
    let exerciseName: String
    let weight: Double
    let reps: Int
    let durationSeconds: Int?
    var deleted = false
    let at: Double
}

struct RoutineRun: Codable, Equatable {
    let key: String
    let routineId: Int
    let routineName: String?
    /// ISO 8601, as the page wrote it.
    let startedAt: String?
    let groupKey: String?
    var stepId: Int?
    /// The program workout it was started from, sent back with its sets: they aim for that week's own numbers.
    var programWorkoutId: Int?
    /// Its week there, counting every time around, for History.
    var programWeek: Int?
}

struct WatchRoutine: Codable, Equatable {
    let personId: Int
    let run: RoutineRun
    let index: Int
    let loggedSteps: [Int]
    let startedOnWatch: Bool
    /// When it was ended on the Watch.
    var ended: Double?
    var timed: TimedState?
    /// Where it was started, for the page to save its review with. Nil unless it was started on the Watch.
    var timeZone: String?
    /// Exercises swapped on the Watch that the iPhone's plan doesn't have yet.
    var swaps: [WatchSwap]?
    /// When they last went to another step. Nil when that isn't known.
    var movedAt: Double?
}

/// Another exercise at a step of the routine under way, today only.
struct WatchSwap: Codable, Equatable {
    let index: Int
    /// The one the iPhone has there.
    let from: Int
    let exerciseId: Int
    let exerciseName: String
    let hold: Bool
    let at: Double
}

/// Where a timed routine is, in the page's own terms (frontend/src/utils/watchTimed.js). Both run it by the
/// wall clock, so this only has to travel when someone taps something.
struct TimedState: Codable, Equatable {
    struct Result: Codable, Equatable {
        var seconds: Int?
        var skipped: Bool
        var endedAt: Double?
        var clockTimed: Bool
        /// Logged from the iPhone's Log screen meanwhile, so never saved again.
        var saved: Bool
    }

    var seg = 0
    var segStartedAt: Double
    var pausedAt: Double?
    var extra = 0
    var startedAt: Double
    var pausedMs = 0.0
    var lastActionAt: Double
    var over = false
    var endedAt: Double?
    /// By step.
    var results: [Int: Result] = [:]
    var undone: [Int: Result] = [:]
}

struct WatchFinish: Codable, Equatable {
    let personId: Int
    let endedAt: Double
}

/// A workout the Watch put in Apple Health, or is still running. The iPhone saves finished workouts there too
/// (App/HealthSavePlugin.swift), and never one the Watch has.
struct WatchRecording: Codable, Equatable {
    enum Outcome: String, Codable {
        /// `unsure`: Health gave no error, but no workout either.
        case saved, unsure, failed, tooShort
    }

    let from: Double
    /// Both nil while it runs.
    var to: Double?
    var outcome: Outcome?
}

/// What the iPhone app tells the Watch app: the latest of everything, replacing the one before.
enum PhoneContext {
    /// The plan (frontend/src/utils/watchPlan.js) as compressed JSON; absent when signed out.
    static let plan = "plan"
    static let login = "login"
    /// Receipts of the items stored on the iPhone, for those iOS delivered without an answer.
    static let have = "have"
    /// Keys of the items the page has not taken yet, so the plan doesn't know about them.
    static let held = "held"
    /// Those of them the server doesn't have yet. The iPhone saves some while the page is frozen.
    static let unsaved = "unsaved"
}

func nowMs() -> Double { (Date().timeIntervalSince1970 * 1000).rounded() }
