import ActivityKit
import SwiftUI
import WidgetKit

// The Live Activity's views: the routine card follows the app's mini player, the rest card its workout
// bar. Mock of every state: the "Huddle Live Activity mock" artifact, linked from
// docs/architecture/native-apps-reference.md, "The Live Activity".
//
// ⚠️ No app code runs here and nothing can be fetched. iOS draws a view when the content changes and
// once more when it goes stale, and between those only its own timer text and timer bars move. So
// anything that must change by itself is one of those two, or waits for the stale redraw.
//
// No buttons (Nate, Dec 19): a tap opens the app where the card is about.
struct HuddleLiveActivity: Widget {
    typealias State = HuddleActivityAttributes.ContentState

    var body: some WidgetConfiguration {
        withWatchView(
            ActivityConfiguration(for: HuddleActivityAttributes.self) { context in
                CardView(state: context.state, stale: context.isStale)
                    .activityBackgroundTint(Palette.surface.opacity(0.92))
                    .activitySystemActionForegroundColor(Palette.ink)
                    .widgetURL(link(context.state))
            } dynamicIsland: { context in
                DynamicIsland {
                    DynamicIslandExpandedRegion(.bottom) {
                        PhoneCard(state: context.state, stale: context.isStale)
                            .padding(.horizontal, 4)
                    }
                } compactLeading: {
                    Glyph(state: context.state, stale: context.isStale)
                } compactTrailing: {
                    CompactClock(state: context.state, stale: context.isStale)
                } minimal: {
                    Glyph(state: context.state, stale: context.isStale)
                }
                .widgetURL(link(context.state))
                .keylineTint(Palette.accent)
            }
        )
    }

    /// The same kind of link an email has, so the app routes it the way it routes those (appLinks.js).
    private func link(_ state: State) -> URL? {
        guard let domain = Bundle.main.object(forInfoDictionaryKey: "HuddleLinkDomain") as? String else { return nil }
        return URL(string: "https://\(domain)\(state.path)")
    }

    /// iOS 18 and watchOS 11: the small view in a paired Watch's Smart Stack.
    private func withWatchView(_ card: ActivityConfiguration<HuddleActivityAttributes>) -> some WidgetConfiguration {
        if #available(iOS 18.0, *) {
            return card.supplementalActivityFamilies([.small])
        }
        return card
    }
}

// MARK: - Colors

/// Huddle's dark surface in light and dark mode alike, so the card reads the same on any wallpaper.
/// From the app's dark theme (frontend/src/index.css).
private enum Palette {
    static let surface = Color(hex: "#221f1c")
    static let ink = Color(hex: "#f1efea")
    static let muted = Color(hex: "#b7b0a6")
    static let track = Color(hex: "#4a4540")
    static let accent = Color(hex: "#e07a52")
    static let accentLight = Color(hex: "#f0a27f")
    static let danger = Color(hex: "#e07a5f")
}

private extension Color {
    init(hex: String) {
        let value = UInt64(hex.dropFirst(), radix: 16) ?? 0x808080
        self.init(
            red: Double((value >> 16) & 0xff) / 255,
            green: Double((value >> 8) & 0xff) / 255,
            blue: Double(value & 0xff) / 255)
    }
}

// MARK: - Lock Screen

/// The Lock Screen's card, or the Watch's when iOS asks for the small one.
private struct CardView: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        if #available(iOS 18.0, *) {
            FamilyCard(state: state, stale: stale)
        } else {
            PhoneCard(state: state, stale: stale).padding(14)
        }
    }
}

@available(iOS 18.0, *)
private struct FamilyCard: View {
    @Environment(\.activityFamily) private var family
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        if family == .small {
            WatchCard(state: state, stale: stale).padding(10)
        } else {
            PhoneCard(state: state, stale: stale).padding(14)
        }
    }
}

private struct PhoneCard: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        switch state.kind {
        case .routine: RoutineCard(state: state, stale: stale)
        case .review: ReviewCard(state: state)
        case .rest: RestCard(state: state, stale: stale)
        }
    }
}

private struct RoutineCard: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        VStack(spacing: 10) {
            PartsBar(state: state, stale: stale)
            CardRow(title: state.title, detail: detail, hint: stale) {
                StepClock(state: state, stale: stale, size: 30)
            }
        }
    }

    /// Once the step's time is up and nothing has moved it on, what comes next and how to get there.
    private var detail: String { stale ? (state.after ?? state.detail) : state.detail }
}

private struct ReviewCard: View {
    let state: HuddleLiveActivity.State

    var body: some View {
        CardRow(title: state.title, detail: state.detail) {
            Text("Review").font(.system(size: 20, weight: .bold)).foregroundStyle(Palette.accentLight)
        }
    }
}

