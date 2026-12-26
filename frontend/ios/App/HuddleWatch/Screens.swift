import SwiftUI
import WatchKit

/// Where they are: start, the workout, the exercise, and what hangs off the exercise. Back at the top left
/// always goes up one of these.
@MainActor
final class Nav: ObservableObject {
    enum Route: Hashable { case everyone, find(PickExercise.For), workout, log, detail, edit(Int), swap }

    /// Asked once, over whatever is on screen.
    enum Question: Equatable { case finish, startInstead(routine: Int) }

    @Published var path: [Route] = []
    @Published var question: Question?

    /// The exercise they are on, with their workout one step back.
    func open() { path = [.workout, .log] }
}

struct RootView: View {
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout
    @StateObject private var nav = Nav()
    @State private var finished: Finished?

    /// What the finish screen says, taken the moment before the workout goes.
    struct Finished: Equatable {
        let summary: WatchWorkout.Summary
        let averageHeartRate: Int?
    }

    var body: some View {
        Group {
            if let finished = finished {
                NavigationStack { SummaryView(finished: finished) { self.finished = nil } }
            } else if phone.workout.people.isEmpty {
                ConnectView()
            } else {
                screens
            }
        }
        .foregroundStyle(Color.ink)
        .tint(Color.accent)
        .environmentObject(nav)
        .onChange(of: phone.workout.training.map(\.id)) { _, _ in health.follow(phone.workout) }
        // Started, ended or changed to someone else, here or on the iPhone.
        .onChange(of: workoutKey, initial: true) { _, key in
            if key == nil { nav.path = [] } else { nav.open() }
        }
        #if DEBUG
        .task { await Demo.show(nav) { finish() } }
        #endif
    }

    private var person: WatchPlan.Person? { phone.workout.person }

    private var workoutKey: String? {
        guard let person = person, let place = phone.workout.places[person.id], phone.workout.isTraining(person.id) else { return nil }
        return "\(person.id)-\(place.run?.key ?? "")"
    }

    private var screens: some View {
        NavigationStack(path: $nav.path) {
            StartView().navigationDestination(for: Nav.Route.self) { route in
                if let person = person {
                    switch route {
                    case .everyone: EveryoneView()
                    case .find(let reason): PickExercise(person: person, reason: reason)
                    case .workout: WorkoutView(person: person, finish: askToFinish)
                    case .log: ExerciseView(person: person, finish: askToFinish)
                    case .detail: DetailView(person: person)
                    case .edit(let index): EditSetView(person: person, index: index)
                    case .swap: PickExercise(person: person, reason: .swap)
                    }
                }
            }
        }
        .confirmationDialog(title, isPresented: asking, titleVisibility: .visible, presenting: nav.question) { question in
            switch question {
            case .finish:
                Button("Finish", action: finish)
            case .startInstead(let id):
                Button("Finish and start") { startInstead(id) }
            }
            Button("Keep going", role: .cancel) {}
        } message: { _ in Text(done) }
    }

    // MARK: Finishing

    private var asking: Binding<Bool> { Binding(get: { nav.question != nil }, set: { if !$0 { nav.question = nil } }) }

    private var title: String {
        guard let person = person else { return "" }
        let name = phone.workout.places[person.id]?.run?.routineName ?? "your workout"
        if case .startInstead(let id) = nav.question, let next = person.routines.first(where: { $0.id == id }) {
            return "Finish \(name) and start \(next.name)?"
        }
        return "Finish \(name)?"
    }

    private var done: String {
        guard let person = person else { return "" }
        if phone.workout.places[person.id]?.timed != nil {
            return nav.question == .finish ? "Next you choose whether to save it." : "What you’ve done is saved."
        }
        let sets = phone.workout.summary(person.id, now: nowMs()).sets
        return sets == 0 ? "Nothing logged yet." : sets == 1 ? "1 set is saved." : "\(sets) sets are saved."
    }

    /// With everything in the routine done there is nothing to ask.
    private func askToFinish() {
        guard let person = person else { return }
        if phone.workout.isAllDone(person.id) { finish() } else { nav.question = .finish }
    }

