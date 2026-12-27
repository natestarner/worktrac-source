import Foundation

// What the "This week" widget says on a given day. Foundation only, so scripts/test-widget-rules.sh can check
// it with no phone.
//
// The page works out each person's numbers from their History (utils/widgetWeek.js) whenever Huddle is open, and
// leaves them here. Days then pass with nobody opening it, so nothing in the file says "today" or "this week":
// it holds dates, and the day the widget is drawn for decides.

struct WeekPerson: Codable, Equatable {
    let id: String
    let name: String
    let color: String
    /// The day of every workout of the last 12 weeks, "2026-12-21", one entry per workout.
    let days: [String]
    let lastWorkout: String?
    /// Weeks in a row up to the last week trained, by Trends' rule. `streakPlus`: Free can't see further back.
    let streak: Int
    let streakPlus: Bool
    /// The Monday that `sets` and `prs` are for.
    let week: String
    let sets: Int
    let prs: Int
}

struct WeekFile: Codable, Equatable {
    let people: [WeekPerson]
}

/// Days since 1970-01-01, a Thursday, whatever the clock or the time zone.
enum Day {
    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    static func parse(_ text: String) -> Int? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3,
              let date = utc.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return nil }
        return Int((date.timeIntervalSince1970 / 86_400).rounded())
    }

    /// The calendar day it is where the phone is.
    static func of(_ date: Date, in zone: TimeZone = .current) -> Int {
        Int(((date.timeIntervalSince1970 + Double(zone.secondsFromGMT(for: date))) / 86_400).rounded(.down))
    }

    static func monday(of day: Int) -> Int { day - weekday(day) }

    /// 0 for Monday to 6 for Sunday.
    static func weekday(_ day: Int) -> Int { ((day + 3) % 7 + 7) % 7 }

    static func text(_ day: Int, _ format: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = utc.timeZone
        formatter.dateFormat = format
        return formatter.string(from: Date(timeIntervalSince1970: Double(day) * 86_400))
    }
}

struct Week: Equatable {
    static let weeksOfBars = 12

    enum Headline: Equatable {
        case workouts(Int)
        /// A rest week, so far: the last workout rather than a zero.
        case last(day: Int)
        /// Somebody who has never logged one.
        case first
    }

    let headline: Headline
    /// Monday to Sunday.
    let trained: [Bool]
    let today: Int
    /// "13 weeks in a row", or nil when there is no run to speak of.
    let streak: String?
    /// Nil rather than zero.
    let sets: Int?
    let prs: Int?
    /// Workouts in each of the last 12 weeks, this one last.
    let bars: [Int]
    let barsFrom: Int

    var inBars: Int { bars.reduce(0, +) }

    init(_ person: WeekPerson, on day: Int) {
        let monday = Day.monday(of: day)
        // A workout can't be ahead of the day it is, except on a phone carried west overnight.
        let days = person.days.compactMap(Day.parse).filter { $0 <= day }
        let thisWeek = days.filter { $0 >= monday }
        let last = person.lastWorkout.flatMap(Day.parse)
        let counts = !thisWeek.isEmpty && Day.parse(person.week) == monday

        headline = !thisWeek.isEmpty ? .workouts(thisWeek.count) : last.map { .last(day: $0) } ?? .first
        trained = (0..<7).map { thisWeek.contains(monday + $0) }
        today = day - monday
        // An empty week doesn't end a run until it is over (Trends' rule). One that has ended just isn't there.
        let alive = last.map { Day.monday(of: $0) >= monday - 7 } ?? false
        streak = alive && person.streak >= 2 ? "\(person.streak)\(person.streakPlus ? "+" : "") weeks in a row" : nil
        sets = counts && person.sets > 0 ? person.sets : nil
        prs = counts && person.prs > 0 ? person.prs : nil
        let first = monday - 7 * (Self.weeksOfBars - 1)
        barsFrom = first
        bars = (0..<Self.weeksOfBars).map { week in days.filter { Day.monday(of: $0) == first + 7 * week }.count }
    }

    /// When what it says next changes by itself: each midnight, until any run in it has ended.
    static func redraws(after now: Date, calendar: Calendar = .current) -> [Date] {
        let today = calendar.startOfDay(for: now)
        return [now] + (1...15).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
    }
}
