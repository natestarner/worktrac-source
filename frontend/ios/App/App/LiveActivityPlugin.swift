import ActivityKit
import Capacitor
import Foundation
import UIKit
import UserNotifications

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
        do {
            let now = try LiveActivityCard.Face(call.options)
            let ahead = try (call.options["ahead"] as? [[AnyHashable: Any]] ?? []).map { try LiveActivityCard.Face($0) }
            Task { @MainActor in
                LiveActivityCard.shared.show(now, ahead: ahead)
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

    /// One thing for the card to say, and when to say it (now, without `at`).
    struct Face {
        let key: String
        let state: HuddleActivityAttributes.ContentState
        let staleDate: Date?
        let at: Date?

        /// As lib/native/liveActivity.js writes it. JavaScript numbers arrive as NSNumber.
        init(_ fields: [AnyHashable: Any]) throws {
            guard let key = fields["key"] as? String, let text = fields["content"] as? String else {
                throw CocoaError(.coderValueNotFound)
            }
            self.key = key
            state = try JSONDecoder().decode(HuddleActivityAttributes.ContentState.self, from: Data(text.utf8))
            let staleAt = (fields["staleAt"] as? NSNumber)?.doubleValue ?? 0
            staleDate = staleAt > 0 ? staleAt.asDate : nil
            at = (fields["at"] as? NSNumber)?.doubleValue.asDate
        }
    }

    private var last: Task<Void, Never>?
    private var asked = false
    /// The routine or rest whose card is up, and the one whose card the person swiped away: that one
    /// stays away. The next routine or rest gets a card again.
    private var shownKey: String?
    private var dismissedKey: String?
    /// The step changes still to come, soonest first. The page moves the card itself while it runs; these
    /// are for when iOS keeps this process going with the page frozen, which only a workout session does
    /// (WorkoutSessionPlugin).
    private var ahead: [Face] = []
    private var timer: Timer?
    /// The change whose notification has been taken back, and how long before it that happens.
    private var quieted: Date?
    private static let quietLead: TimeInterval = 2

    private var current: Card? {
        Card.activities.first(where: { $0.activityState == .active || $0.activityState == .stale })
    }

    private var isUp: Bool { current != nil && ActivityAuthorizationInfo().areActivitiesEnabled }

    func show(_ face: Face, ahead: [Face]) {
        asked = true
        self.ahead = ahead
        enqueue { await self.apply(key: face.key, state: face.state, staleDate: face.staleDate) }
        waitForNext()
    }

    private func waitForNext() {
        timer?.invalidate()
        timer = nil
        guard let next = ahead.first?.at else { return }
        // First to take back the step's notification, then to make the change.
        let wake = quieted == next ? next : next.addingTimeInterval(-Self.quietLead)
        timer = Timer.scheduledTimer(withTimeInterval: max(0, wake.timeIntervalSinceNow), repeats: false) { _ in
            Task { @MainActor in LiveActivityCard.shared.moveOn() }
        }
    }

    /// Straight to the latest change that is due: the process may have been stopped across several.
    private func moveOn() {
        var due: Face?
        while let first = ahead.first, let at = first.at, at.timeIntervalSinceNow <= 0.05 { due = ahead.removeFirst() }
        if let due = due {
            enqueue { await self.apply(key: due.key, state: due.state, staleDate: due.staleDate) }
            // In sight, the page has its own sound. With no card up, the step's notification was left alone.
            if isUp, UIApplication.shared.applicationState != .active { Self.playStepSound() }
        }
        if let next = ahead.first?.at, next.timeIntervalSinceNow <= Self.quietLead + 0.05 {
            quieted = next
            if isUp { Self.takeBackNotification(for: next) }
        }
        waitForNext()
    }

    /// The page left a notification for every coming step (lib/native/notifications.js), for when this
    /// process is stopped or the card isn't there. Each is taken back only seconds before the card says the
    /// same thing, so if iOS stops us the rest still come.
    private static func takeBackNotification(for at: Date) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { requests in
            let ids = requests.filter { request in
                guard let extra = request.content.userInfo["cap_extra"] as? [String: Any],
                      extra["kind"] as? String == "step",
                      let its = (extra["at"] as? NSNumber)?.doubleValue else { return false }
                return abs(its.asDate.timeIntervalSince(at)) < 1
            }.map { $0.identifier }
            center.removePendingNotificationRequests(withIdentifiers: ids)
        }
    }

    /// A notification with a sound and no words: iOS plays it and shows nothing. Not the card's own alert
    /// (AlertConfiguration), which made no sound on a locked phone whose screen was dark (2026-12-24), and
    /// not audio of our own, which needs a background mode Apple refuses for a beep. It obeys the silent
    /// switch and Focus like any other notification.
    private static func playStepSound() {
        let content = UNMutableNotificationContent()
        content.sound = UNNotificationSound(named: UNNotificationSoundName("step.wav"))
        let request = UNNotificationRequest(identifier: "huddle-step-sound", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            if let error = error { CAPLog.print("[live-activity] no step sound:", error.localizedDescription) }
        }
    }

    func end() {
        asked = true
        ahead = []
        waitForNext()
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
        if let card = current {
            shownKey = key
            await card.update(content)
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
