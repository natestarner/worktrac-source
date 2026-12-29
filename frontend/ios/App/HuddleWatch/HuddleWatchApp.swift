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
        Task { @MainActor in HealthWorkout.shared.follow(PhoneLink.shared.workout, opened: true) }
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