private struct RestCard: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        let people = state.people ?? []
        if people.count == 1 {
            VStack(spacing: 11) {
                CardRow(title: state.title, detail: state.detail) {
                    RestClock(person: people[0], size: 30)
                }
                RestBar(person: people[0])
            }
        } else {
            // Up to four people in the 160 points iOS allows: past two, the heading and the second
            // lines give way to the names.
            let compact = people.count > 2
            VStack(spacing: compact ? 7 : 9) {
                if !compact {
                    CardRow(title: state.title, detail: state.detail) { EmptyView() }
                }
                ForEach(Array(people.enumerated()), id: \.offset) { index, person in
                    if index > 0 || !compact {
                        Rectangle().fill(Palette.track.opacity(0.7)).frame(height: 0.5)
                    }
                    RestingRow(person: person, compact: compact)
                }
            }
        }
    }
}

private struct RestingRow: View {
    let person: HuddleLiveActivity.State.Resting
    let compact: Bool

    var body: some View {
        HStack(spacing: 10) {
            Text(person.initial)
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: compact ? 22 : 26, height: compact ? 22 : 26)
                .background(Circle().fill(Color(hex: person.color)))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(person.name).font(.system(size: 15, weight: .bold)).foregroundStyle(Palette.ink)
                if !compact && !person.next.isEmpty {
                    Text(person.next).font(.system(size: 13)).foregroundStyle(Palette.muted)
                }
            }
            .lineLimit(1)
            Spacer(minLength: 6)
            RestClock(person: person, size: compact ? 18 : 22)
        }
    }
}

/// Huddle's mark, two lines, and whatever goes on the right.
private struct CardRow<Trailing: View>: View {
    let title: String
    let detail: String
    var hint = false
    @ViewBuilder let trailing: Trailing

    var body: some View {
        HStack(spacing: 11) {
            Mark()
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 16, weight: .bold)).foregroundStyle(Palette.ink)
                Text(detail).font(.system(size: 13)).foregroundStyle(hint ? Palette.accentLight : Palette.muted)
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing
        }
    }
}

/// The app icon's four dots. Drawn, because the icon itself isn't available to an extension.
private struct Mark: View {
    var body: some View {
        VStack(spacing: 1) {
            HStack(spacing: 1) { dot("#e8734a"); dot("#f2a65a") }
            HStack(spacing: 1) { dot("#f2ede1"); dot("#b5542d") }
        }
        .frame(width: 38, height: 38)
        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color(hex: "#2c2824")))
        .accessibilityHidden(true)
    }

    private func dot(_ hex: String) -> some View {
        Circle().fill(Color(hex: hex)).frame(width: 9, height: 9)
    }
}

// MARK: - Clocks

/// A range iOS can count along. It refuses one that ends before it starts.
private func span(_ from: Double, _ to: Double) -> ClosedRange<Date> {
    from.asDate...max(to, from + 1).asDate
}

/// How long a step that waits for Done may count: as long as a Live Activity lives.
private let longest: Double = 8 * 60 * 60 * 1000

/// Timer text takes all the width it is offered, so every clock says how wide it may be.
private struct Ticking: View {
    let range: ClosedRange<Date>
    let countsDown: Bool
    let size: CGFloat
    var weight: Font.Weight = .bold

    var body: some View {
        Text(timerInterval: range, countsDown: countsDown)
            .font(.system(size: size, weight: weight))
            .monospacedDigit()
            .multilineTextAlignment(.trailing)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(maxWidth: size * 2.9, alignment: .trailing)
    }
}

/// The routine's big number: what is left of the step, or how long it has taken.
private struct StepClock: View {
    @Environment(\.isLuminanceReduced) private var dimmed
    let state: HuddleLiveActivity.State
    let stale: Bool
    let size: CGFloat
    var color = Palette.ink

    var body: some View {
        if let paused = state.paused {
            still(paused)
        } else if let start = state.startAt, let end = state.endAt {
            if stale {
                still("0:00")
            } else if dimmed {
                // Always On hides seconds, so it says when instead.
                ReadyAt(label: "Until", at: end, size: size)
            } else {
                Ticking(range: span(start, end), countsDown: true, size: size).foregroundStyle(color)
            }
        } else if let start = state.startAt {
            if dimmed {
                ReadyAt(label: "Since", at: start, size: size)
            } else {
                Ticking(range: span(start, start + longest), countsDown: false, size: size)
                    .foregroundStyle(color)
            }
        }
    }

    private func still(_ text: String) -> some View {
        Text(text).font(.system(size: size, weight: .bold)).monospacedDigit().foregroundStyle(Palette.muted)
    }
}

/// A person's rest: counting up, with the time past the target beside it.
///
/// The change at the target happens on the stale redraw, which comes once. With several people resting
/// and the phone locked, the first to reach their target gets it; the others when Huddle next runs.
private struct RestClock: View {
    @Environment(\.isLuminanceReduced) private var dimmed
    let person: HuddleLiveActivity.State.Resting
    let size: CGFloat

    var body: some View {
        let over = Date() >= person.targetAt.asDate
        if dimmed {
            if over {
                Text("Ready").font(.system(size: size * 0.73, weight: .bold)).foregroundStyle(Palette.accentLight)
            } else {
                ReadyAt(label: "Ready", at: person.targetAt, size: size)
            }
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                if over {
                    HStack(spacing: 0) {
                        Text("+").font(.system(size: size * 0.5, weight: .semibold))
                        Ticking(range: span(person.targetAt, person.stopAt), countsDown: false, size: size * 0.5,
                                weight: .semibold)
                    }
                    .foregroundStyle(Palette.danger)
                    .fixedSize(horizontal: true, vertical: false)
                }
                Ticking(range: span(person.startAt, person.stopAt), countsDown: false, size: size)
                    .foregroundStyle(Palette.ink)
            }
        }
    }
}

