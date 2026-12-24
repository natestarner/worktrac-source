import Foundation

/// What the Watch app tells the iPhone app. Compiled into both.
///
/// An item always says how things ARE, never what changed: a set logged and then undone is the same item
/// sent again, marked undone. So items may arrive twice, late or out of order, and the highest `rev` of a
/// key is always the whole truth about it.
///
/// Times are milliseconds since 1970, as in the page (frontend/src/lib/watchSets.js).
struct WatchItem: Codable, Equatable {
    /// A set's key is the one the server knows it by, made at the tap.
    let key: String
    var rev = 0
    /// The sign-in the Watch was working for. Never saved to another.
    let login: String
    var set: WatchSet?
    var routine: WatchRoutine?
    var finish: WatchFinish?
    /// Whether a workout is running on the Watch, so the iPhone leaves the "rest's up" to it.
    var running: WatchRunning?

    /// Names this version of it: how the iPhone says what it has stored.
    var receipt: String { "\(key)#\(rev)" }

    static let messageKey = "item"
}

struct WatchSet: Codable, Equatable {
    let key: String
    let personId: Int
    let exerciseId: Int
    let exerciseName: String
    let unit: String
    let weight: Double
    let reps: Int
    let durationSeconds: Int?
    let loggedAt: Double
    let routineRun: RoutineRun?
    var undone = false
}

struct RoutineRun: Codable, Equatable {
    let key: String
    let routineId: Int
    let routineName: String?
    /// ISO 8601, as the page wrote it.
    let startedAt: String?
    let groupKey: String?
    var stepId: Int?
}

struct WatchRoutine: Codable, Equatable {
    let personId: Int
    let run: RoutineRun
    let index: Int
    let loggedSteps: [Int]
    let startedOnWatch: Bool
    /// When it was ended on the Watch.
    var ended: Double?
}

struct WatchFinish: Codable, Equatable {
    let personId: Int
    let endedAt: Double
}

struct WatchRunning: Codable, Equatable {
    let on: Bool
    let at: Double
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
}

func nowMs() -> Double { (Date().timeIntervalSince1970 * 1000).rounded() }
