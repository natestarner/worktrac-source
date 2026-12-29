import Foundation
import HealthKit
import WatchKit

/// The workout in Apple Health for as long as someone trains with this Watch: live heart rate, the app kept
/// running with the wrist down (which is what lets "rest's up" tap it on time), and one workout saved to
/// Health at the end.
///
/// It is the wearer's: started for somebody else's sets, for the tap, it is thrown away at the end, where Huddle
/// has been told whose Apple Health this is.
///
/// Heart rate is only shown. Nothing read here is stored, sent to the iPhone or to Huddle's servers. With
/// Health refused, everything else works; only the tap then waits until the wrist is raised.
@MainActor
final class HealthWorkout: NSObject, ObservableObject {
    static let shared = HealthWorkout()

    enum Saved { case saving, saved, not }

    @Published private(set) var heartRate: Int?
    @Published private(set) var averageHeartRate: Int?
    @Published private(set) var saved: Saved = .not
    /// They said no, and haven't been told yet what that changes. Said once (Screens.swift#HealthOffView).
    @Published private(set) var shouldSayItIsOff = false

    private let store = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var starting = false
    private var openedForWorkout = false
    private var startedAt = 0.0
    private var nudges: [Timer] = []
    /// When this Watch taps next, for each of `nudges`, and when it last did.
    private var nudgeTimes: [Double] = []
    private var nudgedAt = 0.0

    /// Kept through a crash, like the workout.
    private static var wasWearers: Bool {
        get { UserDefaults.standard.bool(forKey: "workoutIsWearers") }
        set { UserDefaults.standard.set(newValue, forKey: "workoutIsWearers") }
    }

    private static let saidItIsOff = "saidHealthIsOff"
    func saidItIsOff() {
        UserDefaults.standard.set(true, forKey: Self.saidItIsOff)
        shouldSayItIsOff = false
    }

    /// Shorter than this it was opened by mistake, and isn't kept.
    private static let shortest: TimeInterval = 60

    var isRunning: Bool { session != nil }

    // MARK: Keeping up with the workout

    /// Runs while anyone is in a routine. Called after every change, from either side.
    /// watchOS starts a workout only for an app on screen, or one it has just opened for a workout.
    func follow(_ workout: WatchWorkout, opened: Bool = false) {
        #if DEBUG
        if Demo.screen != nil { return }
        #endif
        if opened { openedForWorkout = true }
        if workout.wearerIsTraining { Self.wasWearers = true }
        if workout.training.isEmpty {
            if session != nil { Task { await end() } }
        } else if session == nil, !starting, workout.isForThisWatch,
                  openedForWorkout || WKApplication.shared().applicationState != .background {
            Task { await start() }
        }
        scheduleNudges(workout)
    }

    private func start() async {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        starting = true
        openedForWorkout = false
        defer { starting = false }
        let allowed = await isAllowed()
        shouldSayItIsOff = allowed == false && !UserDefaults.standard.bool(forKey: Self.saidItIsOff)
        guard allowed == true, !PhoneLink.shared.workout.training.isEmpty else { return }
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        guard let session = try? HKWorkoutSession(healthStore: store, configuration: configuration) else { return }
        let source = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
        await run(session, source: source)
    }

    /// Nil when it isn't known: the question failed, or has no answer yet. Then nothing is said, and the next set or
    /// the next opening asks again. Someone who had just allowed everything was told it was off (Nate, 2026-12-27), so
    /// anything but a yes is looked at again before it counts.
    private func isAllowed() async -> Bool? {
        let asked: Void? = try? await store.requestAuthorization(
            toShare: [HKQuantityType.workoutType()], read: [HKQuantityType(.heartRate)])
        for wait in [0, 1, 2] {
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            if store.authorizationStatus(for: HKQuantityType.workoutType()) == .sharingAuthorized { return true }
        }
        let isNo = store.authorizationStatus(for: HKQuantityType.workoutType()) == .sharingDenied
        return asked != nil && isNo ? false : nil
    }

    /// One left running by a crash: carried on, not started twice.
    func recover() async {
        guard session == nil, !starting else { return }
        // Until it is known whether there is one, `follow` must not start another.
        starting = true
        if let found = try? await store.recoverActiveWorkoutSession() { await run(found, source: nil) }
        starting = false
        follow(PhoneLink.shared.workout)
    }

