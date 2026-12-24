import ActivityKit
import Capacitor
import Foundation
import HealthKit
import UIKit

/// A workout in Apple Health for as long as a routine moves on by itself (lib/native/workoutSession.js).
/// It is the only thing that keeps iOS running this app on a locked phone, which is what lets
/// LiveActivityCard put each coming step on the Lock Screen on time.
///
/// Nothing is read from Health and nothing is saved: the workout is discarded when it ends. iOS 26 and
/// later; anywhere else, or with permission refused, every call answers "off", and the routine, its card
/// and its notifications carry on without it.
@objc(WorkoutSessionPlugin)
public class WorkoutSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WorkoutSessionPlugin"
    public let jsName = "WorkoutSession"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "keep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise)
    ]

    private let store = HKHealthStore()
    /// A `RoutineWorkout`; untyped because iPhones before iOS 26 have none.
    private var workout: AnyObject? { didSet { Self.isRunning = workout != nil } }
    /// Whether iOS is keeping this app running for a routine (StepSound). Main queue only.
    private(set) static var isRunning = false
    private var ending: Timer?
    /// The routine whose workout was stopped by something other than Huddle, such as another app starting
    /// one. It isn't started again: the two apps would keep taking it from each other.
    private var lostKey: String?
    /// Asked in this launch. Someone who gets past Apple's page without answering isn't asked again until
    /// the next one.
    private var asked = false

    private var permission: HKAuthorizationStatus { store.authorizationStatus(for: HKQuantityType.workoutType()) }

    override public func load() {
        guard #available(iOS 26.0, *), HKHealthStore.isHealthDataAvailable(), permission == .sharingAuthorized else { return }
        // One left behind by a launch that crashed or was killed. The page starts a new one if a routine is
        // still playing.
        store.recoverActiveWorkoutSession { session, _ in
            guard let session = session else { return }
            DispatchQueue.main.async {
                guard self.workout == nil else { return }
                RoutineWorkout.discard(session)
            }
        }
    }

    /// Keeps a workout running until `until` (milliseconds) for the routine `key`, starting one if there is
    /// none. Answers "on", "off", or "ask" when the person hasn't been asked yet.
    @objc func keep(_ call: CAPPluginCall) {
        let key = call.getString("key") ?? ""
        let until = Date(timeIntervalSince1970: (call.getDouble("until") ?? 0) / 1000)
        DispatchQueue.main.async {
            guard #available(iOS 26.0, *), HKHealthStore.isHealthDataAvailable(),
                  ActivityAuthorizationInfo().areActivitiesEnabled else {
                call.resolve(["state": "off"])
                return
            }
            switch self.permission {
            case .sharingAuthorized:
                self.run(key: key, until: until)
                call.resolve(["state": self.workout == nil ? "off" : "on"])
            case .notDetermined:
                call.resolve(["state": self.asked ? "off" : "ask"])
            default:
                self.stop()
                call.resolve(["state": "off"])
            }
        }
    }

    /// Apple's own permission page. Answers once the person is done with it, whatever they chose.
    @objc func ask(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *), HKHealthStore.isHealthDataAvailable() else {
            call.resolve()
            return
        }
        store.requestAuthorization(toShare: [HKQuantityType.workoutType()], read: []) { _, error in
            if let error = error { CAPLog.print("[workout-session] could not ask:", error.localizedDescription) }
            DispatchQueue.main.async {
                self.asked = true
                call.resolve()
            }
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.stop()
            call.resolve()
        }
    }

    @available(iOS 26.0, *)
    private func run(key: String, until: Date) {
        guard until > Date() else {
            stop()
            return
        }
        if workout == nil {
            // iOS starts a workout only for an app on screen.
            guard key != lostKey, UIApplication.shared.applicationState != .background else { return }
            do {
                workout = try RoutineWorkout(store: store) { [weak self] ended in
                    guard let self = self, self.workout === ended else { return }
                    CAPLog.print("[workout-session] stopped by iOS or another app")
                    self.lostKey = key
                    self.stop()
                }
            } catch {
                CAPLog.print("[workout-session] could not start:", error.localizedDescription)
                return
            }
        }
        // The page is frozen on a locked phone, so the end can't wait for it to say so.
        ending?.invalidate()
        let timer = Timer(fire: until, interval: 0, repeats: false) { [weak self] _ in self?.stop() }
        RunLoop.main.add(timer, forMode: .common)
        ending = timer
    }

    private func stop() {
        ending?.invalidate()
        ending = nil
        if #available(iOS 26.0, *) { (workout as? RoutineWorkout)?.discard() }
        workout = nil
    }
}

@available(iOS 26.0, *)
private final class RoutineWorkout: NSObject, HKWorkoutSessionDelegate {
    private let session: HKWorkoutSession
    private let onLost: (RoutineWorkout) -> Void

    /// `onLost`: it ended or failed without `discard`. Called on the main queue.
    init(store: HKHealthStore, onLost: @escaping (RoutineWorkout) -> Void) throws {
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        session = try HKWorkoutSession(healthStore: store, configuration: configuration)
        self.onLost = onLost
        super.init()
        session.delegate = self
        let now = Date()
        session.startActivity(with: now)
        session.associatedWorkoutBuilder().beginCollection(withStart: now) { _, error in
            if let error = error { CAPLog.print("[workout-session] collection:", error.localizedDescription) }
        }
    }

    func discard() {
        session.delegate = nil
        Self.discard(session)
    }

    static func discard(_ session: HKWorkoutSession) {
        session.associatedWorkoutBuilder().discardWorkout()
        session.end()
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
                        from fromState: HKWorkoutSessionState, date: Date) {
        guard toState == .stopped || toState == .ended else { return }
        DispatchQueue.main.async { self.onLost(self) }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        CAPLog.print("[workout-session] failed:", error.localizedDescription)
        DispatchQueue.main.async { self.onLost(self) }
    }
}