private struct ReadyAt: View {
    let label: String
    let at: Double
    let size: CGFloat

    var body: some View {
        Text("\(label) \(at.asDate, style: .time)")
            .font(.system(size: size * 0.6, weight: .bold))
            .foregroundStyle(Palette.muted)
            .lineLimit(1)
    }
}

// MARK: - Bars

/// Fills by itself from one moment to the other. Only iOS's own linear style moves with no app running.
private struct FillingBar: View {
    let range: ClosedRange<Date>
    var tint = Palette.accent

    var body: some View {
        ProgressView(timerInterval: range, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
            .progressViewStyle(.linear)
            .tint(tint)
            .frame(height: 4)
            .clipShape(Capsule())
    }
}

private struct RestBar: View {
    let person: HuddleLiveActivity.State.Resting

    var body: some View {
        if Date() >= person.targetAt.asDate {
            Capsule().fill(Palette.accentLight).frame(height: 4)
        } else {
            FillingBar(range: span(person.startAt, person.targetAt))
        }
    }
}

/// The routine's parts, each as wide as its steps: the mini player's line along its top edge.
private struct PartsBar: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        let parts = (state.parts ?? []).filter { $0.count == 3 && $0[0] > 0 }
        if !parts.isEmpty {
            GeometryReader { box in
                let gap: CGFloat = 3
                let total = CGFloat(parts.reduce(0) { $0 + $1[0] })
                let unit = max(0, box.size.width - gap * CGFloat(parts.count - 1)) / total
                HStack(spacing: gap) {
                    ForEach(Array(parts.enumerated()), id: \.offset) { _, part in
                        HStack(spacing: 0) {
                            Rectangle().fill(Palette.accent).frame(width: unit * CGFloat(min(part[1], part[0])))
                            if part[2] == 1 { underWay.frame(width: unit) }
                            Spacer(minLength: 0)
                        }
                        .frame(width: unit * CGFloat(part[0]), height: 4)
                        .background(Palette.track)
                        .clipShape(Capsule())
                    }
                }
            }
            .frame(height: 4)
            .accessibilityHidden(true)
        }
    }

    /// The segment the run is in: filling, held where it was paused, full once over, or empty while it
    /// waits for Done.
    @ViewBuilder private var underWay: some View {
        if state.paused != nil {
            GeometryReader { box in
                Rectangle().fill(Palette.accent).frame(width: box.size.width * min(1, max(0, state.progress ?? 0)))
            }
        } else if let start = state.startAt, let end = state.endAt {
            if stale {
                Rectangle().fill(Palette.accent)
            } else {
                FillingBar(range: span(start, end))
            }
        } else {
            Color.clear
        }
    }
}

// MARK: - Dynamic Island

/// The left of the island, and all of it when another app has an activity too: the step's ring filling,
/// or a symbol for what the moment is.
private struct Glyph: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        Group {
            if state.kind == .routine, state.paused == nil, !stale, let start = state.startAt, let end = state.endAt {
                ProgressView(timerInterval: span(start, end), countsDown: false, label: { EmptyView() },
                             currentValueLabel: { EmptyView() })
                    .progressViewStyle(.circular)
                    .tint(Palette.accent)
                    .frame(width: 22, height: 22)
            } else {
                Image(systemName: symbol).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.accentLight)
            }
        }
        .accessibilityLabel(state.title)
    }

    private var symbol: String {
        switch state.kind {
        case .review: return "checkmark.circle"
        case .rest: return "timer"
        case .routine: return state.paused != nil ? "pause.fill" : stale ? "forward.end.fill" : "stopwatch"
        }
    }
}

private struct CompactClock: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        Group {
            switch state.kind {
            case .review:
                Text("Review").font(.system(size: 14, weight: .semibold))
            case .rest:
                // The first in the list has rested longest.
                if let person = state.people?.first {
                    Ticking(range: span(person.startAt, person.stopAt), countsDown: false, size: 15, weight: .semibold)
                }
            case .routine:
                StepClock(state: state, stale: stale, size: 15, color: Palette.accentLight)
            }
        }
        .foregroundStyle(Palette.accentLight)
    }
}

// MARK: - Apple Watch

private struct WatchCard: View {
    let state: HuddleLiveActivity.State
    let stale: Bool

    var body: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                Text(state.title).font(.system(size: 15, weight: .bold)).foregroundStyle(Palette.ink)
                Text(stale && state.kind == .routine ? (state.after ?? state.detail) : state.detail)
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.muted)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            switch state.kind {
            case .review:
                EmptyView()
            case .rest:
                if let person = state.people?.first { RestClock(person: person, size: 22) }
            case .routine:
                StepClock(state: state, stale: stale, size: 22)
            }
        }
    }
}
