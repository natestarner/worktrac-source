import AppIntents
import SwiftUI
import WidgetKit

// "This week": the days trained, the weeks in a row, and in the wider one the PRs, the sets and the last 12 weeks.
// Look and sizes: Nate, 2026-12-26. What it says on a given day is Shared/WeekRules.swift; the numbers come from
// the page. iOS 17, for choosing the person in the widget's own settings.

@available(iOS 17.0, *)
struct ThisWeekWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: WeekStore.widgetKind, intent: WeekPersonIntent.self, provider: WeekProvider()) { entry in
            ThisWeekView(entry: entry).widgetURL(HuddlePage.link(HuddlePage.trends))
        }
        .configurationDisplayName("This week")
        .description("Your workouts this week, and your weeks in a row.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

// MARK: - Whose week

@available(iOS 17.0, *)
struct WeekPersonEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Person"
    static let defaultQuery = WeekPersonQuery()

    let id: String
    let name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

@available(iOS 17.0, *)
struct WeekPersonQuery: EntityQuery {
    private var everyone: [WeekPersonEntity] {
        (WeekStore.read()?.people ?? []).map { WeekPersonEntity(id: $0.id, name: $0.name) }
    }

    func entities(for identifiers: [String]) async throws -> [WeekPersonEntity] { everyone.filter { identifiers.contains($0.id) } }
    func suggestedEntities() async throws -> [WeekPersonEntity] { everyone }
    func defaultResult() async -> WeekPersonEntity? { everyone.first }
}

@available(iOS 17.0, *)
struct WeekPersonIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "This week"
    static let description = IntentDescription("Pick whose week it shows.")

    @Parameter(title: "Person")
    var person: WeekPersonEntity?
}

// MARK: - Timeline

struct WeekEntry: TimelineEntry {
    let date: Date
    /// Nil when nobody is signed in on this phone.
    let person: WeekPerson?
}

@available(iOS 17.0, *)
private struct WeekProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> WeekEntry { WeekEntry(date: .now, person: Self.sample) }

    func snapshot(for configuration: WeekPersonIntent, in context: Context) async -> WeekEntry {
        WeekEntry(date: .now, person: person(configuration) ?? (context.isPreview ? Self.sample : nil))
    }

    func timeline(for configuration: WeekPersonIntent, in context: Context) async -> Timeline<WeekEntry> {
        let person = person(configuration)
        guard person != nil else { return Timeline(entries: [WeekEntry(date: .now, person: nil)], policy: .never) }
        return Timeline(entries: Week.redraws(after: .now).map { WeekEntry(date: $0, person: person) }, policy: .atEnd)
    }

    /// Whoever was picked. Somebody else's week never takes the place of a person who has left; nobody picked
    /// yet is the first, which is the phone's own person (WidgetSync.jsx).
    private func person(_ configuration: WeekPersonIntent) -> WeekPerson? {
        let people = WeekStore.read()?.people ?? []
        guard let picked = configuration.person else { return people.first }
        return people.first { $0.id == picked.id }
    }

    /// What the gallery shows before Huddle has anything to say.
    static var sample: WeekPerson {
        let monday = Day.monday(of: Day.of(.now))
        let text = { (day: Int) in Day.text(day, "yyyy-MM-dd") }
        let days = (1..<12).flatMap { week in [0, 2, 4, 5].prefix(week % 5 == 3 ? 3 : 4).map { text(monday - 7 * week + $0) } } + [text(monday)]
        return WeekPerson(id: "", name: "You", color: "#b8552f", days: days, lastWorkout: text(monday), streak: 12, streakPlus: false,
                          week: text(monday), sets: 16, prs: 1)
    }
}

// MARK: - Views

