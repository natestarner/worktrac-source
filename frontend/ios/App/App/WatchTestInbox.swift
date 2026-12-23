import Capacitor
import Foundation
import Security
import UIKit
import WatchConnectivity

/// ⚠️ A TEST, Huddle Lower only, removed before this branch merges. Can this native code save a set tapped
/// on the Watch while the iPhone is locked and the page is frozen?
///
/// The order is the point: write the set to this iPhone, THEN tell the Watch (which drops its copy), THEN
/// send it to Huddle. Every send carries the key the Watch made at the tap, so a repeat saves nothing new.
/// All state is touched on the main queue only.
final class WatchTestInbox: NSObject {
    static let shared = WatchTestInbox()
    static let backgroundSession = "watch-test"

    /// What the page hands over while Huddle is open (lib/native/watchTest.js).
    struct Settings: Codable {
        let url: String
        let token: String
        let exerciseId: Int
        let client: String
        let correlationId: String
    }

    struct Entry: Codable {
        let key: String
        let number: Int
        let tappedAt: Double
        let receivedAt: Double
        /// "message" woke the app; "queued" was delivered by iOS later.
        let route: String
        let locked: Bool
        let appState: String
        /// Seconds since this process started: near zero means the message launched the app.
        let processAge: Double
        var savedAt: Double?
        var savedLocked: Bool?
        var savedBy: String?
        var inBackground = false
        var refused = false
        var note: String?

        var isWaiting: Bool { savedAt == nil && !refused && !inBackground }
    }

    private(set) var entries: [Entry] = []
    private let started = Date()
    private var sending = false
    private var backgroundDone: (() -> Void)?
    private lazy var direct: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 20
        return URLSession(configuration: configuration)
    }()
    // Runs outside the app, so it finishes, or waits for signal, while the app is suspended or gone.
    private lazy var background: URLSession = {
        let configuration = URLSessionConfiguration.background(withIdentifier: Self.backgroundSession)
        configuration.sessionSendsLaunchEvents = true
        return URLSession(configuration: configuration, delegate: self, delegateQueue: .main)
    }()

    // MARK: Starting

    /// From the app delegate, not a plugin: iOS can launch the app for a Watch message with no window, so
    /// no page and no plugins.
    func start() {
        guard WCSession.isSupported() else { return }
        entries = (try? JSONDecoder().decode([Entry].self, from: Data(contentsOf: Self.file("entries")))) ?? []
        _ = background
        WCSession.default.delegate = self
        WCSession.default.activate()
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            self.sendWaiting()
        }
    }

    // MARK: Receiving

    private func receive(_ message: [String: Any], route: String, stored: @escaping (Bool) -> Void) {
        guard let key = message["key"] as? String, UUID(uuidString: key) != nil,
              let number = message["number"] as? Int, let tappedAt = message["tappedAt"] as? Double else {
            return stored(false)
        }
        if !entries.contains(where: { $0.key == key }) {
            entries.append(Entry(
                key: key, number: number, tappedAt: tappedAt, receivedAt: Date().timeIntervalSince1970, route: route,
                locked: isLocked, appState: UIApplication.shared.applicationState.name,
                processAge: Date().timeIntervalSince(started)))
            guard store() else {
                entries.removeLast()
                return stored(false)
            }
        }
        stored(true)
        tellWatch()
        sendWaiting()
    }

    private var isLocked: Bool { !UIApplication.shared.isProtectedDataAvailable }

    // MARK: Sending

    func sendWaiting() {
        guard !sending, let entry = entries.first(where: \.isWaiting) else { return }
        guard let settings = Self.readSettings(), let request = request(for: entry, settings) else {
            note(entry.key, "Not set up, or signed out")
            return
        }
        sending = true
        var task = UIBackgroundTaskIdentifier.invalid
        var upload: URLSessionDataTask?
        let finish = {
            guard task != .invalid else { return }
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        task = UIApplication.shared.beginBackgroundTask(withName: "Save a Watch set") {
            upload?.cancel() // out of time: its completion hands the set to the background session
            self.handOver(entry.key, request, "Ran out of time")
            finish()
        }
        upload = direct.dataTask(with: request) { _, response, error in
            DispatchQueue.main.async {
                self.sending = false
                let status = (response as? HTTPURLResponse)?.statusCode
                if !self.settle(entry.key, status, by: "straight away") {
                    self.handOver(entry.key, request, error?.localizedDescription ?? "Huddle answered \(status ?? 0)")
                }
                self.sendWaiting()
                finish()
            }
        }
        upload?.resume()
    }

    private func handOver(_ key: String, _ request: URLRequest, _ why: String) {
        guard let i = entries.firstIndex(where: { $0.key == key }), entries[i].isWaiting else { return }
        let body = Self.file(key)
        guard (try? request.httpBody?.write(to: body, options: Self.protection)) != nil else { return }
        entries[i].inBackground = true
        entries[i].note = why
        store()
        var upload = request
        upload.httpBody = nil
        let task = background.uploadTask(with: upload, fromFile: body)
        task.taskDescription = key
        task.resume()
    }

    /// Records the server's answer. False when it wasn't one, and the set still has to be sent.
    private func settle(_ key: String, _ status: Int?, by how: String) -> Bool {
        guard let i = entries.firstIndex(where: { $0.key == key }), entries[i].savedAt == nil else { return true }
        guard let status = status else { return false }
        if (200..<300).contains(status) {
            entries[i].savedAt = Date().timeIntervalSince1970
            entries[i].savedLocked = isLocked
            entries[i].savedBy = how
        } else if (400..<500).contains(status), status != 408, status != 429 {
            entries[i].refused = true
            entries[i].note = "Huddle refused it (\(status))"
        } else {
            return false
        }
        entries[i].inBackground = false
        store()
        tellWatch()
        return true
    }

    private func request(for entry: Entry, _ settings: Settings) -> URLRequest? {
        guard let url = URL(string: settings.url), url.scheme == "https" else { return nil }
        let time = ISO8601DateFormatter()
        time.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        // The set's number is its reps, so a missing or doubled one is plain to see in Huddle.
        let body: [String: Any] = [
            "exerciseId": settings.exerciseId, "weight": 0, "reps": entry.number, "idempotencyKey": entry.key,
            "clientLoggedAt": time.string(from: Date(timeIntervalSince1970: entry.tappedAt))
        ]
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(settings.token)", forHTTPHeaderField: "Authorization")
        request.setValue(settings.client, forHTTPHeaderField: "X-Huddle-Client")
        request.setValue(settings.correlationId, forHTTPHeaderField: "X-Correlation-Id")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return request
    }

    private func note(_ key: String, _ text: String) {
        guard let i = entries.firstIndex(where: { $0.key == key }) else { return }
        entries[i].note = text
        store()
    }

    private func tellWatch() {
        guard WCSession.default.activationState == .activated else { return }
        let recent = entries.suffix(200)
        try? WCSession.default.updateApplicationContext([
            "phone": recent.filter { $0.savedAt == nil }.map(\.key),
            "saved": recent.filter { $0.savedAt != nil }.map(\.key)
        ])
    }

    func finishBackgroundEvents(_ done: @escaping () -> Void) { backgroundDone = done }

    // MARK: Storage. Readable while locked, once the iPhone has been unlocked after a restart.

    private static let protection: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]

    private static func file(_ name: String) -> URL {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("WatchTest")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("\(name).json")
    }

    @discardableResult
    private func store() -> Bool {
        do {
            try JSONEncoder().encode(entries).write(to: Self.file("entries"), options: Self.protection)
            return true
        } catch {
            return false
        }
    }

    // The sign-in, so in the Keychain, never in a file or a backup.
    private static let item: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "huddle-watch-test", kSecAttrAccount: "settings"
    ]

    static func saveSettings(_ settings: Settings?) -> OSStatus {
        SecItemDelete(item as CFDictionary)
        guard let settings = settings, let data = try? JSONEncoder().encode(settings) else { return errSecSuccess }
        var new = item
        new[kSecValueData] = data
        new[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(new as CFDictionary, nil)
    }

    private static func readSettings() -> Settings? {
        var query = item
        query[kSecReturnData] = true
        var found: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return try? JSONDecoder().decode(Settings.self, from: data)
    }
}

