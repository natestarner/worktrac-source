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
                HuddleMark().frame(width: 36, height: 36)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Start workout").font(.headline).widgetAccentable()
                    Text("Routines and exercises").font(.footnote).foregroundStyle(.secondary)
                }
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                Spacer(minLength: 0)
            }
        case .accessoryCorner:
            HuddleMark().padding(4).widgetLabel("Workout")
        default:
            ZStack {
                AccessoryWidgetBackground()
                HuddleMark().padding(8)
            }
            .accessibilityLabel("Start workout")
        }
    }
}
