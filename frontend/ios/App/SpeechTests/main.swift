import AVFAudio
import Foundation

// Makes real spoken files and checks what an alert needs of them: finished, and under iOS's 30 seconds.
// scripts/test-speech-files.sh runs it in the simulator.
let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let sounds = SpokenSounds(folder: folder)
let phrases = ["Goblet squat", "Rest. Next: Side plank, left side", "Round 2: Jumping jacks", "Routine complete"]
var failed = false
var left = phrases.count
print("voice:", SpokenSounds.voice?.identifier ?? "none", "of", AVSpeechSynthesisVoice.speechVoices().count)

for phrase in phrases {
    let began = Date()
    sounds.file(for: phrase) { url in
        if let url = url, let file = try? AVAudioFile(forReading: url) {
            let seconds = Double(file.length) / file.fileFormat.sampleRate
            let bytes = (try? Data(contentsOf: url).count) ?? 0
            print(String(format: "ok   %.2fs long, %d KB, made in %.2fs: %@", seconds, bytes / 1024, Date().timeIntervalSince(began), phrase))
            if seconds < 0.3 || seconds > 29 { failed = true }
        } else {
            print("FAIL no file: \(phrase)")
            failed = true
        }
        left -= 1
        if left == 0 { exit(failed ? 1 : 0) }
    }
}
RunLoop.main.run(until: Date().addingTimeInterval(60))
print("FAIL \(left) phrases never finished")
exit(1)
