import SwiftUI
import WidgetKit

/// Huddle on the watch face and in the Smart Stack: one tap to the workout. It always says the same, because
/// an extension can't see what the app has stored without an App Group, which the release setup can't create.
@main
struct HuddleWatchFace: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "open", provider: Always()) { _ in
            FaceView().containerBackground(for: .widget) { Color(red: 0.14, green: 0.125, blue: 0.114) }
        }
        .configurationDisplayName("Workout")
        .description("Opens Huddle.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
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

private struct FaceView: View {
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryInline:
            Label("Start workout", systemImage: "dumbbell.fill")
        case .accessoryRectangular:
            HStack(spacing: 10) {
                Mark().frame(width: 36, height: 36)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Start workout").font(.headline).widgetAccentable()
                    Text("Routines and exercises").font(.footnote).foregroundStyle(.secondary)
                }
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                Spacer(minLength: 0)
            }
        case .accessoryCorner:
            Mark().padding(4).widgetLabel("Workout")
        default:
            ZStack {
                AccessoryWidgetBackground()
                Mark().padding(8)
            }
            .accessibilityLabel("Start workout")
        }
    }
}

/// Huddle's four circles (public/icon.svg), in shades of one colour on a tinted face.
private struct Mark: View {
    @Environment(\.widgetRenderingMode) private var mode

    private static let circles: [(x: Double, y: Double, r: Double, color: Color, shade: Double)] = [
        (200, 175, 34, Color(red: 0.91, green: 0.451, blue: 0.29), 1),
        (258, 168, 29, Color(red: 0.949, green: 0.651, blue: 0.353), 0.75),
        (198, 221, 25, Color(red: 0.949, green: 0.929, blue: 0.882), 0.6),
        (250, 219, 19, Color(red: 0.71, green: 0.329, blue: 0.176), 0.45)
    ]

    var body: some View {
        Canvas { context, size in
            // The circles fill x 165 to 287 and y 139 to 246.
            let scale = min(size.width / 122, size.height / 122)
            for one in Self.circles {
                let center = CGPoint(x: size.width / 2 + (one.x - 226) * scale, y: size.height / 2 + (one.y - 192.5) * scale)
                let r = one.r * scale
                let circle = Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2))
                context.fill(circle, with: .color(mode == .fullColor ? one.color : .white.opacity(one.shade)))
            }
        }
        .widgetAccentable()
        .accessibilityHidden(true)
    }
}
