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
        Page(title: reason.title) {
            if term.isEmpty, reason != .swap, let next = workout.suggestion(person.id) {
                Heading("Next, last time")
                ExerciseChoice(person: person, reason: reason, exercise: next, prominent: true)
            }
            TextFieldLink(prompt: Text("Exercise")) {
                HStack(spacing: 7) {
                    Image(systemName: "magnifyingglass")
                    Text(term.isEmpty ? "Search exercises" : term).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer(minLength: 0)
                }
                .font(.callout.weight(.semibold))
                .foregroundStyle(term.isEmpty ? Color.muted : Color.ink)
            } onSubmit: { term = $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .buttonStyle(Card(color: .raised, isRound: true))
            if !term.isEmpty {
                matches(workout)
            } else if reason == .swap {
                let routines = workout.options(person.id), same = workout.alternatives(person.id)
                if !routines.isEmpty { Heading("In this routine") }
                ForEach(routines) { ExerciseChoice(person: person, reason: reason, exercise: $0) }
                if !same.isEmpty { Heading("Same muscles") }
                ForEach(same) { ExerciseChoice(person: person, reason: reason, exercise: $0) }
            } else {
                ExerciseLists(person: person, reason: reason)
            }
        }
        #if DEBUG
        .onAppear { term = Demo.term ?? term }
        #endif
    }

    @ViewBuilder
    private func matches(_ workout: WatchWorkout) -> some View {
        let found = ExerciseSearch.find(term, in: workout.plan?.exercises ?? [])
        ForEach(found.prefix(Self.matchesShown)) { ExerciseChoice(person: person, reason: reason, exercise: $0) }
        if found.isEmpty {
            Text("Nothing found. Try another name, or add it in Huddle on your iPhone.")
                .font(.footnote)
                .foregroundStyle(Color.muted)
                .padding(.horizontal, 8)
        }
        Button("Clear search") { term = "" }.buttonStyle(Pill(height: 38, size: .footnote))
    }
}

/// What they do most, without the ones already in the workout: those are one step back, in its own list.
struct ExerciseLists: View {
    let person: WatchPlan.Person
    let reason: PickExercise.For
    @EnvironmentObject private var phone: PhoneLink

    var body: some View {
        let here = Set(phone.workout.rows(person.id).map(\.exerciseId))
        ForEach(person.lists, id: \.title) { list in
            let left = list.ids.filter { !here.contains($0) }.compactMap(phone.workout.exercise)
            if !left.isEmpty { Heading(list.title) }
            ForEach(left) { ExerciseChoice(person: person, reason: reason, exercise: $0) }
        }
    }
}

struct ExerciseChoice: View {
    let person: WatchPlan.Person
    let reason: PickExercise.For
    let exercise: WatchPlan.Exercise
    var prominent = false
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        Button {
            WKInterfaceDevice.current().play(.click)
            phone.change { workout, now in
                if reason == .swap { workout.swap(to: exercise.id, for: person.id, now: now) } else { workout.pick(exercise.id, for: person.id, now: now) }
            }
            HealthWorkout.shared.follow(phone.workout)
            nav.open()
        } label: {
            ExerciseRow(image: exercise.image, name: exercise.name, detail: detail, isDone: false)
        }
        .buttonStyle(Card(color: prominent ? .editing : .surface))
    }

    private var detail: String? {
        if let last = phone.workout.last(person.id, exercise.id).first {
            return "Last \(Say.set(weight: last.weight, reps: last.reps, seconds: last.seconds))"
        }
        return exercise.muscles.isEmpty ? nil : exercise.muscles.prefix(2).joined(separator: ", ")
    }
}
