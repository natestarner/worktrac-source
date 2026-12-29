import AppIntents
import SwiftUI
import WidgetKit

// The widgets that open Huddle: "Start a routine", which opens the routine list and starts nothing, and
// "Open Huddle". They always say the same, so they need nothing from the app and never go out of date.
// The app icon already opens Huddle on the Home Screen, so Open Huddle is for the Lock Screen and Control
// Center only (Nate, 2026-12-26).

struct StartRoutineWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "start-routine", provider: Always()) { _ in
            StartRoutineView().widgetURL(HuddlePage.link(HuddlePage.routines))
        }
        .configurationDisplayName("Start a routine")
        .description("Opens your routines.")
        .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

struct OpenHuddleWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "open-huddle", provider: Always()) { _ in
            RoundButton { HuddleMark().padding(12) }
                .accessibilityElement()
                .accessibilityLabel("Open Huddle")
        }
        .configurationDisplayName("Open Huddle")
        .description("Opens Huddle where you left it.")
        .supportedFamilies([.accessoryCircular])
    }
}

@available(iOS 18.0, *)
struct StartRoutineControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "start-routine-control") {
            ControlWidgetButton(action: OpenRoutinesIntent()) {
                Label("Start a routine", systemImage: "play.fill")
            }
            .tint(StartColors.button)
        }
        .displayName("Start a routine")
        .description("Opens your routines.")
    }
}

@available(iOS 18.0, *)
struct OpenHuddleControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "open-huddle-control") {
            ControlWidgetButton(action: OpenHuddleIntent()) {
                Label("Open Huddle", image: "HuddleMark")
            }
            .tint(StartColors.button)
        }
        .displayName("Open Huddle")
        .description("Opens Huddle where you left it.")
    }
}

private struct Entry: TimelineEntry { let date: Date }

private struct Always: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry(date: .now)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        completion(Timeline(entries: [Entry(date: .now)], policy: .never))
    }
}

// MARK: - Views

private struct StartRoutineView: View {
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if family == .accessoryCircular {
            StartRoutineRound()
        } else {
            StartRoutineCard().modifier(CardBackground())
        }
    }
}

/// From the app's light and dark themes (frontend/src/index.css).
enum StartColors {
    static let button = Color(hex: "#b9532d")
    static func surface(_ scheme: ColorScheme) -> Color { Color(hex: scheme == .dark ? "#221f1c" : "#fffdfa") }
    static func ink(_ scheme: ColorScheme) -> Color { Color(hex: scheme == .dark ? "#f1efea" : "#1c1b19") }
    static func tile(_ scheme: ColorScheme) -> Color { Color(hex: scheme == .dark ? "#e9e1d2" : "#f1ece0") }
}

/// The Home Screen's small widget. The words follow the phone's text size only as far as they still fit.
struct StartRoutineCard: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode
    /// Two, not three: large enough to fill the card, where three left its middle empty (Nate, 2026-12-27).
    static let drawings = ["barbell-overhead-press", "barbell-back-squat"]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                ForEach(Self.drawings, id: \.self) { name in
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(plain ? StartColors.tile(scheme) : .white.opacity(0.18))
                        .aspectRatio(1, contentMode: .fit)
                        .overlay { drawing(name) }
                }
            }
            Spacer(minLength: 6)
            HStack(alignment: .bottom, spacing: 4) {
                Text("Start a\nroutine")
                    .font(.system(.title3, weight: .bold))
                    .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    // Smaller words, never "rou-tine" over three lines, on the smallest phone.
                    .lineLimit(2)
                    .minimumScaleFactor(0.6)
                    .foregroundStyle(plain ? StartColors.ink(scheme) : .white)
                Spacer(minLength: 0)
                Image(systemName: "play.fill")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(plain ? StartColors.button : .white.opacity(0.25)))
                    .widgetAccentable()
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Start a routine")
    }

    /// False where iOS recolours a widget (tinted and clear Home Screens): there only see-through counts, so
    /// solid fills would hide what is on them.
    private var plain: Bool { mode == .fullColor }

    @ViewBuilder private func drawing(_ name: String) -> some View {
        if let path = Bundle.main.path(forResource: name, ofType: "webp"), let image = UIImage(contentsOfFile: path) {
            if #available(iOS 18.0, *) {
                Image(uiImage: image).resizable().widgetAccentedRenderingMode(.desaturated).scaledToFit()
            } else {
                Image(uiImage: image).resizable().scaledToFit()
            }
        }
    }
}

struct StartRoutineRound: View {
    var body: some View {
        RoundButton { Image(systemName: "play.fill").font(.system(size: 26)).foregroundStyle(.white).widgetAccentable() }
            .accessibilityElement()
            .accessibilityLabel("Start a routine")
    }
}

/// A round Lock Screen button.
struct RoundButton<Icon: View>: View {
    @ViewBuilder let icon: Icon

    var body: some View {
        let button = ZStack {
            AccessoryWidgetBackground()
            icon
        }
        if #available(iOS 17.0, *) {
            button.containerBackground(for: .widget) { Color.clear }
        } else {
            button
        }
    }
}

/// iOS 17 adds the margins and takes the background out by itself; before it, both are ours.
private struct CardBackground: ViewModifier {
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        if #available(iOS 17.0, *) {
            content.containerBackground(for: .widget) { StartColors.surface(scheme) }
        } else {
            content
                .padding(16)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(StartColors.surface(scheme))
        }
    }
}
