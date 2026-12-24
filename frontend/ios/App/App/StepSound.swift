import AVFoundation
import Capacitor
import UIKit
import UserNotifications

/// The beep at a step change while Huddle is off screen, played by Huddle itself.
///
/// A notification's own sound isn't enough: while the iPhone is locked, iOS hands notifications to a worn
/// Apple Watch and the iPhone stays silent. So while the workout keeps this process running
/// (WorkoutSessionPlugin), this takes the sound out of the coming step's notification and plays it on time.
/// Anything that stops it (no workout, a phone call, this process gone) leaves the notification its sound.
///
/// iOS lets an app start a sound off screen only with the `audio` background mode, which App Review may
/// refuse (2.5.4). So the Fastfile gives it to Huddle Lower alone, and without it nothing here runs.
@available(iOS 16.2, *)
@MainActor
final class StepSound {
    static let shared = StepSound()

    /// How long before the step its notification is silenced. Short, so that if the process dies at most one
    /// step goes unheard.
    private static let lead: TimeInterval = 1.5

    private let allowed = (Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String])?.contains("audio") ?? false
    private lazy var player: AVAudioPlayer? = Bundle.main.url(forResource: "step", withExtension: "wav")
        .flatMap { try? AVAudioPlayer(contentsOf: $0) }
    private var timer: Timer?
    /// The step whose notification was silenced, so whose beep is ours to play.
    private var taken: Date?

    /// The next step change, or nil when none is coming.
    func expect(_ at: Date?) {
        timer?.invalidate()
        timer = nil
        if taken != nil, taken != at {
            taken = nil
            release()
        }
        guard allowed, let at = at else { return }
        timer = Timer.scheduledTimer(withTimeInterval: max(0, at.timeIntervalSinceNow - Self.lead), repeats: false) { _ in
            Task { @MainActor in await StepSound.shared.take(at) }
        }
    }

    /// The step is here. Late ones stay silent: the process was stopped, and the moment has passed.
    func play(_ at: Date) {
        guard taken == at else { return }
        taken = nil
        // On screen, the page plays its own beep.
        guard abs(at.timeIntervalSinceNow) < 1, UIApplication.shared.applicationState != .active, player?.play() == true else {
            release()
            return
        }
        CAPLog.print("[step-sound] played")
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: UInt64(((self.player?.duration ?? 0) + 0.2) * 1_000_000_000))
            if self.taken == nil { self.release() }
        }
    }

    private func take(_ at: Date) async {
        guard WorkoutSessionPlugin.isRunning, UIApplication.shared.applicationState != .active, let player = player else { return }
        // No notification is waiting when the person said no to them, or when the Apple Watch runs this
        // routine and taps the wrist itself. Then there is nothing to stand in for.
        let center = UNUserNotificationCenter.current()
        guard await center.notificationSettings().soundSetting == .enabled,
              let request = await center.pendingNotificationRequests().first(where: { Self.isStep($0, at) }),
              let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return }
        do {
            // Mixing leaves the person's music alone, and iOS refuses an off-screen start without it. Unlike the
            // page's beeps this one ignores the silent switch: no category that obeys it plays off screen.
            try AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            CAPLog.print("[step-sound] left to the notification:", error.localizedDescription)
            return
        }
        player.prepareToPlay()
        let left = at.timeIntervalSinceNow
        guard left > 0.1 else {
            release()
            return
        }
        content.sound = nil
        // The same identifier, so this replaces the one waiting.
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)
        // Set before the wait: the step may arrive during it.
        taken = at
        do {
            try await center.add(UNNotificationRequest(identifier: request.identifier, content: content, trigger: trigger))
        } catch {
            CAPLog.print("[step-sound] could not silence the notification:", error.localizedDescription)
            if taken == at {
                taken = nil
                release()
            }
        }
    }

    private func release() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private static func isStep(_ request: UNNotificationRequest, _ at: Date) -> Bool {
        guard let its = LiveActivityCard.stepTime(request) else { return false }
        return abs(its.timeIntervalSince(at)) < 0.5
    }
}
