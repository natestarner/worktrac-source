import ActivityKit
import Capacitor
import Foundation

/// The page's side of the Lock Screen card (lib/native/liveActivity.js). The page says what the card
/// says; this puts it up, changes it and takes it down. It never decides anything about a workout.
///
/// iOS 16.2 and later. On an older iPhone, or with Live Activities turned off for Huddle, every call
/// answers and does nothing.
@objc(LiveActivityPlugin)
public class LiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveActivityPlugin"
    public let jsName = "LiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise)
    ]

    /// A launch where the page never says anything (signed out, or it failed to start) must not leave the
    /// last launch's card on the Lock Screen. Generous: a page that is only slow ends or adopts it itself.
    private static let silentLaunch: TimeInterval = 30

    override public func load() {
        guard #available(iOS 16.2, *) else { return }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: UInt64(Self.silentLaunch * 1_000_000_000))
            LiveActivityCard.shared.endIfNeverAsked()
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            call.resolve()
            return
        }
        guard let key = call.getString("key"),
              let data = call.getString("content")?.data(using: .utf8) else {
            call.reject("key and content are required")
            return
        }
        do {
            let state = try JSONDecoder().decode(HuddleActivityAttributes.ContentState.self, from: data)
            let staleAt = call.getDouble("staleAt") ?? 0
            Task { @MainActor in
                LiveActivityCard.shared.show(key: key, state: state, staleDate: staleAt > 0 ? staleAt.asDate : nil)
                call.resolve()
            }
        } catch {
            call.reject("Unreadable content: \(error)")
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            call.resolve()
            return
        }
        Task { @MainActor in
            LiveActivityCard.shared.end()
            call.resolve()
        }
    }
}

/// The one card. Changes run strictly in the order the page asked for them: each waits for the one
/// before, since iOS takes updates one at a time and a late one must not overwrite a newer one.
@available(iOS 16.2, *)
@MainActor
final class LiveActivityCard {
    static let shared = LiveActivityCard()

    private typealias Card = Activity<HuddleActivityAttributes>

    /// For LockedPhoneTestPlugin only.
    nonisolated static let changed = Notification.Name("HuddleLiveActivityChanged")

    private var last: Task<Void, Never>?
    private var asked = false
    /// The routine or rest whose card is up, and the one whose card the person swiped away: that one
    /// stays away. The next routine or rest gets a card again.
    private var shownKey: String?
    private var dismissedKey: String?

    func show(key: String, state: HuddleActivityAttributes.ContentState, staleDate: Date?) {
        asked = true
        enqueue { await self.apply(key: key, state: state, staleDate: staleDate) }
    }

    func end() {
        asked = true
        enqueue { await self.endAll() }
    }

    func endIfNeverAsked() {
        if !asked { end() }
    }

    private func enqueue(_ work: @escaping @MainActor () async -> Void) {
        let before = last
        last = Task { @MainActor in
            await before?.value
            await work()
        }
    }

    private func apply(key: String, state: HuddleActivityAttributes.ContentState, staleDate: Date?) async {
        let content = ActivityContent(state: state, staleDate: staleDate)
        // Including one an earlier launch put up: it is adopted, not replaced.
        if let card = Card.activities.first(where: { $0.activityState == .active || $0.activityState == .stale }) {
            shownKey = key
            await card.update(content)
            NotificationCenter.default.post(name: Self.changed, object: nil)
            return
        }
        // It was up and isn't now, and we didn't take it down (that clears shownKey): the person did.
        if let shownKey = shownKey {
            dismissedKey = shownKey
            self.shownKey = nil
        }
        guard key != dismissedKey, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        do {
            _ = try Card.request(attributes: HuddleActivityAttributes(), content: content, pushType: nil)
            shownKey = key
        } catch {
            // Too many cards already up, or Huddle is not in front. The next change tries again.
            CAPLog.print("[live-activity] iOS refused the card:", error.localizedDescription)
        }
    }

    private func endAll() async {
        shownKey = nil
        for card in Card.activities {
            await card.end(nil, dismissalPolicy: .immediate)
        }
    }
}