    private func run(_ new: HKWorkoutSession, source: HKLiveWorkoutDataSource?) async {
        let builder = new.associatedWorkoutBuilder()
        builder.dataSource = source ?? HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: new.workoutConfiguration)
        new.delegate = self
        builder.delegate = self
        session = new
        self.builder = builder
        heartRate = nil
        averageHeartRate = nil
        saved = .not
        if source != nil {
            Self.wasWearers = PhoneLink.shared.workout.wearerIsTraining
            let now = Date()
            new.startActivity(with: now)
            try? await builder.beginCollection(at: now)
        }
        // A recovered one was told when it started, and may have started long ago.
        startedAt = ((builder.startDate ?? Date()).timeIntervalSince1970 * 1000).rounded()
        let from = startedAt
        PhoneLink.shared.change { workout, _ in workout.setRecording(from: from) }
    }

    func end() async {
        guard let session = session, let builder = builder else { return }
        self.session = nil
        self.builder = nil
        heartRate = nil
        // Ended by watchOS or another app, it may be told late. Health counts only the time it ran.
        let now = session.endDate ?? Date()
        let from = startedAt
        let ran = min(builder.elapsedTime, now.timeIntervalSince(builder.startDate ?? now))
        session.end()
        guard ran >= Self.shortest, Self.wasWearers else {
            builder.discardWorkout()
            tell(from, now, .tooShort) // or not theirs: either way nothing is in Health
            return
        }
        saved = .saving
        do {
            try await builder.endCollection(at: now)
            let done = try await builder.finishWorkout() != nil
            saved = done ? .saved : .not
            tell(from, now, done ? .saved : .unsure)
        } catch {
            saved = .not
            tell(from, now, .failed)
        }
    }

    private func tell(_ from: Double, _ to: Date, _ outcome: WatchRecording.Outcome) {
        let to = (to.timeIntervalSince1970 * 1000).rounded()
        PhoneLink.shared.change { workout, _ in workout.setRecording(from: from, to: to, outcome: outcome) }
    }

    // MARK: Rest's up

    /// A tap on the wrist the moment each rest reaches its target, and at each change of a timed routine.
    private func scheduleNudges(_ workout: WatchWorkout) {
        nudges.forEach { $0.invalidate() }
        nudges = []
        nudgeTimes = []
        let now = nowMs()
        for person in workout.training {
            if let place = workout.places[person.id], let run = place.timed {
                // One it only follows too, or every one of the iPhone's alerts would cover it.
                run.changes(after: now).forEach { nudge(at: $0) }
            } else if let rest = workout.rest(person.id, now: now), !rest.isUp(now) {
                nudge(at: rest.upAt)
            }
            // Forgotten: the workout must not run on for days.
            at(workout.lapsesAt(person.id)) {
                PhoneLink.shared.change { $0.expire(now: $1) }
                HealthWorkout.shared.follow(PhoneLink.shared.workout)
            }
        }
    }

    private func nudge(at time: Double) {
        nudgeTimes.append(time)
        at(time) {
            HealthWorkout.shared.nudgedAt = nowMs()
            WKInterfaceDevice.current().play(.notification)
        }
    }

    /// Whether one of the iPhone's alerts would only cover Huddle with what the wrist is told anyway. Asleep, this
    /// Watch taps for nothing: with the wrist down that is without a workout running, so with Health refused.
    func alreadySays(_ kind: String?, personId: Int?) -> Bool {
        let isAwake = isRunning || WKApplication.shared().applicationState == .active
        if isAwake, PhoneLink.shared.workout.plays(kind, personId: personId) { return true }
        return (nudgeTimes + [nudgedAt]).contains { abs($0 - nowMs()) < 3000 }
    }

    private func at(_ time: Double, _ act: @escaping @MainActor () -> Void) {
        let timer = Timer(fire: Date(timeIntervalSince1970: time / 1000), interval: 0, repeats: false) { _ in
            Task { @MainActor in act() }
        }
        RunLoop.main.add(timer, forMode: .common)
        nudges.append(timer)
    }
}

extension HealthWorkout: HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
                                    from fromState: HKWorkoutSessionState, date: Date) {
        // Another app started a workout, or watchOS ended this one. What was measured is kept.
        guard toState == .ended || toState == .stopped else { return }
        Task { @MainActor in if self.session === workoutSession { await self.end() } }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        Task { @MainActor in if self.session === workoutSession { await self.end() } }
    }

    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

    nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        let type = HKQuantityType(.heartRate)
        guard collectedTypes.contains(type), let statistics = workoutBuilder.statistics(for: type) else { return }
        let unit = HKUnit.count().unitDivided(by: .minute())
        let latest = statistics.mostRecentQuantity().map { Int($0.doubleValue(for: unit).rounded()) }
        let average = statistics.averageQuantity().map { Int($0.doubleValue(for: unit).rounded()) }
        Task { @MainActor in
            guard self.session != nil else { return }
            self.heartRate = latest
            self.averageHeartRate = average
        }
    }
}