    private func finish() {
        guard let person = person else { return }
        if phone.workout.places[person.id]?.timed != nil {
            // Its own last screen asks whether to save.
            WKInterfaceDevice.current().play(.success)
            phone.change { $0.play(person.id, now: $1) { $0.end($1) } }
            health.follow(phone.workout)
            nav.open()
            return
        }
        let last = phone.workout.training.count == 1
        let done = Finished(
            summary: phone.workout.summary(person.id, now: nowMs()), averageHeartRate: last ? health.averageHeartRate : nil)
        phone.change { $0.finish(person.id, now: $1) }
        health.follow(phone.workout)
        WKInterfaceDevice.current().play(.success)
        if done.summary.sets > 0 { finished = done }
    }

    private func startInstead(_ id: Int) {
        guard let person = person, let routine = person.routines.first(where: { $0.id == id }) else { return }
        WKInterfaceDevice.current().play(.start)
        phone.change { $0.finishAndStart(routine, for: person.id, now: $1) }
        health.follow(phone.workout)
    }
}

// MARK: Start

struct ConnectView: View {
    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "iphone")
                .font(.system(size: 34))
                .foregroundStyle(Color.title)
            Text("Open Huddle on your iPhone").font(.headline)
            Text("Your routines show up here.").font(.footnote).foregroundStyle(Color.muted)
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 8)
    }
}

/// The workout they are in, or one exercise on its own, then their routines.
struct StartView: View {
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        if let person = phone.workout.person {
            let training = phone.workout.isTraining(person.id)
            List {
                Group {
                    if training { now(person) } else { logOne }
                    if !person.routines.isEmpty {
                        Text("Routines")
                            .font(.title3.weight(.bold))
                            .foregroundStyle(Color.title)
                            .listRowBackground(Color.clear)
                            .listRowInsets(EdgeInsets(top: 6, leading: 8, bottom: 0, trailing: 8))
                            .accessibilityAddTraits(.isHeader)
                        ForEach(person.routines) { routine in
                            if !training || routine.id != phone.workout.places[person.id]?.run?.routineId { row(routine, person, training) }
                        }
                    }
                    if phone.workout.waiting > 0 { WaitingNote(count: phone.workout.waiting).listRowBackground(Color.clear) }
                }
            }
            .toolbar {
                if phone.workout.people.count > 1 {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { nav.path = [.everyone] } label: { Avatar(person: person) }
                            .buttonStyle(.plain)
                            .accessibilityLabel("\(person.name). Change person")
                    }
                }
            }
            .navigationTitle { Text(phone.workout.people.count > 1 ? person.name : "Huddle").foregroundStyle(Color.ink) }
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func now(_ person: WatchPlan.Person) -> some View {
        Button { nav.open() } label: {
            HStack {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Now").font(.footnote).foregroundStyle(Color.ready)
                    Text(phone.workout.title(person.id)).font(.headline).lineLimit(2)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.bold)).foregroundStyle(Color.muted)
            }
            .padding(.vertical, 5)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(Color.editing))
    }

    private var logOne: some View {
        Button { nav.path = [.find(.log)] } label: {
            Label("Log an exercise", systemImage: "plus").font(.headline).lineLimit(1).minimumScaleFactor(0.8)
        }
        .listRowBackground(Capsule().fill(Color.raised))
    }

    private func row(_ routine: WatchPlan.Routine, _ person: WatchPlan.Person, _ training: Bool) -> some View {
        Button {
            if training {
                nav.question = .startInstead(routine: routine.id)
            } else {
                WKInterfaceDevice.current().play(.start)
                phone.change { $0.start(routine, for: person.id, now: $1) }
            }
        } label: {
            VStack(alignment: .leading, spacing: 1) {
                Text(routine.name).font(.headline).lineLimit(2)
                Text(Self.detail(routine)).font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
            }
            .padding(.vertical, 5)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(Color.surface))
    }

    private static func detail(_ routine: WatchPlan.Routine) -> String {
        if let play = routine.play { return play.minutes.map { "Timed · \($0) min" } ?? "Timed" }
        if let done = routine.lastDone { return "Last done \(day(done))" }
        return routine.steps.count == 1 ? "1 exercise" : "\(routine.steps.count) exercises"
    }

    private static func day(_ ms: Double) -> String {
        let date = Date(timeIntervalSince1970: ms / 1000), calendar = Calendar.current
        if calendar.isDateInToday(date) { return "today" }
        if calendar.isDateInYesterday(date) { return "yesterday" }
        let days = calendar.dateComponents([.day], from: date, to: Date()).day ?? 0
        return days < 6 ? date.formatted(.dateTime.weekday(.wide)) : date.formatted(.dateTime.month(.abbreviated).day())
    }
}

