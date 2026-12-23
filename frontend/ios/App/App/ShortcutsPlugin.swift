import Capacitor
import Foundation
import UIKit

/// The page's side of "Start Upper Push in Huddle" (lib/native/shortcuts.js). The page hands over the
/// routine names Siri may offer, and takes the start Siri asked for. The intent itself, the list and
/// the waiting request are in RoutineShortcuts.swift.
@objc(ShortcutsPlugin)
public class ShortcutsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShortcutsPlugin"
    public let jsName = "Shortcuts"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRoutines", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeStartRequest", returnType: CAPPluginReturnPromise)
    ]

    /// Siri relearns the names once per launch even when they haven't changed: iOS can drop what it
    /// learned (an iOS update, a restored phone), and nothing tells the app that it did.
    private var taughtThisLaunch = false

    /// And once more, 10 seconds later or on leaving the app, whichever is first. Just after an install
    /// or an update iOS is still indexing the app, and names taught then are lost: it logs "No app
    /// shortcuts provider mangled type name in bundle" and tells the app nothing.
    private var repeatDue = false

    override public func load() {
        NotificationCenter.default.addObserver(
            self, selector: #selector(startArrived), name: RoutineStartInbox.arrived, object: nil)
        NotificationCenter.default.addObserver(
            self, selector: #selector(teachAgain), name: UIApplication.willResignActiveNotification, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    /// Main thread only, like everything that touches the two flags.
    private func teach() {
        guard #available(iOS 16.0, *) else { return }
        HuddleShortcuts.updateAppShortcutParameters()
        guard !taughtThisLaunch else { return }
        taughtThisLaunch = true
        repeatDue = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.teachAgain() }
    }

    @objc private func teachAgain() {
        guard repeatDue else { return }
        repeatDue = false
        teach()
    }

    /// Only a nudge: the page answers it by taking the request, so a request is never delivered twice
    /// and one that came before the page was listening is not lost.
    @objc private func startArrived() {
        notifyListeners("startRequested", data: [:])
    }

    /// `{ appName }` as Siri knows it, or `{}` on an iPhone too old for App Shortcuts.
    @objc func getInfo(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *),
              let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String else {
            call.resolve([:])
            return
        }
        call.resolve(["appName": name])
    }

    @objc func setRoutines(_ call: CAPPluginCall) {
        let rows = (call.getArray("routines") ?? []).compactMap { $0 as? JSObject }
        let routines = rows.compactMap { row -> ShortcutRoutine? in
            guard let id = row["id"] as? String, let name = row["name"] as? String else { return nil }
            return ShortcutRoutine(id: id, name: name, detail: row["detail"] as? String ?? "")
        }
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            do {
                let changed = ShortcutRoutineStore.read() != routines
                if changed { try ShortcutRoutineStore.write(routines) }
                if changed || !self.taughtThisLaunch { self.teach() }
                call.resolve()
            } catch {
                call.reject("Could not save the routines for Siri", nil, error)
            }
        }
    }

    /// `{ routineId }`, or `{}` when nothing is waiting.
    @objc func takeStartRequest(_ call: CAPPluginCall) {
        if let routineId = RoutineStartInbox.shared.take() {
            call.resolve(["routineId": routineId])
        } else {
            call.resolve([:])
        }
    }
}
