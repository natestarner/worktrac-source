import Capacitor
import Foundation
import HealthKit
import Security
import UIKit
import UserNotifications
import WatchConnectivity

/// Huddle on the Apple Watch, the iPhone's half (page side: frontend/src/lib/native/watch.js).
///
/// The page is frozen while the iPhone is locked, so this saves the Watch's sets itself. The order is the
/// point: store the item on this iPhone, THEN answer the Watch (which drops its copy), THEN tell Huddle.
/// Every send carries the key made at the tap, so a repeat, from here or from the page, saves nothing new.
///
/// The page is still the one that owns the queue. While it is on screen it takes everything over, and
/// nothing is sent from here; nor while it has older writes of its own waiting (`maySend`), so order holds.
///
/// All state is touched on the main queue only.
final class WatchLink: NSObject {
    static let shared = WatchLink()
    static let backgroundSession = "watch"

    /// What the page hands over while Huddle is open.
    struct Settings: Codable {
        struct Auth: Codable {
            let api: String
            let token: String
            let client: String?
            let correlationId: String?
        }
        let login: String
        var auth: Auth
        var maySend: Bool
    }

    /// Set by the plugin, once there is a page.
    var onChange: (() -> Void)?

    private var queue = WatchQueue()
    private var settings: Settings?
    private var plan: Data?
    private var sending = false
    private var backgroundDone: (() -> Void)?
    private var received: [Int: Data] = [:]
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

    var isInstalled: Bool {
        WCSession.isSupported() && WCSession.default.activationState == .activated
            && WCSession.default.isPaired && WCSession.default.isWatchAppInstalled
    }

    // MARK: Starting

