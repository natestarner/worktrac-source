import Capacitor
import Foundation
import HealthKit
import UIKit

/// ⚠️ A TEST, Huddle Lower only, removed before this branch merges (the Fastfile refuses to build the App
/// Store app while it is here). The question: with an iPhone workout session running, does Huddle's web code
/// keep running while the phone is locked, and do its changes reach the Live Activity?
///
/// While the test is on and a routine plays, it holds a workout session and records two heartbeats a second
/// apart: this Swift code's own, and the page's. For each stretch in the background it keeps how many came
/// and the longest silence of each. The workout is thrown away at the end: nothing is saved to Health.
@objc(LockedPhoneTestPlugin)
public class LockedPhoneTestPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LockedPhoneTestPlugin"
    public let jsName = "LockedPhoneTest"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "beat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "results", returnType: CAPPluginReturnPromise)
    ]

    private struct Stretch: Codable {
        var began: Double
        var seconds: Double = 0
        var locked = false
        var session: String
        var pageBeats = 0
        var pageGap: Double = 0
        var appBeats = 0
        var appGap: Double = 0
        var cardChanges = 0
    }

    private let store = HKHealthStore()
    private var session: AnyObject?
    private var sessionState = "off"
    private var timer: Timer?
    private var stretch: Stretch?
    private var lastPage = Date()
    private var lastApp = Date()
    private let saved = "LockedPhoneTestResults"

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(back), name: UIApplication.willEnterForegroundNotification, object: nil)
        center.addObserver(self, selector: #selector(locked), name: UIApplication.protectedDataWillBecomeUnavailableNotification, object: nil)
        guard #available(iOS 16.2, *) else { return }
        center.addObserver(self, selector: #selector(cardChanged), name: LiveActivityCard.changed, object: nil)
    }

    @objc func start(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *), HKHealthStore.isHealthDataAvailable() else {
            call.reject("This test needs iOS 26 or later.")
            return
        }
        store.requestAuthorization(toShare: [HKQuantityType.workoutType()], read: []) { _, error in
            DispatchQueue.main.async {
                if let error = error {
                    self.sessionState = "refused: \(error.localizedDescription)"
                    call.resolve(["session": self.sessionState])
                    return
                }
                self.begin()
                call.resolve(["session": self.sessionState])
            }
        }
    }

    @available(iOS 26.0, *)
    private func begin() {
        guard session == nil else { return }
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        do {
            session = try TestWorkout(store: store, configuration: configuration) { [weak self] state in
                self?.sessionState = state
            }
            sessionState = "starting"
        } catch {
            sessionState = "failed: \(error.localizedDescription)"
        }
        lastApp = Date()
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.appBeat() }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.timer?.invalidate()
            self.timer = nil
            if #available(iOS 26.0, *) { (self.session as? TestWorkout)?.throwAway() }
            self.session = nil
            self.sessionState = "off"
            call.resolve()
        }
    }

    @objc func beat(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.note(\.pageBeats, \.pageGap, since: self.lastPage)
            self.lastPage = Date()
            call.resolve()
        }
    }

    @objc func results(_ call: CAPPluginCall) {
        call.resolve(["results": UserDefaults.standard.string(forKey: saved) ?? "[]"])
    }

    private func appBeat() {
        note(\.appBeats, \.appGap, since: lastApp)
        lastApp = Date()
    }

    private func note(_ count: WritableKeyPath<Stretch, Int>, _ gap: WritableKeyPath<Stretch, Double>, since last: Date) {
        guard var current = stretch else { return }
        let from = max(last.timeIntervalSince1970, current.began)
        current[keyPath: count] += 1
        current[keyPath: gap] = max(current[keyPath: gap], Date().timeIntervalSince1970 - from)
        stretch = current
    }

    @objc private func left() {
        stretch = Stretch(began: Date().timeIntervalSince1970, session: sessionState)
    }

    @objc private func locked() { stretch?.locked = true }

    @objc private func cardChanged() { stretch?.cardChanges += 1 }

    @objc private func back() {
        guard var done = stretch else { return }
        stretch = nil
        let now = Date().timeIntervalSince1970
        done.seconds = now - done.began
        // The silence that lasted until now counts too: a page frozen throughout never beat at all.
        done.pageGap = max(done.pageGap, now - max(lastPage.timeIntervalSince1970, done.began))
        done.appGap = max(done.appGap, now - max(lastApp.timeIntervalSince1970, done.began))
        guard done.seconds >= 20 else { return }
        let old = UserDefaults.standard.string(forKey: saved)?.data(using: .utf8)
        var all = old.flatMap { try? JSONDecoder().decode([Stretch].self, from: $0) } ?? []
        all.insert(done, at: 0)
        if let data = try? JSONEncoder().encode(Array(all.prefix(6))) {
            UserDefaults.standard.set(String(data: data, encoding: .utf8), forKey: saved)
        }
        notifyListeners("result", data: [:])
    }
}

/// The workout session itself, in a type of its own because iPhones before iOS 26 have none.
@available(iOS 26.0, *)
private final class TestWorkout: NSObject, HKWorkoutSessionDelegate {
    private let session: HKWorkoutSession
    private let builder: HKLiveWorkoutBuilder
    private let onState: (String) -> Void

    init(store: HKHealthStore, configuration: HKWorkoutConfiguration, onState: @escaping (String) -> Void) throws {
        session = try HKWorkoutSession(healthStore: store, configuration: configuration)
        builder = session.associatedWorkoutBuilder()
        self.onState = onState
        super.init()
        session.delegate = self
        session.startActivity(with: Date())
        builder.beginCollection(withStart: Date()) { _, error in
            if let error = error { print("[locked-test] collection:", error.localizedDescription) }
        }
    }

    func throwAway() {
        session.delegate = nil
        builder.discardWorkout()
        session.end()
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
                        from fromState: HKWorkoutSessionState, date: Date) {
        let text = toState == .running ? "running" : "state \(toState.rawValue)"
        DispatchQueue.main.async { self.onState(text) }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async { self.onState("failed: \(error.localizedDescription)") }
    }
}
