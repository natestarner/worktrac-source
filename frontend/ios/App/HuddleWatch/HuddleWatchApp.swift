import HealthKit
import SwiftUI
import UserNotifications
import WatchKit

/// Huddle on Apple Watch: log the set, see the rest, leave the iPhone in the bag. There is no sign-in here
/// and no server: everything goes through the iPhone app (PhoneLink).
@main
struct HuddleWatchApp: App {
    @WKApplicationDelegateAdaptor private var delegate: WatchDelegate
    // Not observed here: the heart rate changes every few seconds, and everything on screen would be made again.
    private let phone = PhoneLink.shared
    private let health = HealthWorkout.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(phone)
                .environmentObject(health)
                #if DEBUG
                .modifier(DemoLook())
                #endif
                .onChange(of: phase) { _, now in
                    guard now == .active else { return }
                    phone.change { $0.expire(now: $1) } // and sends whatever is waiting
                    health.follow(phone.workout)
                }
        }
    }
}

final class WatchDelegate: NSObject, WKApplicationDelegate, UNUserNotificationCenterDelegate {
    func applicationDidFinishLaunching() {
        UNUserNotificationCenter.current().delegate = self
        Task { @MainActor in await HealthWorkout.shared.recover() }
    }

    /// A workout started on the iPhone opened Huddle here (WatchLink.openOnWatch). Which one is in the plan.
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        Task { @MainActor in
            // The plan can land a moment after this: wait for it rather than show the list of routines.
            if PhoneLink.shared.workout.training.isEmpty { Opening.shared.began() }
            HealthWorkout.shared.follow(PhoneLink.shared.workout, opened: true)
        }
    }

    /// The iPhone's "rest's up" or next step, which iOS sends here while this Watch is worn and the iPhone is
    /// locked. watchOS keeps it quiet with Huddle on screen unless this says otherwise.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        // What the page put in it (lib/native/notifications.js).
        let extra = notification.request.content.userInfo["cap_extra"] as? [String: Any]
        let kind = extra?["kind"] as? String, personId = (extra?["personId"] as? NSNumber)?.intValue
        Task { @MainActor in completionHandler(HealthWorkout.shared.alreadySays(kind, personId: personId) ? [] : [.banner, .sound]) }
    }

    func handleActiveWorkoutRecovery() {
        Task { @MainActor in await HealthWorkout.shared.recover() }
    }
}

/// Opened by the iPhone for a workout it has just started. Until that workout is here RootView waits, for no longer
/// than WatchWorkout.openWait.
@MainActor
final class Opening: ObservableObject {
    static let shared = Opening()
    /// When, in milliseconds. Nil once the workout is here or the wait is over.
    @Published private(set) var since: Double?

    func began() {
        let at = Date().timeIntervalSince1970 * 1000
        since = at
        Task {
            try? await Task.sleep(for: .seconds(WatchWorkout.openWait / 1000))
            if since == at { since = nil } // or it was opened again since, which has its own wait
        }
    }

    func over() { since = nil }
}
