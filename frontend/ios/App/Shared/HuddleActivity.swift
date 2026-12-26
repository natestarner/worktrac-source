import ActivityKit
import Foundation

// What the Live Activity says, compiled into BOTH the app (which starts and changes it) and the
// HuddleWidgets extension (which draws it). iOS matches the two by this type's name.
//
// The web app builds it: frontend/src/components/timed/liveActivityContent.js, which explains every
// field. Everything but the first four is optional, so an older page and a newer app still understand
// each other. Times are epoch milliseconds, as JavaScript writes them.
@available(iOS 16.2, *)
struct HuddleActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        enum Kind: String, Codable, Hashable {
            case routine, review, rest
        }

        struct Resting: Codable, Hashable {
            var name: String
            var initial: String
            var color: String
            var next: String
            var startAt: Double
            var targetAt: Double
            var stopAt: Double
        }

        var kind: Kind
        var path: String
        var title: String
        var detail: String
        /// The routine's parts: [segments, segments over, 1 when the run is in it].
        var parts: [[Int]]?
        var startAt: Double?
        /// Absent on a step that waits for Done: it counts up.
        var endAt: Double?
        /// The clock's text while paused; the times above mean nothing then.
        var paused: String?
        var progress: Double?
        /// What to say once the content has gone stale.
        var after: String?
        var people: [Resting]?
    }
}

extension Double {
    /// Epoch milliseconds, as the page sends them.
    var asDate: Date { Date(timeIntervalSince1970: self / 1000) }
}
