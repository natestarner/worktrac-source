import SwiftUI
import WatchKit

/// The workout, one step back from the exercise: everything in it, another exercise, and the finish.
struct WorkoutView: View {
    let person: WatchPlan.Person
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let place = phone.workout.places[person.id]
        List {
            Group {
                if let place = place { Vitals(startedAt: place.startedAt, beats: health.heartRate) }
                if place?.follows == true {
                    Text(place?.joined == true ? "The group’s device runs this one. Your Watch follows along." : "Your iPhone runs this one. Your Watch follows along.")
                        .font(.footnote)
                        .foregroundStyle(Color.muted)
                } else {
                    HStack(spacing: 6) {
                        if place?.timed == nil {
                            Button("+ Exercise") { nav.path.append(.find(.add)) }.buttonStyle(Pill(height: 40, size: .callout)).accessibilityLabel("Add exercise")
                        }
                        Button("Finish", action: finish).buttonStyle(Pill(height: 40, size: .callout, warm: true)).accessibilityLabel("Finish workout")
                    }
                }
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            if let place = place, let timed = place.timed {
                TimelineView(.periodic(from: .now, by: 1)) { time in
                    steps(timed.at(time.date.timeIntervalSince1970 * 1000), follows: place.follows == true)
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            } else {
                ForEach(phone.workout.rows(person.id), id: \.key) { row in exercise(row) }
            }
            if phone.workout.waiting > 0 { WaitingNote(count: phone.workout.waiting).listRowBackground(Color.clear) }
        }
        .navigationTitle { Text(phone.workout.title(person.id)).foregroundStyle(Color.title) }
    }

    private func exercise(_ row: WatchWorkout.Row) -> some View {
        Button {
            WKInterfaceDevice.current().play(.click)
            phone.change { workout, now in
                if let index = row.index { workout.go(to: index, for: person.id, now: now) } else { workout.pick(row.exerciseId, for: person.id, now: now) }
            }
            HealthWorkout.shared.follow(phone.workout)
            nav.open()
        } label: {
            ExerciseRow(
                image: phone.workout.exercise(row.exerciseId)?.image, name: row.name,
                detail: row.sets > 0 ? "\(row.sets) \(row.sets == 1 ? "set" : "sets") done" : row.isCurrent ? "Now" : "Not started", isDone: row.isDone)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(row.isCurrent ? Color.editing : Color.surface))
        .listRowInsets(ExerciseRow.insets)
    }

    private func steps(_ run: TimedRun, follows: Bool) -> some View {
        VStack(spacing: 4) {
            ForEach(run.play.steps.indices, id: \.self) { i in
                let step = run.play.steps[i], isCurrent = i == run.current
                let line = [step.seconds.map { "\($0) seconds" } ?? step.target, step.round.flatMap { run.rounds > 1 ? "Round \($0)" : nil }]
                Button {
                    WKInterfaceDevice.current().play(.click)
                    phone.change { $0.play(person.id, now: $1) { if !isCurrent { $0.jump(to: i, $1) } } }
                    HealthWorkout.shared.follow(phone.workout)
                    nav.open()
                } label: {
                    ExerciseRow(
                        image: phone.workout.exercise(step.exerciseId)?.image, name: step.name,
                        detail: isCurrent ? "Now" : line.compactMap { $0 }.joined(separator: " · "), isDone: run.state.results[i]?.skipped == false)
                        .padding(ExerciseRow.insets)
                        .background(isCurrent ? Color.editing : Color.surface, in: RoundedRectangle(cornerRadius: 17))
                }
                .buttonStyle(.plain)
                .disabled(follows)
            }
        }
    }
}

private extension WatchWorkout.Row {
    var key: String { "\(index ?? -1)-\(exerciseId)" }
}

/// Heart rate and the time so far, together and out of the way of the set.
struct Vitals: View {
    let startedAt: Double
    let beats: Int?