extension WatchTestInbox: WCSessionDelegate {
    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        DispatchQueue.main.async {
            self.tellWatch()
            self.sendWaiting()
        }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        DispatchQueue.main.async {
            // No answer when it couldn't be stored: the Watch then keeps the set and sends it again.
            self.receive(message, route: "message") { if $0 { replyHandler([:]) } }
        }
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        DispatchQueue.main.async { self.receive(userInfo, route: "queued") { _ in } }
    }
}

extension WatchTestInbox: URLSessionDataDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let key = task.taskDescription else { return }
        try? FileManager.default.removeItem(at: Self.file(key))
        let status = error == nil ? (task.response as? HTTPURLResponse)?.statusCode : nil
        if settle(key, status, by: "in the background") { return }
        // Back to waiting: the next tap, or opening Huddle, tries it again.
        if let i = entries.firstIndex(where: { $0.key == key }) {
            entries[i].inBackground = false
            entries[i].note = error?.localizedDescription ?? "Huddle answered \(status ?? 0)"
            store()
        }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        backgroundDone?()
        backgroundDone = nil
    }
}

private extension UIApplication.State {
    var name: String {
        switch self {
        case .active: return "open"
        case .inactive: return "inactive"
        case .background: return "background"
        @unknown default: return "unknown"
        }
    }
}

@objc(WatchTestPlugin)
public class WatchTestPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WatchTestPlugin"
    public let jsName = "WatchTest"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setUp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "results", returnType: CAPPluginReturnPromise)
    ]

    @objc func setUp(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), let token = call.getString("token"), let exerciseId = call.getInt("exerciseId") else {
            return call.reject("url, token and exerciseId are required")
        }
        let status = WatchTestInbox.saveSettings(.init(
            url: url, token: token, exerciseId: exerciseId,
            client: call.getString("client") ?? "", correlationId: call.getString("correlationId") ?? ""))
        guard status == errSecSuccess else { return call.reject("The Keychain refused it (\(status))") }
        DispatchQueue.main.async {
            WatchTestInbox.shared.sendWaiting()
            call.resolve()
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        _ = WatchTestInbox.saveSettings(nil)
        call.resolve()
    }

    @objc func results(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let json = (try? JSONEncoder().encode(WatchTestInbox.shared.entries)).flatMap { String(data: $0, encoding: .utf8) }
            let session = WCSession.isSupported() ? WCSession.default : nil
            call.resolve([
                "results": json ?? "[]",
                "watchAppInstalled": session?.activationState == .activated && session?.isWatchAppInstalled == true
            ])
        }
    }
}