    /// From the app delegate, not the plugin: iOS launches the app for a Watch message with no window, so
    /// no page and no plugins.
    func start() {
        guard WCSession.isSupported() else { return }
        queue = Self.read("queue").flatMap { try? JSONDecoder().decode(WatchQueue.self, from: $0) } ?? queue
        queue.prune(now: nowMs())
        plan = Self.read("plan")
        settings = Self.readSettings()
        // One may still be on its way from an earlier launch. Until that is known nothing else is sent.
        sending = true
        background.getAllTasks { tasks in
            DispatchQueue.main.async {
                self.sending = tasks.contains { $0.state == .running }
                self.sendNext()
            }
        }
        WCSession.default.delegate = self
        WCSession.default.activate()
        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            self.onChange?()
        }
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
            self.sendNext()
        }
    }

    // MARK: The Watch

    /// True once the item is safely on this iPhone.
    private func receive(_ message: [String: Any]) -> Bool {
        guard let data = message[WatchItem.messageKey] as? Data,
              let item = try? JSONDecoder().decode(WatchItem.self, from: data) else { return false }
        let before = queue
        guard queue.receive(item) else { return true } // had it already
        guard store() else {
            queue = before
            return false
        }
        Self.removeAlerts(replacedBy: item)
        // The Lock Screen card of a timed routine, which the frozen page can't change. Nothing but the card.
        if let routine = item.routine, #available(iOS 16.2, *) {
            Task { @MainActor in LiveActivityCard.shared.follow(routine) }
        }
        tellWatch()
        onChange?()
        sendNext()
        return true
    }

    /// The page left these when it was hidden, and is frozen now, so it can't take them back.
    private static func removeAlerts(replacedBy item: WatchItem) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { pending in
            let ids = pending.filter { request in
                guard let extra = request.content.userInfo["cap_extra"] as? [String: Any], let kind = extra["kind"] as? String,
                      let personId = (extra["personId"] as? NSNumber)?.intValue,
                      let since = (extra["since"] as? NSNumber)?.doubleValue else { return false }
                return item.replacesAlert(kind, personId: personId, since: since)
            }.map { $0.identifier }
            if !ids.isEmpty { center.removePendingNotificationRequests(withIdentifiers: ids) }
        }
    }

    private func tellWatch() {
        guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
        var context: [String: Any] = [PhoneContext.have: queue.receipts]
        if let settings = settings, let plan = plan {
            context[PhoneContext.login] = settings.login
            context[PhoneContext.plan] = plan
            context[PhoneContext.held] = queue.heldKeys(login: settings.login)
            context[PhoneContext.unsaved] = queue.unsavedKeys(login: settings.login)
        }
        do {
            try WCSession.default.updateApplicationContext(context)
        } catch {
            CAPLog.print("[watch] could not send the plan:", error.localizedDescription)
        }
    }

    /// Opens Huddle on the Watch for a workout. watchOS does this only for a workout app, and only once the
    /// person allowed Health, which the Watch app asks for. Its answer is never waited for: a Watch that is
    /// off gives none.
    func openOnWatch() {
        let store = HKHealthStore()
        guard isInstalled, HKHealthStore.isHealthDataAvailable(),
              store.authorizationStatus(for: HKQuantityType.workoutType()) == .sharingAuthorized else { return }
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        store.startWatchApp(with: configuration) { _, error in
            if let error = error { CAPLog.print("[watch] could not open Huddle there:", error.localizedDescription) }
        }
    }

    // MARK: The page

    func publish(login: String, plan json: String, maySend: Bool, auth: Settings.Auth) -> Bool {
        let changedLogin = settings?.login != login
        let new = Settings(login: login, auth: auth, maySend: maySend)
        guard Self.saveSettings(new) == errSecSuccess else { return false }
        settings = new
        plan = try? (Data(json.utf8) as NSData).compressed(using: .zlib) as Data
        try? plan?.write(to: Self.file("plan"), options: Self.protection)
        tellWatch()
        if changedLogin { onChange?() }
        sendNext()
        return true
    }

    func held() -> [String: Any] {
        var held: [String: Any] = settings.map { queue.show(login: $0.login) } ?? [:]
        held["login"] = settings?.login
        held["installed"] = isInstalled
        store()
        return held
    }

    func forget(_ keys: [String]) {
        queue.forget(keys)
        store()
        tellWatch()
    }

    /// Signed out. The items stay, for that sign-in's return.
    func clear() {
        _ = Self.saveSettings(nil)
        settings = nil
        plan = nil
        try? FileManager.default.removeItem(at: Self.file("plan"))
        tellWatch()
    }

    /// Whether the Watch has this workout in Apple Health (HealthSavePlugin).
    func onWatch(from: Double, to: Double) -> WatchQueue.OnWatch { queue.onWatch(from: from, to: to, now: nowMs()) }

    // MARK: Huddle's server. One at a time, oldest first.

    private func sendNext() {
        guard !sending, UIApplication.shared.applicationState == .background,
              let settings = settings, settings.maySend,
              let (key, send) = queue.next(login: settings.login),
              let request = request(for: send, settings.auth) else { return }
        sending = true
        queue.markSent(key)
        store()
        var task = UIBackgroundTaskIdentifier.invalid
        let finish = {
            guard task != .invalid else { return }
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        var call: URLSessionDataTask?
        // Out of time: cancelling makes it answer below with no status, which hands it to iOS.
        task = UIApplication.shared.beginBackgroundTask(withName: "Save a Watch set") { call?.cancel() }
        call = direct.dataTask(with: request) { data, response, _ in
            DispatchQueue.main.async {
                self.sending = false
                switch self.queue.answer(key, send, status: (response as? HTTPURLResponse)?.statusCode, body: data) {
                case .settled:
                    self.store()
                    self.tellWatch()
                    self.onChange?()
                    self.sendNext()
                case .tryLater:
                    self.handOver(key, send, request)
                case .signedOut:
                    self.pause()
                }
                finish()
            }
        }
        call?.resume()
    }

    /// iOS sends it when it can, with the app suspended or gone. Only a set to save: a change to one keeps
    /// until the page is back.
    private func handOver(_ key: String, _ send: WatchQueue.Send, _ request: URLRequest) {
        guard case .save = send else { return }
        let body = Self.file("body-\(key)")
        guard (try? request.httpBody?.write(to: body, options: Self.protection)) != nil else { return }
        var upload = request
        upload.httpBody = nil
        let task = background.uploadTask(with: upload, fromFile: body)
        task.taskDescription = key
        sending = true
        task.resume()
    }

    /// The sign-in no longer works. The page finds out for itself, and publishes a new one.
    private func pause() {
        settings?.maySend = false
        if let settings = settings { _ = Self.saveSettings(settings) }
    }

    private func request(for send: WatchQueue.Send, _ auth: Settings.Auth) -> URLRequest? {
        var path = "", method = "", body: Data?
        switch send {
        case .save(let set):
            (path, method, body) = ("/people/\(set.personId)/live-sets", "POST", Self.body(of: set))
        case .edit(let id, let numbers):
            (path, method, body) = ("/sets/\(id)", "PATCH", Self.body(of: numbers))
        case .delete(let id):
            (path, method) = ("/sets/\(id)", "DELETE")
        }
        guard let url = URL(string: auth.api + path), url.scheme == "https" else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(auth.token)", forHTTPHeaderField: "Authorization")
        request.setValue(auth.client, forHTTPHeaderField: "X-Huddle-Client")
        request.setValue(auth.correlationId, forHTTPHeaderField: "X-Correlation-Id")
        request.httpBody = body
        return request
    }

    /// As the page's EDIT_SET.
    private static func body(of numbers: WatchQueue.Numbers) -> Data? {
        struct Body: Encodable { let weight: Double, reps: Int, durationSeconds: Int? }
        return try? JSONEncoder().encode(Body(weight: numbers.weight, reps: numbers.reps, durationSeconds: numbers.seconds))
    }

    /// The same fields as the page's own (frontend/src/lib/queryClient.js, LOG_SET).
    private static func body(of set: WatchSet) -> Data? {
        struct Body: Encodable {
            let exerciseId: Int, weight: Double, reps: Int, durationSeconds: Int?
            let idempotencyKey: String, clientLoggedAt: String, routineRun: RoutineRun?
            let elapsedSeconds: Int?, clockTimed: Bool?, weightNotRecorded: Bool?, repsNotRecorded: Bool?
            let timeZone: String?, warmup: Bool?, unit: String
        }
        let time = ISO8601DateFormatter()
        time.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return try? JSONEncoder().encode(Body(
            exerciseId: set.exerciseId, weight: set.weight, reps: set.reps, durationSeconds: set.durationSeconds,
            idempotencyKey: set.key, clientLoggedAt: time.string(from: Date(timeIntervalSince1970: set.loggedAt / 1000)),
            routineRun: set.routineRun, elapsedSeconds: set.elapsedSeconds, clockTimed: set.clockTimed,
            weightNotRecorded: set.weightNotRecorded, repsNotRecorded: set.repsNotRecorded,
            timeZone: set.timeZone, warmup: set.warmup, unit: set.unit))
    }

    func finishBackgroundEvents(_ done: @escaping () -> Void) { backgroundDone = done }

    // MARK: Storage. Readable while locked, once the iPhone has been unlocked after a restart.

    private static let protection: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]

    private static func file(_ name: String) -> URL {
        var folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Watch")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // Restored to another iPhone, sets already saved would be offered again.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        return folder.appendingPathComponent(name)
    }

    private static func read(_ name: String) -> Data? { try? Data(contentsOf: file(name)) }

    @discardableResult
    private func store() -> Bool {
        (try? JSONEncoder().encode(queue).write(to: Self.file("queue"), options: Self.protection)) != nil
    }

    // The sign-in, so in the Keychain, never in a file or a backup.
    private static let item: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "huddle-watch", kSecAttrAccount: "settings"
    ]

    private static func saveSettings(_ settings: Settings?) -> OSStatus {
        guard let settings = settings, let data = try? JSONEncoder().encode(settings) else {
            return SecItemDelete(item as CFDictionary)
        }
        let value: [CFString: Any] = [
            kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let status = SecItemUpdate(item as CFDictionary, value as CFDictionary)
        guard status == errSecItemNotFound else { return status }
        return SecItemAdd(item.merging(value) { $1 } as CFDictionary, nil)
    }

    private static func readSettings() -> Settings? {
        var query = item
        query[kSecReturnData] = true
        var found: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return try? JSONDecoder().decode(Settings.self, from: data)
    }
}