/// Whose workout this is, and how everyone else's is going.
struct EveryoneView: View {
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { time in
            let now = time.date.timeIntervalSince1970 * 1000
            List(phone.workout.people) { person in
                Button {
                    phone.change { workout, _ in workout.select(person.id) }
                    // The same person again changes nothing else.
                    if phone.workout.isTraining(person.id) { nav.open() } else { nav.path = [] }
                } label: { row(person, now) }
                    .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(person.id == phone.workout.person?.id ? Color.editing : Color.surface))
            }
        }
        .navigationTitle { Text("Who’s logging?").foregroundStyle(Color.title) }
    }

    private func row(_ person: WatchPlan.Person, _ now: Double) -> some View {
        let workout = phone.workout
        let rest = workout.rest(person.id, now: now)
        let isUp = rest?.isUp(now) == true
        let color = isUp ? Color.ready : Color.resting
        return HStack(spacing: 9) {
            Avatar(person: person)
                .padding(4)
                .overlay {
                    if let rest = rest {
                        Circle().stroke(Color.raised, lineWidth: 2.5)
                        Circle().trim(from: 0, to: min(1, rest.elapsed(now) / 1000 / max(1, rest.target)))
                            .stroke(color, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                    }
                }
            VStack(alignment: .leading, spacing: 1) {
                Text(person.name).font(.headline).lineLimit(1)
                Text(workout.places[person.id]?.timed != nil ? workout.title(person.id) : workout.step(person.id)?.name ?? "Not training")
                    .font(.footnote)
                    .foregroundStyle(Color.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            Spacer(minLength: 0)
            if let rest = rest {
                Text(isUp ? "Ready" : Say.clock(Int(rest.elapsed(now) / 1000)))
                    .font(.body.monospacedDigit().weight(.bold))
                    .foregroundStyle(color)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

struct WaitingNote: View {
    let count: Int

    var body: some View {
        Label(
            count == 1 ? "1 set is safe on your Watch. It saves when your iPhone is near."
                : "\(count) sets are safe on your Watch. They save when your iPhone is near.",
            systemImage: "iphone")
            .font(.footnote)
            .foregroundStyle(Color.muted)
    }
}

// MARK: Finish

struct SummaryView: View {
    let finished: RootView.Finished
    let done: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout

    var body: some View {
        FinishCard(stats: stats) {
            if phone.workout.waiting > 0 {
                WaitingNote(count: phone.workout.waiting)
            } else {
                Label(health.saved == .saved ? "Saved to Apple Health" : "Saved", systemImage: "checkmark")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.good)
                    .padding(.vertical, 2)
            }
            Button("Done", action: done).buttonStyle(Pill(primary: true)).doubleTap()
        }
    }

    private var stats: [Stat] {
        let of = finished.summary
        return [
            Stat(of.seconds, "Time", isTime: true), Stat(of.sets, of.sets == 1 ? "Set" : "Sets"),
            Stat(of.exercises, of.exercises == 1 ? "Exercise" : "Exercises")
        ] + (finished.averageHeartRate.map { [Stat($0, "Avg heart")] } ?? [])
    }
}

/// The one card at the end of a workout, timed or not.
struct FinishCard<Actions: View>: View {
    let stats: [Stat]
    @ViewBuilder let actions: () -> Actions

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                LazyVGrid(columns: [GridItem(spacing: 6), GridItem(spacing: 6)], spacing: 6) {
                    ForEach(stats, id: \.label) { $0 }
                }
                actions()
            }
        }
        .navigationTitle { Text("Nice work").foregroundStyle(Color.title) }
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// A number, which counts up once.
struct Stat: View {
    let value: Int
    let label: String
    let isTime: Bool
    @State private var shown = 0
    @Environment(\.accessibilityReduceMotion) private var still

    init(_ value: Int, _ label: String, isTime: Bool = false) {
        (self.value, self.label, self.isTime) = (value, label, isTime)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(isTime ? Say.clock(shown) : "\(shown)")
                .font(.title3.monospacedDigit().weight(.bold))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .contentTransition(.numericText(value: Double(shown)))
            Text(label).font(.footnote).foregroundStyle(Color.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Color.surface, in: RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .combine)
        .onAppear { withAnimation(still ? nil : .easeOut(duration: 0.25)) { shown = value } }
    }
}