    var body: some View {
        HStack(spacing: 10) {
            if let beats = beats {
                Label { Text("\(beats)") } icon: { Image(systemName: "heart.fill").foregroundStyle(Color.heart) }
                    .labelStyle(Tight())
                    .accessibilityLabel("Heart rate \(beats)")
            }
            Text(Date(timeIntervalSince1970: startedAt / 1000), style: .timer).foregroundStyle(beats == nil ? Color.ink : Color.muted)
            Spacer(minLength: 0)
        }
        .font(.callout.monospacedDigit().weight(.semibold))
        .padding(.horizontal, 6)
    }
}

/// What tapping the exercise's name opens: its drawing, their notes, today's sets, and something else to do.
struct DetailView: View {
    let person: WatchPlan.Person
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let workout = phone.workout
        let timed = workout.places[person.id]?.timed?.at(nowMs())
        let step = workout.step(person.id)
        let exerciseId = step?.exerciseId ?? timed.map { $0.play.steps[$0.current].exerciseId }
        List {
            Group {
                if let exerciseId = exerciseId {
                    Text(step?.name ?? workout.exercise(exerciseId)?.name ?? timed?.step.name ?? "").font(.headline)
                    if let image = workout.exercise(exerciseId)?.image {
                        Thumb(image: image, size: 104, radius: 22).frame(maxWidth: .infinity)
                    }
                }
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 0, leading: 6, bottom: 4, trailing: 6))
            if let note = exerciseId.flatMap({ person.numbers[$0]?.note }) { card("Your note", note) }
            if let note = step?.note { card("In this routine", note) }
            if let step = step {
                Section {
                    let sets = workout.today(person.id, step.exerciseId)
                    ForEach(sets.indices, id: \.self) { i in row(i, sets[i]) }
                    if sets.isEmpty { Text("No sets yet").font(.footnote).foregroundStyle(Color.muted).listRowBackground(Color.clear) }
                } header: { Heading("Today") }
                Button { nav.path.append(.swap) } label: { Label("Swap exercise", systemImage: "arrow.left.arrow.right") }
                    .buttonStyle(Pill())
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
            }
        }
        .navigationBarTitleDisplayMode(.inline)
    }

    private func card(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.footnote).foregroundStyle(Color.muted)
            Text(text).font(.body)
        }
        .padding(.vertical, 5)
        .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(Color.surface))
    }

    private func row(_ i: Int, _ set: WatchPlan.SetFacts) -> some View {
        Button { nav.path.append(.edit(i)) } label: {
            HStack {
                Text("Set \(i + 1)").font(.headline)
                Spacer(minLength: 0)
                Text(Say.set(weight: set.weight, reps: set.reps, seconds: set.seconds)).monospacedDigit().foregroundStyle(Color.muted)
                if set.canChange { Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.muted) }
            }
        }
        // One this iPhone hasn't told us the name of yet can only be read.
        .disabled(!set.canChange)
        .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(Color.surface))
    }
}

/// The same two numbers and the crown, for a set already logged.
struct EditSetView: View {
    let person: WatchPlan.Person
    let index: Int
    @EnvironmentObject private var phone: PhoneLink
    @Environment(\.dismiss) private var dismiss
    @State private var draft: WatchWorkout.Draft?
    @State private var deleting = false

    private var step: WatchPlan.Step? { phone.workout.step(person.id) }
    private var fact: WatchPlan.SetFacts? {
        guard let step = step else { return nil }
        let sets = phone.workout.today(person.id, step.exerciseId)
        return sets.indices.contains(index) ? sets[index] : nil
    }

    var body: some View {
        if let step = step, let fact = fact {
            let held = WatchWorkout.Draft(weight: fact.weight, reps: fact.reps, seconds: fact.seconds ?? 30)
            VStack(alignment: .leading, spacing: 6) {
                Text(step.name).font(.footnote).foregroundStyle(Color.muted).lineLimit(1).padding(.horizontal, 3)
                NumberBoxes(numbers: Binding(get: { draft ?? held }, set: { draft = $0 }), step: step, person: person, unit: phone.workout.plan?.unit ?? "lb")
                HStack(spacing: 6) {
                    Button("Delete") { deleting = true }.buttonStyle(Pill(size: .callout))
                    Button("Save") { change(fact, step, to: draft ?? held) }.buttonStyle(Pill(primary: true, size: .callout)).doubleTap()
                }
            }
            .padding(.horizontal, 9)
            .padding(.bottom, 12)
            .ignoresSafeArea(edges: .bottom)
            .navigationTitle { Text("Set \(index + 1)").foregroundStyle(Color.title) }
            .navigationBarTitleDisplayMode(.inline)
            .confirmationDialog("Delete set \(index + 1)?", isPresented: $deleting, titleVisibility: .visible) {
                Button("Delete", role: .destructive) { change(fact, step, to: nil) }
                Button("Keep it", role: .cancel) {}
            }
        }
    }

    private func change(_ fact: WatchPlan.SetFacts, _ step: WatchPlan.Step, to new: WatchWorkout.Draft?) {
        WKInterfaceDevice.current().play(new == nil ? .click : .success)
        // Nothing changed is nothing to send.
        if new == nil || draft != nil {
            phone.change { $0.change(fact, of: step, for: person.id, to: new, now: $1) }
            HealthWorkout.shared.follow(phone.workout)
        }
        dismiss()
    }
}
