import AppIntents
import Foundation

/// The pages a widget or a Control Center button opens.
enum HuddlePage {
    /// The routine list. It never starts anything: a link must not (shortcuts.js).
    static let routines = "/app/routines"
    static let trends = "/app/trends"

    /// The same kind of link an email has, so the app routes it the way it routes those (appLinks.js).
    static func link(_ path: String) -> URL? {
        guard let domain = Bundle.main.object(forInfoDictionaryKey: "HuddleLinkDomain") as? String else { return nil }
        return URL(string: "https://\(domain)\(path)")
    }
}

// What the Control Center buttons do. ⚠️ Both belong to the app AND the widget extension: iOS runs them in the
// app, and a button whose intent only the extension has opens nothing. Hidden from Shortcuts, where
// "Start Routine" and opening an app are already offered.

@available(iOS 18.0, *)
struct OpenHuddleIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Huddle"
    static let isDiscoverable = false
    static let openAppWhenRun = true

    func perform() async throws -> some IntentResult { .result() }
}

@available(iOS 18.0, *)
struct OpenRoutinesIntent: AppIntent {
    static let title: LocalizedStringResource = "Start a Routine"
    static let isDiscoverable = false
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult & OpensIntent {
        guard let url = HuddlePage.link(HuddlePage.routines) else { throw CocoaError(.fileNoSuchFile) }
        return .result(opensIntent: OpenURLIntent(url))
    }
}
