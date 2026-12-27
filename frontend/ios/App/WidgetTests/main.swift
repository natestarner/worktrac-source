import Foundation

// The "This week" widget's rules, with no Apple device: `scripts/test-widget-rules.sh`. Runs on macOS and on Linux.
var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
    if !ok { failures += 1 }
    print(ok ? "  ok  \(what)" : "FAIL  \(what) (line \(line))")
}

func person(_ days: [String], last: String?, streak: Int = 0, plus: Bool = false, week: String = "2026-12-21", sets: Int = 0, prs: Int = 0) -> WeekPerson {
    WeekPerson(id: "1", name: "Alex", color: "#b8552f", days: days, lastWorkout: last, streak: streak, streakPlus: plus, week: week, sets: sets, prs: prs)
}
func day(_ text: String) -> Int { Day.parse(text)! }

let alex = person(["2026-12-14", "2026-12-21", "2026-12-23", "2026-12-25"], last: "2026-12-25", streak: 13, sets: 48, prs: 2)
let saturday = Week(alex, on: day("2026-12-26"))
check(saturday.headline == .workouts(3), "three workouts this week")
check(saturday.trained == [true, false, true, false, true, false, false], "on Monday, Wednesday and Friday")
check(saturday.today == 5, "and today is Saturday")
check(saturday.streak == "13 weeks in a row" && saturday.sets == 48 && saturday.prs == 2, "with the run, the sets and the PRs")
check(saturday.bars == [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3] && Day.text(saturday.barsFrom, "MMM d") == "Oct 5", "and 12 weeks of bars from Oct 5")

let monday = Week(alex, on: day("2026-12-28"))
check(monday.headline == .last(day: day("2026-12-25")), "on Monday nobody has opened Huddle: the last workout, not a zero")
check(monday.trained == Array(repeating: false, count: 7) && monday.sets == nil && monday.prs == nil, "and last week's sets and PRs are gone")
check(monday.streak == "13 weeks in a row", "an empty week doesn't end the run")
check(monday.bars.suffix(2) == [3, 0], "and the bars have moved along")
check(Week(alex, on: day("2027-01-03")).streak != nil, "not even on its Sunday")
check(Week(alex, on: day("2027-01-04")).streak == nil, "but its end does")

check(Week(person([], last: nil), on: day("2026-12-26")).headline == .first, "somebody new")
check(Week(person(["2026-12-22"], last: "2026-12-22", streak: 1, sets: 9), on: day("2026-12-26")).streak == nil, "one week is not a run")
check(Week(person(["2026-12-22"], last: "2026-12-22", streak: 13, plus: true), on: day("2026-12-26")).streak == "13+ weeks in a row", "Free can't see further back")
check(Week(person(["2026-12-22"], last: "2026-12-22", sets: 0, prs: 0), on: day("2026-12-26")).sets == nil, "no zero sets")
check(Week(person(["2026-12-22", "2026-12-22"], last: "2026-12-22"), on: day("2026-12-26")).headline == .workouts(2), "two in one day are two")
check(Week(person(["2026-12-27"], last: "2026-12-27"), on: day("2026-12-26")).trained.contains(true) == false, "tomorrow's isn't shown yet")
check(Week(person([], last: "2025-03-02"), on: day("2026-12-26")).inBars == 0, "a long time away has no bars")

let chicago = TimeZone(identifier: "America/Chicago")!, auckland = TimeZone(identifier: "Pacific/Auckland")!
let lateSunday = ISO8601DateFormatter().date(from: "2026-12-28T03:00:00Z")!
check(Day.of(lateSunday, in: chicago) == day("2026-12-27") && Day.of(lateSunday, in: auckland) == day("2026-12-28"), "the day is the phone's")
check(Day.weekday(day("2026-12-28")) == 0 && Day.weekday(day("2026-12-27")) == 6 && Day.monday(of: day("2024-03-03")) == day("2024-02-26"), "weeks start on Monday")

var calendar = Calendar(identifier: .gregorian)
calendar.timeZone = chicago
let springForward = ISO8601DateFormatter().date(from: "2027-03-13T18:00:00Z")!
let redraws = Week.redraws(after: springForward, calendar: calendar)
check(redraws.count == 16 && redraws[0] == springForward && redraws.dropFirst().allSatisfy { calendar.component(.hour, from: $0) == 0 }, "drawn again at each midnight, through a clock change")

let stored = try! JSONDecoder().decode(WeekFile.self, from: Data(##"{"people":[{"id":"7","name":"Sam","color":"#111111","days":[],"lastWorkout":null,"streak":0,"streakPlus":false,"week":"2026-12-21","sets":0,"prs":0}]}"##.utf8))
check(stored.people[0].lastWorkout == nil, "what the page sends for somebody new is readable")

print(failures == 0 ? "All good" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)