extension WatchLink: WCSessionDelegate {
    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        DispatchQueue.main.async {
            self.tellWatch()
            self.onChange?()
        }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() } // another Watch

    func sessionWatchStateDidChange(_ session: WCSession) {
        DispatchQueue.main.async {
            self.tellWatch()
            self.onChange?()
        }
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        DispatchQueue.main.async {
            // No answer when it couldn't be stored: the Watch then keeps it and sends it again.
            if self.receive(message) { replyHandler([:]) }
        }
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        DispatchQueue.main.async { _ = self.receive(userInfo) }
    }
}

extension WatchLink: URLSessionDataDelegate {
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        received[dataTask.taskIdentifier, default: Data()].append(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let body = received.removeValue(forKey: task.taskIdentifier)
        sending = false
        guard let key = task.taskDescription else { return }
        try? FileManager.default.removeItem(at: Self.file("body-\(key)"))
        let status = error == nil ? (task.response as? HTTPURLResponse)?.statusCode : nil
        // The page may have taken the set meanwhile; then there is nothing here to settle.
        guard let set = queue.entries.first(where: { $0.item.key == key })?.item.set else { return sendNext() }
        switch queue.answer(key, .save(set), status: status, body: body) {
        case .settled:
            store()
            tellWatch()
            onChange?()
            sendNext()
        case .signedOut:
            pause()
        case .tryLater:
            break // the next set, or opening Huddle, tries it again
        }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        backgroundDone?()
        backgroundDone = nil
    }
}

