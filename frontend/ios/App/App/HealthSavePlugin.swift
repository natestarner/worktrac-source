import Capacitor
import Foundation
import HealthKit
import UIKit

/// Saves finished workouts to Apple Health (page side: frontend/src/lib/native/health.js, which decides which).
/// Only the time and "strength training": nothing is read, and nothing leaves the phone.
///
/// Only on an iPhone. An iPad can't hear from the Apple Watch, so it can't know what the Watch saved.
@objc(HealthSavePlugin)
public class HealthSavePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HealthSavePlugin"
    public let jsName = "HealthSave"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "access", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise)
    ]

    private let store = HKHealthStore()

    private var access: String {
        guard UIDevice.current.userInterfaceIdiom == .phone, HKHealthStore.isHealthDataAvailable() else { return "none" }
        switch store.authorizationStatus(for: HKQuantityType.workoutType()) {
        case .sharingAuthorized: return "allowed"
        case .notDetermined: return "ask"
        default: return "refused"
        }
    }

    @objc func access(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["access": self.access]) }
    }

    /// Apple's own page, which iOS shows once. Answers with what the person chose.
    @objc func ask(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.access == "ask" else { return call.resolve(["access": self.access]) }
            self.store.requestAuthorization(toShare: [HKQuantityType.workoutType()], read: []) { _, error in
                if let error = error { CAPLog.print("[health] could not ask:", error.localizedDescription) }
                DispatchQueue.main.async { call.resolve(["access": self.access]) }
            }
        }
    }

    /// Answers "saved", "onWatch" (the Watch has it: never save it here) or "later".
    ///
    /// `id` is the same for the same workout, so saving it again replaces it. That makes a retry safe: iOS can
    /// answer with neither a workout nor an error, and then it may or may not be there (Apple's forum, 825838).
    @objc func save(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let from = call.getDouble("from"), let to = call.getDouble("to"), to > from else {
            return call.reject("id, from and to are required")
        }
        DispatchQueue.main.async {
            let later = { (why: String) in
                CAPLog.print("[health] not saved yet:", why)
                DispatchQueue.main.async { call.resolve(["result": "later"]) }
            }
            // Health is locked with the phone.
            guard self.access == "allowed", UIApplication.shared.isProtectedDataAvailable else { return later("no access") }
            switch WatchLink.shared.onWatch(from: from, to: to) {
            case .yes: return call.resolve(["result": "onWatch"])
            case .notYet: return later("the Watch is still recording")
            case .no: break
            }
            let configuration = HKWorkoutConfiguration()
            configuration.activityType = .traditionalStrengthTraining
            configuration.locationType = .indoor
            let builder = HKWorkoutBuilder(healthStore: self.store, configuration: configuration, device: .local())
            let start = Date(timeIntervalSince1970: from / 1000), end = Date(timeIntervalSince1970: to / 1000)
            let details: [String: Any] = [
                HKMetadataKeySyncIdentifier: id,
                // The highest replaces the others, so the time of saving always wins.
                HKMetadataKeySyncVersion: NSNumber(value: Date().timeIntervalSince1970.rounded())
            ]
            builder.beginCollection(withStart: start) { _, error in
                if let error = error { return later(error.localizedDescription) }
                builder.addMetadata(details) { _, error in
                    if let error = error { return later(error.localizedDescription) }
                    builder.endCollection(withEnd: end) { _, error in
                        if let error = error { return later(error.localizedDescription) }
                        builder.finishWorkout { workout, error in
                            guard workout != nil else { return later(error?.localizedDescription ?? "no answer from Health") }
                            DispatchQueue.main.async { call.resolve(["result": "saved"]) }
                        }
                    }
                }
            }
        }
    }
}