@available(iOS 17.0, *)
private struct ThisWeekView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme
    let entry: WeekEntry

    var body: some View {
        content.containerBackground(for: .widget) {
            family == .accessoryRectangular ? Color.clear : StartColors.surface(scheme)
        }
    }

    @ViewBuilder private var content: some View {
        if let person = entry.person {
            let week = Week(person, on: Day.of(entry.date))
            switch family {
            case .accessoryRectangular: WeekOnLockScreen(week: week)
            case .systemMedium: WeekMedium(person: person, week: week)
            default: WeekSmall(person: person, week: week)
            }
        } else {
            Text("Open Huddle to see your week.")
                .font(.system(.subheadline, weight: .semibold))
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// From the app's light and dark themes (frontend/src/index.css), and see-through where iOS recolours a widget:
/// there a solid fill hides what is on it.
struct WeekColors {
    let ink, muted, rule, dot, on, bar, accent: Color

    init(_ scheme: ColorScheme, _ mode: WidgetRenderingMode) {
        guard mode == .fullColor else {
            (ink, muted, rule, dot, on, bar, accent) = (.white, .white.opacity(0.7), .white.opacity(0.25), .white.opacity(0.2), .white.opacity(0.55), .white.opacity(0.45), .white)
            return
        }
        let dark = scheme == .dark
        ink = Color(hex: dark ? "#f1efea" : "#1c1b19")
        muted = Color(hex: dark ? "#b7b0a6" : "#6b655c")
        rule = Color(hex: dark ? "#3a3531" : "#ece6da")
        dot = Color(hex: dark ? "#3a3531" : "#ece7dc")
        on = Color(hex: dark ? "#c8603a" : "#d4673e")
        bar = Color(hex: dark ? "#c07a5c" : "#e59a78")
        accent = Color(hex: dark ? "#f0a27f" : "#a8482a")
    }
}

/// How much taller this phone's widget is than the smallest iPhone's, from 0 to 1 on the largest. Everything grows
/// with it, so the room goes to the numbers, the days and the bars rather than to a gap between them.
private struct Room {
    let extra: CGFloat
    init(_ size: CGSize) { extra = min(1, max(0, (size.height - 109) / 29)) }
    func from(_ smallest: CGFloat, to largest: CGFloat) -> CGFloat { smallest + (largest - smallest) * extra }
}

struct WeekSmall: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode
    let person: WeekPerson
    let week: Week

    var body: some View {
        GeometryReader { space in
            card(WeekColors(scheme, mode), Room(space.size), width: space.size.width)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
    }

    private func card(_ colors: WeekColors, _ room: Room, width: CGFloat) -> some View {
        // The wide widget with no bars beside it: larger words and days, or its middle is empty.
        let alone = width > 200
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Text(person.name.prefix(1).uppercased())
                    .font(.system(size: room.from(10.5, to: 11.5), weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: room.from(20, to: 22), height: room.from(20, to: 22))
                    .background(Circle().fill(mode == .fullColor ? Color(hex: person.color) : colors.dot))
                Text(who).font(.system(size: 12, weight: .medium)).foregroundStyle(colors.muted).lineLimit(1)
            }
            .privacySensitive()
            headline(colors, room, alone: alone).padding(.top, room.from(5, to: 7))
            Spacer(minLength: 4)
            // Never wider than the card: seven full-size days are, on the smallest phone.
            DayRow(week: week, colors: colors, size: alone ? room.from(19, to: 26) : min(room.from(16, to: 18), (width - 6) / 7), letters: room.from(9.5, to: 10.5))
            if let streak = week.streak {
                Label(streak, systemImage: "flame")
                    .labelStyle(Tight())
                    .font(.system(size: room.from(12, to: 12.5), weight: .semibold))
                    .foregroundStyle(colors.accent)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .padding(.top, room.from(8, to: 9))
            }
        }
    }

    private var who: String {
        if case .workouts = week.headline { return "\(person.name) · This week" }
        return person.name
    }

    @ViewBuilder private func headline(_ colors: WeekColors, _ room: Room, alone: Bool) -> some View {
        switch week.headline {
        case .workouts(let count):
            Count(count, count == 1 ? "workout" : "workouts", size: room.from(27, to: 32), colors: colors).widgetAccentable()
        case .last(let day):
            VStack(alignment: .leading, spacing: 0) {
                Text("Last workout").font(.system(size: 12, weight: .medium)).foregroundStyle(colors.muted)
                Text(Day.text(day, "EEE, MMM d")).font(.system(size: room.from(19, to: 21), weight: .bold)).foregroundStyle(colors.ink)
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
        case .first:
            Text("Your first week starts with one workout")
                .font(.system(size: alone ? room.from(17, to: 22) : 16, weight: .bold)).foregroundStyle(colors.ink)
                .lineLimit(3).minimumScaleFactor(0.75)
        }
    }

    private var spoken: String {
        let first: String
        switch week.headline {
        case .workouts(let count): first = "\(count) \(count == 1 ? "workout" : "workouts") this week"
        case .last(let day): first = "Last workout \(Day.text(day, "EEEE, MMMM d"))"
        case .first: first = "Your first week starts with one workout"
        }
        return ([person.name, first] + [week.streak].compactMap { $0 }).joined(separator: ", ")
    }
}

struct WeekMedium: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode
    let person: WeekPerson
    let week: Week

    var body: some View {
        let colors = WeekColors(scheme, mode)
        HStack(spacing: 14) {
            WeekSmall(person: person, week: week)
            // Nothing to draw for somebody new, or back after a long time.
            if week.inBars > 0 {
                Rectangle().fill(colors.rule).frame(width: 1)
                GeometryReader { space in
                    let room = Room(space.size)
                    VStack(alignment: .leading, spacing: 0) {
                        // The words first, whole, then the bars with what is left, and the gap takes only what they don't.
                        summary(colors, room).layoutPriority(2)
                        Spacer(minLength: 8)
                        Bars(week: week, colors: colors).frame(maxHeight: room.from(50, to: 80)).layoutPriority(1)
                        HStack {
                            Text(Day.text(week.barsFrom, "MMM d"))
                            Spacer()
                            Text("This week")
                        }
                        .font(.system(size: 10.5, weight: .medium)).foregroundStyle(colors.muted).padding(.top, 4).layoutPriority(2)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(spoken)
            }
        }
    }

    @ViewBuilder private func summary(_ colors: WeekColors, _ room: Room) -> some View {
        if let sets = week.sets {
            // Both smaller together where a big week is too wide: one alone shrank to "12…".
            ViewThatFits(in: .horizontal) {
                counts(sets, size: room.from(20, to: 22), spacing: 14, colors)
                counts(sets, size: 18, spacing: 10, colors)
                counts(sets, size: 16, spacing: 8, colors)
            }
            .frame(height: room.from(24, to: 26))
        } else {
            VStack(alignment: .leading, spacing: 5) {
                Text("Last 12 weeks").font(.system(size: 12, weight: .medium)).foregroundStyle(colors.muted).frame(height: 20)
                Count(week.inBars, week.inBars == 1 ? "workout" : "workouts", colors: colors)
            }
        }
    }

    private func counts(_ sets: Int, size: CGFloat, spacing: CGFloat, _ colors: WeekColors) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: spacing) {
            if let prs = week.prs {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Image(systemName: "trophy").font(.system(size: size * 0.65, weight: .semibold)).foregroundStyle(colors.accent)
                    Count(prs, prs == 1 ? "PR" : "PRs", size: size, colors: colors)
                }
            }
            Count(sets, sets == 1 ? "set" : "sets", size: size, colors: colors)
        }
    }

    private var spoken: String {
        [week.prs.map { "\($0) \($0 == 1 ? "PR" : "PRs")" }, week.sets.map { "\($0) \($0 == 1 ? "set" : "sets") this week" },
         "\(week.inBars) \(week.inBars == 1 ? "workout" : "workouts") in 12 weeks"].compactMap { $0 }.joined(separator: ", ")
    }
}