@objc(WatchPlugin)
public class WatchPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WatchPlugin"
    public let jsName = "Watch"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "held", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "publish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        DispatchQueue.main.async {
            WatchLink.shared.onChange = { [weak self] in self?.notifyListeners("changed", data: [:]) }
        }
    }

    /// JSON, so numbers and nulls reach the page exactly as they were stored.
    @objc func held(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let data = try? JSONSerialization.data(withJSONObject: WatchLink.shared.held()) else {
                return call.reject("Unreadable")
            }
            call.resolve(["held": String(decoding: data, as: UTF8.self)])
        }
    }

    @objc func publish(_ call: CAPPluginCall) {
        guard let login = call.getString("login"), let plan = call.getString("plan"), let json = call.getString("auth"),
              let auth = try? JSONDecoder().decode(WatchLink.Settings.Auth.self, from: Data(json.utf8)) else {
            return call.reject("login, plan and auth are required")
        }
        let maySend = call.getBool("maySend") ?? false
        DispatchQueue.main.async {
            guard WatchLink.shared.publish(login: login, plan: plan, maySend: maySend, auth: auth) else {
                return call.reject("The Keychain refused it")
            }
            call.resolve()
        }
    }

    @objc func forget(_ call: CAPPluginCall) {
        let keys = call.getArray("keys")?.compactMap { $0 as? String } ?? []
        DispatchQueue.main.async {
            WatchLink.shared.forget(keys)
            call.resolve()
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            WatchLink.shared.clear()
            call.resolve()
        }
    }

    @objc func open(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            WatchLink.shared.openOnWatch()
            call.resolve()
        }
    }
}
