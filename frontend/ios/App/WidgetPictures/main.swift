import SwiftUI
import UIKit
import WidgetKit

// Draws the widgets to picture files, for scripts/widget-pictures.sh. Not part of any app.
// The sizes are iOS's own: the smallest and the largest iPhone's, and the margin iOS 17 adds around a card.

let out = CommandLine.arguments[1]

@MainActor func save<V: View>(_ name: String, _ width: CGFloat, _ height: CGFloat, _ view: V) {
    let renderer = ImageRenderer(content: view.frame(width: width, height: height))
    renderer.scale = 3
    guard let data = renderer.uiImage?.pngData() else { print("NO PICTURE \(name)"); return }
    try? data.write(to: URL(fileURLWithPath: "\(out)/\(name).png"))
    print("\(name): \(data.count) bytes")
}

@MainActor func card(_ size: CGFloat, _ scheme: ColorScheme, _ text: DynamicTypeSize = .large) -> some View {
    StartRoutineCard()
        .padding(16)
        .frame(width: size, height: size)
        .background(StartColors.surface(scheme))
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        .environment(\.colorScheme, scheme)
        .dynamicTypeSize(text)
}

@MainActor func onWallpaper<V: View>(_ view: V) -> some View {
    ZStack {
        LinearGradient(colors: [Color(hex: "#7fa0ab"), Color(hex: "#6d5a63")], startPoint: .topLeading, endPoint: .bottomTrailing)
        view
    }
}

MainActor.assumeIsolated {
    save("small-light", 170, 170, card(170, .light))
    save("small-dark", 170, 170, card(170, .dark))
    save("small-smallest-phone", 141, 141, card(141, .light))
    save("small-smallest-phone-large-text", 141, 141, card(141, .light, .accessibility3))
    save("small-tinted", 170, 170, onWallpaper(StartRoutineCard().padding(16).environment(\.widgetRenderingMode, .accented)))
    save("lock-start", 76, 76, onWallpaper(StartRoutineRound().environment(\.widgetRenderingMode, .vibrant)))
    save("lock-huddle", 76, 76, onWallpaper(RoundButton { HuddleMark().padding(12) }.environment(\.widgetRenderingMode, .vibrant)))
    save("control-huddle", 76, 76, onWallpaper(Image("HuddleMark").font(.system(size: 28)).foregroundStyle(.white)))
    save("control-start", 76, 76, onWallpaper(Image(systemName: "play.fill").font(.system(size: 28)).foregroundStyle(.white)))
}
