import SwiftUI
import WatchConnectivity
import WatchKit

/// ⚠️ A TEST, Huddle Lower only, removed before this branch merges. The question: does a tap on the Watch
/// reach Huddle's server while the iPhone stays locked? One button logs a set through the iPhone's native
/// code (App/WatchTestInbox.swift). The Watch keeps each set until the iPhone says it has stored it.
@main
struct HuddleWatchApp: App {
    @StateObject private var sets = WatchSets()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            LogSetView(sets: sets)
                .onChange(of: phase) { _, now in
                    if now == .active { sets.sendWaiting() }
                }
        }
    }
}

struct LogSetView: View {
    @ObservedObject var sets: WatchSets

    var body: some View {
        VStack(spacing: 10) {
            Button {
                sets.log()
                WKInterfaceDevice.current().play(.click)
            } label: {
                Text("Log set \(sets.nextNumber)")
                    .font(.title3.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 64)
            }
            .buttonStyle(.borderedProminent)
            .tint(Color(red: 0.83, green: 0.40, blue: 0.24))

            HStack {
                count(.watch, "Watch")
                count(.phone, "iPhone")
                count(.saved, "Huddle")
            }
        }
        .padding(.horizontal, 4)
    }

    private func count(_ place: WatchSet.Place, _ name: String) -> some View {
        VStack(spacing: 0) {
            Text("\(sets.count(place))").font(.title3.monospacedDigit().weight(.semibold))
            Text(name).font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}

struct WatchSet: Codable {
    /// Where the set has got to. Each step replaces the one before.
    enum Place: Int, Codable { case watch, phone, saved }

    let key: String
    let number: Int
    let tappedAt: Double
    var place = Place.watch
}

final class WatchSets: NSObject, ObservableObject, WCSessionDelegate {
    @Published private var items: [WatchSet]
    private let file = URL.documentsDirectory.appending(path: "sets.json")

    var nextNumber: Int { (items.last?.number ?? 0) + 1 }
    func count(_ place: WatchSet.Place) -> Int { items.filter { $0.place == place }.count }

    override init() {
        items = (try? JSONDecoder().decode([WatchSet].self, from: Data(contentsOf: file))) ?? []
        super.init()
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func log() {
        // The key is made here, at the tap, so however often this set is sent the server keeps one.
        let set = WatchSet(key: UUID().uuidString, number: nextNumber, tappedAt: Date().timeIntervalSince1970)
        items.append(set)
        store()
        send(set)
    }

    /// Everything the iPhone hasn't confirmed, again: the key makes a repeat harmless.
    func sendWaiting() {
        items.filter { $0.place == .watch }.forEach(send)
    }

    private func send(_ set: WatchSet) {
        let session = WCSession.default
        guard session.activationState == .activated else { return } // sent when it activates
        let message: [String: Any] = ["key": set.key, "number": set.number, "tappedAt": set.tappedAt]
        // sendMessage is what wakes the iPhone app. When the iPhone can't be reached, hand the set to
        // watchOS, which delivers it once it can, whether or not this app is still running.
        session.sendMessage(message, replyHandler: { [weak self] _ in
            self?.move([set.key], to: .phone)
        }, errorHandler: { _ in
            let queued = session.outstandingUserInfoTransfers.contains { $0.userInfo["key"] as? String == set.key }
            if !queued { session.transferUserInfo(message) }
        })
    }

    private func move(_ keys: [String], to place: WatchSet.Place) {
        DispatchQueue.main.async {
            let keys = Set(keys)
            for i in self.items.indices where keys.contains(self.items[i].key) && self.items[i].place.rawValue < place.rawValue {
                self.items[i].place = place
            }
            self.store()
        }
    }

    private func store() {
        try? JSONEncoder().encode(items).write(to: file, options: .atomic)
    }

    // The iPhone's account of what it has and what Huddle has. Sent after every change, latest wins.
    private func take(_ context: [String: Any]) {
        move(context["phone"] as? [String] ?? [], to: .phone)
        move(context["saved"] as? [String] ?? [], to: .saved)
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        take(session.receivedApplicationContext)
        DispatchQueue.main.async { self.sendWaiting() }
    }

    func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
        take(context)
    }
}
