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
        CAPPluginMethod(name: "cards", returnType: CAPPluginReturnPromise),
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

    /// The page's card for every part of the routine playing, or none (lib/native/liveActivity.js).
    @objc func cards(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            call.resolve()
            return
        }
        let text = call.getString("cards") ?? ""
        Task { @MainActor in
            LiveActivityCard.shared.watchCards = WatchCards(json: text)
            call.resolve()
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

        /// As WatchCards writes it: the card's own fields, `at` among them.
        init(card: [String: Any]) throws {
            let data = try JSONSerialization.data(withJSONObject: card)
            var fields: [AnyHashable: Any] = ["content": String(decoding: data, as: UTF8.self)]
            for name in ["key", "staleAt", "at"] { fields[AnyHashable(name)] = card[name] }
            try self.init(fields)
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
    /// The page's own card for every part of the routine playing, when the Watch can move it.
    var watchCards: WatchCards?

    private var current: Card? {
        Card.activities.first(where: { $0.activityState == .active || $0.activityState == .stale })
    }

    func show(_ face: Face, ahead: [Face]) {
        asked = true
        self.ahead = ahead
        enqueue { await self.apply(key: face.key, state: face.state, staleDate: face.staleDate) }
        waitForNext()
    }

    /// A tap on the Watch in that routine, heard while the page is frozen and can't put it on the card
    /// (WatchLink). Only ever changes the routine's own card, and only while it is up; whatever the page says
    /// when it next runs replaces this. With Huddle in front the page says it itself.
    func follow(_ routine: WatchRoutine) {
        guard let cards = watchCards, cards.runKey == routine.run.key, shownKey == cards.cardKey, current != nil,
              UIApplication.shared.applicationState != .active else { return }
        if routine.ended != nil {
            // Saved or thrown away there: nothing is left to show.
            watchCards = nil
            end()
            return
        }
        guard let state = routine.timed,
              let cardsNow = cards.faces(after: state, time: { $0.asDate.formatted(date: .omitted, time: .shortened) }),
              let faces = try? cardsNow.map({ try Face(card: $0) }), let first = faces.first else { return }
        show(first, ahead: Array(faces.dropFirst()))
    }

    private func waitForNext() {
        timer?.invalidate()
        timer = nil
        guard let next = ahead.first?.at else { return }
        timer = Timer.scheduledTimer(withTimeInterval: max(0, next.timeIntervalSinceNow), repeats: false) { _ in
            Task { @MainActor in LiveActivityCard.shared.moveOn() }
        }
    }

    /// Straight to the latest change that is due: the process may have been stopped across several.
    private func moveOn() {
        var due: Face?
        while let first = ahead.first, let at = first.at, at.timeIntervalSinceNow <= 0.05 { due = ahead.removeFirst() }
        if let due = due {
            enqueue { await self.apply(key: due.key, state: due.state, staleDate: due.staleDate) }
            if let at = due.at { Self.clearNotifications(before: at) }
        }
        waitForNext()
    }

    /// Each step's notification (lib/native/notifications.js) replaces the one before, so a routine leaves
    /// one on the Lock Screen and never a pile. The page clears the last one when Huddle is opened.
    private static func clearNotifications(before at: Date) {
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { delivered in
            let ids = delivered.map { $0.request }.filter { request in
                guard let extra = request.content.userInfo["cap_extra"] as? [String: Any],
                      extra["kind"] as? String == "step",
                      let its = (extra["at"] as? NSNumber)?.doubleValue else { return false }
                return its.asDate < at.addingTimeInterval(-0.5)
            }.map { $0.identifier }
            center.removeDeliveredNotifications(withIdentifiers: ids)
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
