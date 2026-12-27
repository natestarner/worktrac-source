import Foundation

/// The file the app writes and the widget reads, in the App Group they share. It holds names, dates and counts:
/// no weight, no token.
enum WeekStore {
    static let widgetKind = "this-week"

    private static var fileURL: URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "HuddleAppGroup") as? String else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("weeks.json")
    }

    /// Nil when nobody is signed in, or Huddle hasn't been opened since the update that brought the widget.
    static func read() -> WeekFile? {
        guard let url = fileURL, let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(WeekFile.self, from: data)
    }

    static func write(_ file: WeekFile) throws {
        guard let url = fileURL else { throw CocoaError(.fileNoSuchFile) }
        // Readable while the phone is locked, or the Lock Screen's widget would go blank there.
        try JSONEncoder().encode(file).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func clear() {
        guard let url = fileURL else { return }
        try? FileManager.default.removeItem(at: url)
    }
}
