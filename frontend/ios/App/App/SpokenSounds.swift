import AVFAudio
import CryptoKit
import Foundation

/// Turns words into short sound files, in this device's own voice (lib/native/speech.js).
///
/// Files rather than speaking out loud, because a file can be a notification's sound: iOS plays it for us while
/// the phone is locked, and it follows silent mode like any alert. On screen the page plays the same file the way
/// it plays its beeps. iOS looks for a notification's sound in Library/Sounds.
final class SpokenSounds: NSObject {
    /// A phrase the voice never finishes is given up on, so the ones after it still get made.
    private static let limit: TimeInterval = 10
    /// Kept, because iOS stops a synthesizer that nobody holds.
    private let synthesizer = AVSpeechSynthesizer()
    private let folder: URL
    private var waiting: [(text: String, done: (URL?) -> Void)] = []
    private var busy = false

    init(folder: URL = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Sounds")) {
        self.folder = folder
        super.init()
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    /// The most natural English voice on this device. People can download better ones than iOS comes with
    /// (Settings, Accessibility), and between equals the person's own accent wins.
    static let voice: AVSpeechSynthesisVoice? = {
        let own = AVSpeechSynthesisVoice.currentLanguageCode()
        let language = own.hasPrefix("en") ? own : "en-US"
        let better = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") && $0.quality != .default }
        func rank(_ voice: AVSpeechSynthesisVoice) -> Int { voice.quality.rawValue * 2 + (voice.language == language ? 1 : 0) }
        if let best = better.max(by: { rank($0) < rank($1) }) { return best }
        guard let usual = AVSpeechSynthesisVoice(language: language) else { return nil }
        // iOS can hand out the smallest copy of a voice while the fuller one is there too.
        return AVSpeechSynthesisVoice(identifier: usual.identifier.replacingOccurrences(of: ".super-compact.", with: ".compact.")) ?? usual
    }()

    /// The file saying `text`, made now unless it already was. Main queue only; answers there, nil if it can't.
    func file(for text: String, done: @escaping (URL?) -> Void) {
        let url = folder.appendingPathComponent(Self.name(for: text))
        if FileManager.default.fileExists(atPath: url.path) { return done(url) }
        waiting.append((text, done))
        next()
    }

    static func name(for text: String) -> String {
        let id = "\(voice?.identifier ?? "")|\(text)"
        return "say-" + SHA256.hash(data: Data(id.utf8)).prefix(10).map { String(format: "%02x", $0) }.joined() + ".wav"
    }

    /// A finished file's bytes, by the name `file` gave.
    func data(named name: String) -> Data? {
        guard name.hasPrefix("say-"), !name.contains("/") else { return nil }
        return try? Data(contentsOf: folder.appendingPathComponent(name))
    }

    /// Forgets every file but these, so old routines don't pile up.
    func keepOnly(_ texts: [String]) {
        let keep = Set(texts.map(Self.name))
        let files = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        for file in files where file.hasPrefix("say-") && !keep.contains(file) {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(file))
        }
    }

    private func next() {
        guard !busy, !waiting.isEmpty else { return }
        busy = true
        let (text, done) = waiting.removeFirst()
        write(text) { url in
            self.busy = false
            done(url)
            self.next()
        }
    }

    private func write(_ text: String, done: @escaping (URL?) -> Void) {
        let final = folder.appendingPathComponent(Self.name(for: text))
        // Written beside it and moved, so half a phrase is never taken for a whole one.
        let draft = folder.appendingPathComponent("draft-" + final.lastPathComponent)
        try? FileManager.default.removeItem(at: draft)
        var file: AVAudioFile?
        var finished = false
        let finish = { (ok: Bool) in
            guard !finished else { return }
            finished = true
            let wrote = ok && file != nil
            file = nil // closes it
            if wrote { try? FileManager.default.moveItem(at: draft, to: final) }
            try? FileManager.default.removeItem(at: draft)
            done(FileManager.default.fileExists(atPath: final.path) ? final : nil)
        }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = Self.voice
        synthesizer.write(utterance) { buffer in
            DispatchQueue.main.async {
                guard !finished else { return }
                // An empty one says the phrase is over.
                guard let pcm = buffer as? AVAudioPCMBuffer, pcm.frameLength > 0 else { return finish(true) }
                do {
                    if file == nil {
                        file = try AVAudioFile(
                            forWriting: draft,
                            settings: [
                                AVFormatIDKey: kAudioFormatLinearPCM,
                                AVSampleRateKey: pcm.format.sampleRate,
                                AVNumberOfChannelsKey: pcm.format.channelCount,
                                AVLinearPCMBitDepthKey: 16,
                                AVLinearPCMIsFloatKey: false,
                                AVLinearPCMIsBigEndianKey: false
                            ],
                            commonFormat: pcm.format.commonFormat,
                            interleaved: pcm.format.isInterleaved
                        )
                    }
                    try file?.write(from: pcm)
                } catch {
                    print("[speech] could not write:", error.localizedDescription)
                    finish(false)
                }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.limit) {
            guard !finished else { return }
            self.synthesizer.stopSpeaking(at: .immediate)
            finish(false)
        }
    }
}
