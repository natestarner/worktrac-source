import AppIntents
import Foundation

// "Start Upper Push in Huddle": the one thing Siri, the Shortcuts app and Spotlight can do with
// Huddle. The intent opens the app and says which routine; the web app does the starting, through
// the same useRoutineStart as every Start button (components/routines/VoiceStarts.jsx). Nothing here
// saves workout data or talks to the server. Full story: docs/architecture/native-apps-reference.md,
// "Siri starts a routine".
//
// iOS 16 and later. The app itself still runs on iOS 15, which has no App Intents, so everything that
// touches them is marked; ShortcutsPlugin tells the page whether this phone has them.

/// The routines Siri may offer: the list of whoever is on screen, as the web app last sent it.
/// A small file of the app's own (names only, no token), so it is there when Siri asks with the app
/// closed. Never UserDefaults: that would need a required-reason entry in PrivacyInfo.xcprivacy.
struct ShortcutRoutine: Codable, Equatable {
    let id: String
    let name: String
    let detail: String
}

enum ShortcutRoutineStore {
    private static var fileURL: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("shortcut-routines.json")
    }

    static func read() -> [ShortcutRoutine] {
        guard let url = fileURL, let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([ShortcutRoutine].self, from: data)) ?? []
    }

    static func write(_ routines: [ShortcutRoutine]) throws {
        guard let url = fileURL else { return }
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(routines).write(to: url, options: .atomic)
    }
}

/// The start Siri asked for, held until the page is ready to take it: on a cold start the intent runs
/// long before any JavaScript does. Taken once. A request nobody took goes stale, so a start asked for
/// while signed out can't fire minutes later.
final class RoutineStartInbox {
    static let shared = RoutineStartInbox()
    static let arrived = Notification.Name("HuddleRoutineStartArrived")
    private static let goodFor: TimeInterval = 120

    private let lock = NSLock()
    private var pending: (routineId: String, at: Date)?

    func put(_ routineId: String) {
        lock.lock()
        pending = (routineId, Date())
        lock.unlock()
        NotificationCenter.default.post(name: Self.arrived, object: nil)
    }

    func take() -> String? {
        lock.lock()
        defer { lock.unlock() }
        guard let request = pending else { return nil }
        pending = nil
        return Date().timeIntervalSince(request.at) <= Self.goodFor ? request.routineId : nil
    }
}

@available(iOS 16.0, *)
struct RoutineEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Routine"
    static var defaultQuery = RoutineQuery()

    let id: String
    let name: String
    let detail: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(detail)")
    }

    init(_ routine: ShortcutRoutine) {
        id = routine.id
        name = routine.name
        detail = routine.detail
    }
}

@available(iOS 16.0, *)
struct RoutineQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [RoutineEntity] {
        ShortcutRoutineStore.read().filter { identifiers.contains($0.id) }.map(RoutineEntity.init)
    }

    func entities(matching string: String) async throws -> [RoutineEntity] {
        ShortcutRoutineStore.read()
            .filter { $0.name.localizedCaseInsensitiveContains(string) }
            .map(RoutineEntity.init)
    }

    /// Every routine: this is also the list Siri learns the spoken phrase from.
    func suggestedEntities() async throws -> [RoutineEntity] {
        ShortcutRoutineStore.read().map(RoutineEntity.init)
    }
}

@available(iOS 16.0, *)
struct StartRoutineIntent: AppIntent {
    static var title: LocalizedStringResource = "Start Routine"
    static var description = IntentDescription("Opens Huddle and starts one of your routines.")

    /// Always in the app (Nate, Dec 19): starting in the background would need a second way to start a
    /// routine. iOS 26 replaced `openAppWhenRun` with `supportedModes`; older versions read the first.
    static var openAppWhenRun: Bool = true
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "Routine")
    var routine: RoutineEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Start \(\.$routine)")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        RoutineStartInbox.shared.put(routine.id)
        return .result()
    }
}

@available(iOS 16.0, *)
struct HuddleShortcuts: AppShortcutsProvider {
    static var shortcutTileColor: ShortcutTileColor = .orange

    /// "Start" and "Open" do the same (Nate, 2026-12-26, having said "open" without thinking and landed on
    /// Log with nothing started). "Open Huddle" names no routine, so Siri just opens the app. Every phrase
    /// counts once per routine toward Apple's limit of 1,000. `.applicationName` is the display name, so Huddle Lower answers to
    /// "Huddle Lower" and neither app starts the other's routines.
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartRoutineIntent(),
            phrases: [
                "Start \(\.$routine) in \(.applicationName)",
                "Open \(\.$routine) in \(.applicationName)",
            ],
            shortTitle: "Start Routine",
            systemImageName: "figure.strengthtraining.traditional"
        )
    }
}
