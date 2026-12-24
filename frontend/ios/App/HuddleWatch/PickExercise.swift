import SwiftUI
import WatchKit

/// Any exercise: what they did next last time, the ones they do, then a search of every one of them, all from
/// the plan, so it works with the iPhone out of reach. The list comes first and speaking is a shortcut:
/// dictation can need a connection, and isn't offered in every language.
struct PickExercise: View {
    let person: WatchPlan.Person
    /// Offered at the end of the list, for a workout with no routine to run out of.
    var finish: (() -> Void)?
    var done: () -> Void = {}
    @EnvironmentObject private var phone: PhoneLink
    @State private var term = ""

    private static let matchesShown = 25

    var body: some View {
        let workout = phone.workout
        List {
            if term.isEmpty, let next = workout.suggestion(person.id) {
                Section {
                    row(next, prominent: true)
                } header: { heading("Next, last time") }
            }
            TextFieldLink(prompt: Text("Exercise")) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                    Text(term.isEmpty ? "Search" : term).lineLimit(1)
                    Spacer(minLength: 0)
                }
                .font(.headline)
                .foregroundStyle(term.isEmpty ? Color.muted : Color.ink)
            } onSubmit: { term = $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .listRowBackground(Capsule().fill(Color.raised))
            if term.isEmpty {
                lists(workout)
            } else {
                matches(workout)
            }
        }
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

    @ViewBuilder
    private func lists(_ workout: WatchWorkout) -> some View {
        let today = workout.step(person.id) == nil ? [] : workout.doneToday(person.id)
        if !today.isEmpty {
            Section {
                ForEach(today, id: \.exerciseId) { one in
                    if let exercise = workout.exercise(one.exerciseId) { row(exercise, sets: one.sets) }
                }
            } header: { heading("Today") }
        }
        ForEach(person.lists, id: \.title) { list in
            let left = list.ids.filter { id in !today.contains { $0.exerciseId == id } }.compactMap(workout.exercise)
            if !left.isEmpty {
                Section {
                    ForEach(left) { row($0) }
                } header: { heading(list.title) }
            }
        }
        if let finish = finish {
            Button(action: finish) { Label("Finish", systemImage: "flag.checkered") }
                .buttonStyle(Pill())
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(.footnote.weight(.semibold)).foregroundStyle(Color.title).textCase(nil)
    }

    private func row(_ exercise: WatchPlan.Exercise, sets: Int? = nil, prominent: Bool = false) -> some View {
        Button {
            WKInterfaceDevice.current().play(.click)
            phone.change { $0.pick(exercise.id, for: person.id, now: $1) }
            HealthWorkout.shared.follow(phone.workout)
            done()
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 1) {
                    Text(exercise.name).font(.headline).lineLimit(2)
                    if let line = detail(exercise, sets) {
                        Text(line).font(.footnote).foregroundStyle(prominent ? Color.white.opacity(0.85) : Color.muted).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                if sets != nil { Image(systemName: "checkmark").foregroundStyle(Color.good) }
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(prominent ? Color.accent : Color.surface))
    }

    private func detail(_ exercise: WatchPlan.Exercise, _ sets: Int?) -> String? {
        if let sets = sets { return sets == 1 ? "1 set today" : "\(sets) sets today" }
        if let last = phone.workout.last(person.id, exercise.id).first {
            return "Last time \(Say.set(weight: last.weight, reps: last.reps, seconds: last.seconds))"
        }
        return exercise.muscles.isEmpty ? nil : exercise.muscles.prefix(2).joined(separator: ", ")
    }
}
