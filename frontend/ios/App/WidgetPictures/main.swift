import SwiftUI
import UIKit
import WidgetKit

// Draws the widgets to picture files, for scripts/widget-pictures.sh. Not part of any app.
// The sizes are iOS's own: the smallest, a usual and the largest iPhone's, and the margin iOS 17 adds around a card.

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

func alex(_ last: String?, streak: Int = 13, week: String = "2026-12-21", sets: Int = 48, prs: Int = 2, name: String = "Alex", this: [String] = ["2026-12-21", "2026-12-23", "2026-12-25"]) -> WeekPerson {
    let monday = Day.parse("2026-12-21")!
    let before = (1..<12).flatMap { week in [0, 2, 4, 5].prefix(week % 5 == 2 ? 3 : 4).map { Day.text(monday - 7 * week + $0, "yyyy-MM-dd") } }
    return WeekPerson(id: "1", name: name, color: "#b8552f", days: last == nil ? [] : before + this, lastWorkout: last, streak: streak,
                      streakPlus: false, week: week, sets: sets, prs: prs)
}
let saturday = Day.parse("2026-12-26")!

@MainActor func on<V: View>(_ width: CGFloat, _ height: CGFloat, _ scheme: ColorScheme, _ view: V) -> some View {
    view.padding(16)
        .frame(width: width, height: height)
        .background(StartColors.surface(scheme))
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        .environment(\.colorScheme, scheme)
}

@MainActor func weeks(_ name: String, _ person: WeekPerson, _ scheme: ColorScheme = .light, phone: CGFloat = 170) {
    let week = Week(person, on: saturday)
    let wide: CGFloat = phone < 150 ? 292 : phone < 165 ? 338 : 364
    save("week-small-\(name)", phone, phone, on(phone, phone, scheme, WeekSmall(person: person, week: week)))
    save("week-medium-\(name)", wide, phone, on(wide, phone, scheme, WeekMedium(person: person, week: week)))
}

MainActor.assumeIsolated {
    weeks("light", alex("2026-12-25"))
    weeks("dark", alex("2026-12-25"), .dark)
    weeks("no-prs", alex("2026-12-25", prs: 0))
    weeks("rest", alex("2026-12-18", streak: 12, this: []))
    weeks("new", alex(nil, streak: 0, sets: 0, prs: 0, name: "Sam"))
    weeks("smallest-phone-new", alex(nil, streak: 0, sets: 0, prs: 0, name: "Sam"), phone: 141)
    weeks("smallest-phone", alex("2026-12-25", streak: 113, sets: 148, prs: 12, name: "Bartholomew"), phone: 141)
    weeks("usual-phone", alex("2026-12-25"), phone: 158)
    weeks("smallest-phone-rest", alex("2026-12-18", streak: 12, this: []), phone: 141)
    let tinted = alex("2026-12-25")
    save("week-medium-tinted", 364, 170, onWallpaper(WeekMedium(person: tinted, week: Week(tinted, on: saturday)).padding(16).environment(\.widgetRenderingMode, .accented)))
    save("lock-week", 172, 76, onWallpaper(WeekOnLockScreen(week: Week(tinted, on: saturday)).foregroundStyle(.white).padding(4)))
    save("small-light", 170, 170, card(170, .light))
    save("small-dark", 170, 170, card(170, .dark))
    save("small-usual-phone", 158, 158, card(158, .light))
    save("small-smallest-phone", 141, 141, card(141, .light))
    save("small-smallest-phone-large-text", 141, 141, card(141, .light, .accessibility3))
    save("small-tinted", 170, 170, onWallpaper(StartRoutineCard().padding(16).environment(\.widgetRenderingMode, .accented)))
    save("lock-start", 76, 76, onWallpaper(StartRoutineRound().environment(\.widgetRenderingMode, .vibrant)))
    save("lock-huddle", 76, 76, onWallpaper(RoundButton { HuddleMark().padding(12) }.environment(\.widgetRenderingMode, .vibrant)))
    save("control-huddle", 76, 76, onWallpaper(Image("HuddleMark").font(.system(size: 28)).foregroundStyle(.white)))
    save("control-start", 76, 76, onWallpaper(Image(systemName: "play.fill").font(.system(size: 28)).foregroundStyle(.white)))
}
