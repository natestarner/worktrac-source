import Capacitor
import Foundation

/// The words a routine says aloud, as sound files (lib/native/speech.js, SpokenSounds.swift).
@objc(SpeechPlugin)
public class SpeechPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SpeechPlugin"
    public let jsName = "Speech"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "file", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepOnly", returnType: CAPPluginReturnPromise)
    ]

    private lazy var sounds = SpokenSounds()

    /// The name of the file saying `text`, made if there is none yet. No name when it couldn't be made.
    @objc func file(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            self.sounds.file(for: text) { url in
                call.resolve(url.map { ["name": $0.lastPathComponent] } ?? [:])
            }
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let data = self.sounds.data(named: call.getString("name") ?? "") else { return call.reject("No such file") }
            call.resolve(["data": data.base64EncodedString()])
        }
    }

    @objc func keepOnly(_ call: CAPPluginCall) {
        let texts = (call.getArray("texts") ?? []).compactMap { $0 as? String }
        DispatchQueue.main.async {
            self.sounds.keepOnly(texts)
            call.resolve()
        }
    }
}
