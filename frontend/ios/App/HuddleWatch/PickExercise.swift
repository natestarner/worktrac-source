import SwiftUI
import WatchKit

/// Any exercise: what they did next last time, the ones they do, then a search of every one of them, all from
/// the plan, so it works with the iPhone out of reach. The list comes first and speaking is a shortcut:
/// dictation can need a connection, and isn't offered in every language.
struct PickExercise: View {
    enum For: Hashable {
        case log, add, next, swap

        var title: String {
            switch self {
            case .log: return "Log an exercise"
            case .add: return "Add exercise"
            case .next: return "Next exercise"
            case .swap: return "Swap for today"
            }
        }
    }

    let person: WatchPlan.Person
    let reason: For
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav
    @State private var term = ""

    private static let matchesShown = 25

    var body: some View {
        let workout = phone.workout
        List {
            if term.isEmpty, reason != .swap, let next = workout.suggestion(person.id) {
                Section { row(next, prominent: true) } header: { Heading("Next, last time") }
            }
            TextFieldLink(prompt: Text("Exercise")) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                    Text(term.isEmpty ? "Search exercises" : term).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer(minLength: 0)
                }
                .font(.headline)
                .foregroundStyle(term.isEmpty ? Color.muted : Color.ink)
            } onSubmit: { term = $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .listRowBackground(Capsule().fill(Color.raised))
            if !term.isEmpty {
                matches(workout)
            } else if reason == .swap {
                let same = workout.alternatives(person.id)
                if !same.isEmpty { Section { ForEach(same) { row($0) } } header: { Heading("Same muscles") } }
            } else {
                lists(workout)
            }
        }
        .navigationTitle { Text(reason.title).foregroundStyle(Color.title) }
        #if DEBUG
        .onAppear { if Demo.screen == "search" { term = "incline press" } }
        #endif
    }

    @ViewBuilder
    private func matches(_ workout: WatchWorkout) -> some View {
        let found = ExerciseSearch.find(term, in: workout.plan?.exercises ?? [])
        ForEach(found.prefix(Self.matchesShown)) { row($0) }
        if found.isEmpty {
            Text("Nothing found. Try another name, or add it in Huddle on your iPhone.")
                .font(.footnote)
                .foregroundStyle(Color.muted)
                .listRowBackground(Color.clear)
        }
        Button("Clear search") { term = "" }.font(.footnote).listRowBackground(Color.clear)
    }

    /// Without the ones already in the workout: those are one step back, in its own list.
    @ViewBuilder
    private func lists(_ workout: WatchWorkout) -> some View {
        let here = Set(workout.rows(person.id).map(\.exerciseId))
        ForEach(person.lists, id: \.title) { list in
            let left = list.ids.filter { !here.contains($0) }.compactMap(workout.exercise)
            if !left.isEmpty { Section { ForEach(left) { row($0) } } header: { Heading(list.title) } }
        }
    }

    private func row(_ exercise: WatchPlan.Exercise, prominent: Bool = false) -> some View {
        Button {
            WKInterfaceDevice.current().play(.click)
            phone.change { workout, now in
                if reason == .swap { workout.swap(to: exercise.id, for: person.id, now: now) } else { workout.pick(exercise.id, for: person.id, now: now) }
            }
            HealthWorkout.shared.follow(phone.workout)
            nav.open()
        } label: {
            ExerciseRow(image: exercise.image, name: exercise.name, detail: detail(exercise), isDone: false)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(prominent ? Color.editing : Color.surface))
        .listRowInsets(ExerciseRow.insets)
    }

    private func detail(_ exercise: WatchPlan.Exercise) -> String? {
        if let last = phone.workout.last(person.id, exercise.id).first {
            return "\(Say.set(weight: last.weight, reps: last.reps, seconds: last.seconds)) last time"
        }
        return exercise.muscles.isEmpty ? nil : exercise.muscles.prefix(2).joined(separator: ", ")
    }
}
