import Foundation
import WatchConnectivity
import WatchKit

/// The Watch's half of the link to the iPhone (App/WatchLink.swift), and the workout it keeps.
///
/// Every item stays here, on disk, until the iPhone says it has stored it. Nothing on screen waits for that.
@MainActor
final class PhoneLink: NSObject, ObservableObject {
    static let shared = PhoneLink()

    @Published private(set) var workout: WatchWorkout
    private let file = URL.documentsDirectory.appending(path: "workout.json")
    /// The iPhone's plan, as it came. Apart from the workout, because it is most of the size and never changes here:
    /// writing it again after every tap held up the next one.
    private let planFile = URL.documentsDirectory.appending(path: "plan.z")
    private let disk = DispatchQueue(label: "plan")

    private override init() {
        workout = (try? JSONDecoder().decode(WatchWorkout.self, from: Data(contentsOf: file))) ?? WatchWorkout()
        super.init()
        // One stored by an earlier build still has the plan inside.
        if let plan = Self.plan(try? Data(contentsOf: planFile)) { workout.restore(plan) }
        #if DEBUG
        if Demo.screen != nil {
            workout = Demo.workout()
            return
        }
        #endif
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// The one way to change the workout: applied, stored, then sent.
    func change(_ apply: (inout WatchWorkout, Double) -> Void) {
        var next = workout
        apply(&next, nowMs())
        workout = next
        store()
        sendWaiting()
    }

    private func store() {
        try? JSONEncoder().encode(workout.withoutPlan).write(to: file, options: Self.protection)
    }

    private nonisolated static let protection: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]

    private func store(plan: Data?) {
        disk.async { [planFile] in
            if let plan = plan { try? plan.write(to: planFile, options: Self.protection) } else { try? FileManager.default.removeItem(at: planFile) }
        }
    }

    private nonisolated static func plan(_ data: Data?) -> WatchPlan? {
        let json = data.flatMap { try? ($0 as NSData).decompressed(using: .zlib) as Data }
        return json.flatMap { try? JSONDecoder().decode(WatchPlan.self, from: $0) }
    }

    /// Everything the iPhone hasn't confirmed, again. Its key makes a repeat harmless.
    func sendWaiting() {
        let session = WCSession.default
        guard session.activationState == .activated else { return } // sent when it activates
        for item in workout.outbox {
            guard let data = try? JSONEncoder().encode(item) else { continue }
            let receipt = item.receipt
            let message: [String: Any] = [WatchItem.messageKey: data, "receipt": receipt]
            // sendMessage is what wakes the iPhone app. When the iPhone can't be reached, watchOS takes the
            // item and delivers it once it can, whether or not this app is still running.
            session.sendMessage(message, replyHandler: { @Sendable _ in
                Task { @MainActor in PhoneLink.shared.confirm([receipt]) }
            }, errorHandler: { @Sendable _ in
                let queued = session.outstandingUserInfoTransfers.contains { $0.userInfo["receipt"] as? String == receipt }
                if !queued { session.transferUserInfo(message) }
            })
        }
    }

    private func confirm(_ receipts: Set<String>) {
        guard workout.outbox.contains(where: { receipts.contains($0.receipt) }) else { return }
        workout.confirm(receipts)
        store()
    }

    fileprivate func take(have: [String], login: String?, plan: WatchPlan?, data: Data?, held: [String], unsaved: [String]) {
        var next = workout
        next.confirm(Set(have))
        next.take(plan, login: login, held: Set(held), unsaved: Set(unsaved), now: nowMs())
        next.expire(now: nowMs())
        workout = next
        store()
        store(plan: data)
        HealthWorkout.shared.follow(workout)
        guard workout.hasGone else { return }
        Task {
            try? await Task.sleep(for: .milliseconds(Int(WatchWorkout.goneAfter) + 500))
            change { $0.expire(now: $1) }
        }
    }
}

extension PhoneLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        read(session.receivedApplicationContext)
        Task { @MainActor in self.sendWaiting() }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) { read(context) }

    private nonisolated func read(_ context: [String: Any]) {
        guard !context.isEmpty else { return } // never heard from: keep what is here
        let have = context[PhoneContext.have] as? [String] ?? []
        let held = context[PhoneContext.held] as? [String] ?? []
        let unsaved = context[PhoneContext.unsaved] as? [String] ?? []
        let login = context[PhoneContext.login] as? String
        let data = context[PhoneContext.plan] as? Data
        let plan = Self.plan(data) // here, off the main thread: a Watch takes long enough over it to miss a tap
        Task { @MainActor in self.take(have: have, login: login, plan: plan, data: data, held: held, unsaved: unsaved) }
    }
}