/// Counts only: a locked phone is anybody's to read.
struct WeekOnLockScreen: View {
    let week: Week

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.system(size: 15, weight: .bold)).lineLimit(1).minimumScaleFactor(0.8).widgetAccentable()
            HStack(spacing: 5) {
                ForEach(0..<7, id: \.self) { day in
                    Circle().strokeBorder(.white.opacity(0.75), lineWidth: 1.3)
                        .background(Circle().fill(.white.opacity(week.trained[day] ? 1 : 0)))
                        .frame(width: 9, height: 9)
                }
            }
            if let streak = week.streak {
                Text(streak).font(.system(size: 12, weight: .medium)).opacity(0.85).lineLimit(1).minimumScaleFactor(0.8)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([title, week.streak].compactMap { $0 }.joined(separator: ", "))
    }

    private var title: String {
        if case .workouts(let count) = week.headline { return "\(count) this week" }
        return "This week"
    }
}

private struct Count: View {
    let number: Int
    let word: String
    let size: CGFloat
    let colors: WeekColors

    init(_ number: Int, _ word: String, size: CGFloat = 27, colors: WeekColors) {
        (self.number, self.word, self.size, self.colors) = (number, word, size, colors)
    }

    var body: some View {
        (Text("\(number)").font(.system(size: size, weight: .bold)).foregroundColor(colors.ink)
            + Text(" \(word)").font(.system(size: size > 24 ? size * 0.54 : size * 0.65, weight: .semibold)).foregroundColor(colors.muted))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.7)
    }
}

/// Monday to Sunday. A rest day looks like a day still to come; today is ringed until it is trained.
private struct DayRow: View {
    let week: Week
    let colors: WeekColors
    let size: CGFloat
    let letters: CGFloat

    var body: some View {
        HStack(spacing: 0) {
            ForEach(0..<7, id: \.self) { day in
                if day > 0 { Spacer(minLength: 1) }
                VStack(spacing: 3) {
                    Text(String(Array("MTWTFSS")[day]))
                        .font(.system(size: letters, weight: .semibold))
                        .foregroundStyle(day == week.today ? colors.ink : colors.muted)
                    ZStack {
                        Circle().fill(week.trained[day] ? colors.on : colors.dot)
                        if week.trained[day] {
                            Image(systemName: "checkmark").font(.system(size: size * 0.47, weight: .heavy)).foregroundStyle(.white)
                        } else if day == week.today {
                            Circle().strokeBorder(colors.on, lineWidth: 1.5)
                        }
                    }
                    .frame(width: size, height: size)
                }
            }
        }
    }
}

private struct Bars: View {
    let week: Week
    let colors: WeekColors

    var body: some View {
        let most = max(week.bars.max() ?? 1, 1)
        GeometryReader { space in
            HStack(alignment: .bottom, spacing: 3) {
                ForEach(Array(week.bars.enumerated()), id: \.offset) { index, count in
                    UnevenRoundedBar()
                        .fill(count == 0 ? colors.dot : index == week.bars.count - 1 ? colors.on : colors.bar)
                        .frame(height: count == 0 ? 2 : max(4, space.size.height * CGFloat(count) / CGFloat(most)))
                }
            }
            .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .widgetAccentable()
    }
}

/// Rounder on top, as Trends draws its bars.
private struct UnevenRoundedBar: Shape {
    func path(in rect: CGRect) -> Path {
        let radius = min(3, rect.height / 2, rect.width / 2)
        return Path(UIBezierPath(roundedRect: rect, byRoundingCorners: [.topLeft, .topRight], cornerRadii: CGSize(width: radius, height: radius)).cgPath)
    }
}

private struct Tight: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon
            configuration.title
        }
    }
}
