import SwiftUI
import WatchKit

/// The workout, one step back from the exercise: everything in it, another exercise, and the finish.
struct WorkoutView: View {
    let person: WatchPlan.Person
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let place = phone.workout.places[person.id]
        Page(title: phone.workout.title(person.id)) {
            if let place = place { Vitals(startedAt: place.startedAt) }
            if place?.follows == true {
                Text(place?.joined == true ? "The group’s device runs this one. Your Watch follows along." : "Your iPhone runs this one. Your Watch follows along.")
                    .font(.footnote)
                    .foregroundStyle(Color.muted)
                    .padding(.horizontal, 6)
            } else {
                HStack(spacing: 6) {
                    if place?.timed == nil {
                        Button { nav.path.append(.find(.add)) } label: { Label("Exercise", systemImage: "plus").labelStyle(Tight()) }
                            .buttonStyle(Pill(height: 36, size: .footnote))
                            .accessibilityLabel("Add exercise")
                    }
                    Button("Finish", action: finish).buttonStyle(Pill(height: 36, size: .footnote, warm: true)).accessibilityLabel("Finish workout")
                }
                .padding(.vertical, 2)
            }
            if let place = place, let timed = place.timed {
                TimelineView(.periodic(from: .now, by: 1)) { time in
                    steps(timed.at(time.date.timeIntervalSince1970 * 1000), follows: place.follows == true)
                }
            } else {
                ForEach(phone.workout.rows(person.id), id: \.key) { row in exercise(row) }
            }
            if phone.workout.waiting > 0 { WaitingNote(count: phone.workout.waiting) }
        }
    }

    private func exercise(_ row: WatchWorkout.Row) -> some View {
        Button {
            WKInterfaceDevice.current().play(.click)
            // Finished: its sets, to put one right. Nothing moves.
            guard !row.opensSets else {
                nav.path.append(.sets(row.line))
                return
            }
            phone.change { $0.go(row.line, for: person.id, now: $1) }
            HealthWorkout.shared.follow(phone.workout)
            nav.open()
        } label: {
            let unit = phone.workout.plan?.unit ?? "lb"
            ExerciseRow(
                image: phone.workout.exercise(row.exerciseId)?.image, name: row.name, detail: row.progress, isDone: row.isDone,
                sets: Say.each(row.done, unit: unit), setsSpoken: Say.setsSpoken(row.done, unit: unit))
        }
        .buttonStyle(Card(color: row.isCurrent ? .editing : .surface))
        // The one they are on is told apart by its color only.
        .accessibilityAddTraits(row.isCurrent ? .isSelected : [])
        .accessibilityHint(row.opensSets ? "Shows today’s sets" : "")
    }

    private func steps(_ run: TimedRun, follows: Bool) -> some View {
        VStack(spacing: 5) {
            ForEach(run.play.steps.indices, id: \.self) { i in
                let step = run.play.steps[i], isCurrent = i == run.current
                let line = [step.seconds.map { "\($0) seconds" } ?? step.target, step.turn ?? step.round.flatMap { run.rounds > 1 ? "Round \($0)" : nil }]
                Button {
                    WKInterfaceDevice.current().play(.click)
                    phone.change { $0.play(person.id, now: $1) { if !isCurrent { $0.jump(to: i, $1) } } }
                    HealthWorkout.shared.follow(phone.workout)
                    nav.open()
                } label: {
                    ExerciseRow(
                        image: phone.workout.exercise(step.exerciseId)?.image, name: step.name,
                        detail: isCurrent ? "Now" : line.compactMap { $0 }.joined(separator: " · "), isDone: run.state.results[i]?.skipped == false)
                }
                .buttonStyle(Card(color: isCurrent ? .editing : .surface))
                .allowsHitTesting(!follows)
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
    /// Here and not in the screen around it, which would be made again with every heartbeat.
    @EnvironmentObject private var health: HealthWorkout

    var body: some View {
        let beats = health.heartRate
        HStack(spacing: 10) {
            if let beats = beats {
                Label { Text("\(beats)") } icon: { Image(systemName: "heart.fill").foregroundStyle(Color.heart) }
                    .labelStyle(Tight())
                    .accessibilityLabel("Heart rate \(beats)")
            }
            Text(Date(timeIntervalSince1970: startedAt / 1000), style: .timer).foregroundStyle(beats == nil ? Color.ink : Color.muted)
            Spacer(minLength: 0)
        }
        .font(.footnote.monospacedDigit().weight(.semibold))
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
        Page {
            if let exerciseId = exerciseId {
                Text(step?.name ?? workout.exercise(exerciseId)?.name ?? timed?.step.name ?? "").font(.headline).padding(.horizontal, 6)
                // First: a set to put right is what they mostly come here for.
                if let step = step { TodaysSets(sets: workout.listed(person.id, step.exerciseId)) }
                if let image = workout.exercise(exerciseId)?.image {
                    Thumb(image: image, size: Fit.isSmall ? 92 : 110, radius: 22).frame(maxWidth: .infinity).padding(.vertical, 2)
                }
            }
            if let note = exerciseId.flatMap({ person.numbers[$0]?.note }) { Note(title: "Your note", text: note) }
            if let note = step?.note { Note(title: "In this routine", text: note) }
            if step != nil {
                Button { nav.path.append(.swap) } label: { Label("Swap exercise", systemImage: "arrow.left.arrow.right").labelStyle(Tight()) }
                    .buttonStyle(Pill(size: .callout))
                    .padding(.top, 4)
            }
        }
    }
}

/// Today's sets of one exercise, the newest at the top. A tap on one opens it to be corrected or deleted.
struct TodaysSets: View {
    let sets: [(name: String, fact: WatchPlan.SetFacts)]
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        if !sets.isEmpty {
            Heading(sets.contains(where: \.fact.canChange) ? "Tap a set to change it" : "Today")
            ForEach(sets.indices, id: \.self) { i in row(sets[i].fact, sets[i].name) }
            if sets.contains(where: { $0.fact.waiting == true }) {
                Label("Waiting to sync", systemImage: Self.waiting).labelStyle(Tight())
                    .font(.footnote)
                    .foregroundStyle(Color.muted)
                    .padding(.horizontal, 6)
                    .accessibilityHidden(true) // each row says it
            }
        }
    }

    private static let waiting = "icloud.and.arrow.up"

    private func row(_ set: WatchPlan.SetFacts, _ name: String) -> some View {
        Button { nav.edit(set) } label: {
            HStack {
                Text(name).font(.callout.weight(.semibold))
                Spacer(minLength: 0)
                Text(Say.set(set, unit: phone.workout.plan?.unit ?? "lb")).font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
                if set.waiting == true {
                    Image(systemName: Self.waiting).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.muted)
                        .accessibilityLabel("Waiting to sync")
                }
                if set.canChange {
                    Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.muted)
                        .accessibilityHidden(true)
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        }
        .buttonStyle(Card())
        // One logged on the iPhone has no name to change it by until the server has it.
        .allowsHitTesting(set.canChange)
    }
}

/// What a tap on a finished exercise in the workout's list opens: its sets of today, to put one right, and the way
/// to log another. They stay where they were in the workout until they tap that (Nate, 2026-12-30).
struct SetsView: View {
    let person: WatchPlan.Person
    let line: WatchWorkout.Line
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        let workout = phone.workout
        let step = workout.step(at: line, person.id)
        Page {
            if let step = step {
                Text(step.name).font(.headline).padding(.horizontal, 6)
                TodaysSets(sets: workout.listed(person.id, step.exerciseId))
                Button(Self.logTitle(workout.nextSet(at: line, person.id))) {
                    WKInterfaceDevice.current().play(.click)
                    phone.change { $0.go(line, for: person.id, now: $1) }
                    HealthWorkout.shared.follow(phone.workout)
                    nav.open()
                }
                .buttonStyle(Pill(size: .callout))
                .padding(.top, 4)
            }
        }
        // The routine changed under it and the line is some other exercise now: back to the list, never a blank page.
        .onChange(of: step == nil) { _, gone in
            if gone { nav.path = [.workout] }
        }
    }

    /// The words of the set screen's own button.
    private static func logTitle(_ next: (number: Int, of: Int?)) -> String {
        if let of = next.of { return "Log set \(next.number) of \(of)" }
        return "Log set \(next.number)"
    }
}

