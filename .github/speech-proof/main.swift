// Temporary: Huddle's voice in Apple's web view, which is what Brave on an iPhone is. Prints what happened.
import AVFoundation
import WebKit
let cases = ["bare", "app", "primed", "primedbeep", "interrupt", "primedthentap", "beepsthrough", "cold", "hush"]
func say(_ s: String) { print("PROOF " + s); fflush(stdout) }
@MainActor func run(_ show: @escaping (WKWebView) -> Void) async {
  let dir = CommandLine.arguments.count > 1 ? URL(fileURLWithPath: CommandLine.arguments[1]) : Bundle.main.bundleURL
  let js = try! String(contentsOf: dir.appendingPathComponent("proof.js"), encoding: .utf8)
  for name in cases {
    let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700)); show(web)
    web.loadHTMLString("<!doctype html><body><script>\(js)</script>", baseURL: URL(string: "http://localhost/"))
    try? await Task.sleep(nanoseconds: 3_000_000_000)
    func js2(_ s: String) async -> String { do { return String(describing: try await web.evaluateJavaScript(s) ?? "nil") } catch { return "ERR \(error)" } }
    if name == cases[0] {
      say(await js2("navigator.userAgent + ' session ' + (navigator.audioSession && navigator.audioSession.type) + ' visible ' + document.visibilityState"))
      say("VOICES " + (await js2("voices().join(' | ')")))
      say("SYSTEM " + AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") }.map { "\($0.name) \($0.language) q\($0.quality.rawValue) \($0.identifier)" }.joined(separator: " | "))
    }
    _ = await js2("document.getElementById('\(name)').click(); 1")
    try? await Task.sleep(nanoseconds: 9_000_000_000)
    say("== \(name)"); for line in (await js2("log.join('\\n')")).split(separator: "\n") { say(String(line)) }
    web.removeFromSuperview()
  }
  exit(0)
}
#if os(macOS)
import AppKit
class D: NSObject, NSApplicationDelegate { var w: NSWindow!
  func applicationDidFinishLaunching(_ n: Notification) { w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 390, height: 700), styleMask: [.titled], backing: .buffered, defer: false); w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); Task { await run { self.w.contentView!.addSubview($0) } } } }
let d = D(); NSApplication.shared.setActivationPolicy(.regular); NSApplication.shared.delegate = d; NSApplication.shared.run()
#else
import UIKit
class D: UIResponder, UIApplicationDelegate { var window: UIWindow?
  func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { let w = UIWindow(frame: UIScreen.main.bounds); let c = UIViewController(); w.rootViewController = c; w.makeKeyAndVisible(); window = w; Task { await run { c.view.addSubview($0) } }; return true } }
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(D.self))
#endif