/// The same two numbers and the crown, for a set already logged.
struct EditSetView: View {
    let person: WatchPlan.Person
    /// As it was when they opened it. Its place in the list can change meanwhile.
    let opened: WatchPlan.SetFacts
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav
    @State private var chosen: WatchWorkout.Draft.Field?

    private var step: WatchPlan.Step? { phone.workout.step(in: nav.line, person.id) }
    private var fact: WatchPlan.SetFacts? {
        step.flatMap { phone.workout.find(opened, person.id, $0.exerciseId) }
    }

    var body: some View {
        if let step = step, let fact = fact {
            let held = WatchWorkout.Draft(fact)
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(phone.workout.name(of: fact, person.id, step.exerciseId)).font(.headline).foregroundStyle(Color.title).layoutPriority(1)
                    Text(step.name).font(.footnote).foregroundStyle(Color.muted)
                }
                .lineLimit(1)
                .padding(.horizontal, 3)
                NumberBoxes(
                    numbers: Binding(get: { nav.edited ?? held }, set: { nav.edited = $0 }), chosen: $chosen,
                    step: step, person: person, unit: phone.workout.plan?.unit ?? "lb", type: { nav.path.append(.pad($0, of: fact)) })
                HStack(spacing: 6) {
                    Button("Delete") { nav.ask(.deleteSet(fact)) }.buttonStyle(Pill(size: .callout))
                    Button("Save") { save(fact, step) }.buttonStyle(Pill(primary: true, size: .callout)).doubleTap()
                }
            }
            .padding(.horizontal, Fit.side)
            .padding(.bottom, Fit.bottom)
            .ignoresSafeArea(edges: .bottom)
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func save(_ fact: WatchPlan.SetFacts, _ step: WatchPlan.Step) {
        WKInterfaceDevice.current().play(.success)
        // Nothing changed is nothing to send.
        if let draft = nav.edited {
            phone.change { $0.change(fact, of: step, for: person.id, to: draft, now: $1) }
            HealthWorkout.shared.follow(phone.workout)
        }
        nav.back()
    }
}
