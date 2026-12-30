import SwiftUI
import WatchKit

/// Where they are: start, the workout, the exercise, and what hangs off the exercise. Back at the top left
/// always goes up one of these.
@MainActor
final class Nav: ObservableObject {
    enum Route: Hashable { case everyone, find(PickExercise.For), workout, log, detail, edit(WatchPlan.SetFacts), swap, healthOff, ask(Question)
        /// Today's sets of a finished exercise, opened from the workout's list without going to it.
        case sets(WatchWorkout.Line)
        /// Typing one number, of the set to log next or of one already logged.
        case pad(WatchWorkout.Draft.Field, of: WatchPlan.SetFacts?)
    }

    /// Asked on a screen of its own, one step on from where it was tapped. Back is no.
    enum Question: Hashable { case finish, startInstead(routine: Int), dropTimed, deleteSet(WatchPlan.SetFacts) }

    @Published var path: [Route] = []

    // Here, not in the views: a set's own view goes while the wrist is down, and the pad is a screen away.
    /// Numbers they have changed for the set to log next.
    @Published var typed: WatchWorkout.Typed?
    /// Which of the two the crown turns, and for which exercise. Nil is the usual one.
    @Published var chosen: Chosen?
    /// The numbers of the logged set they are correcting.
    @Published var edited: WatchWorkout.Draft?

    struct Chosen: Equatable {
        let spot: String
        let field: WatchWorkout.Draft.Field
    }

    /// The line of the workout's list whose sets are open. A set's screens then work on that exercise, not the one
    /// they are on (WatchWorkout.step(in:)).
    var line: WatchWorkout.Line? {
        for route in path.reversed() { if case .sets(let line) = route { return line } }
        return nil
    }

    /// The exercise they are on, with their workout one step back.
    func open() { path = [.workout, .log] }
    func edit(_ set: WatchPlan.SetFacts) {
        edited = nil
        path.append(.edit(set))
    }
    func forgetNumbers() { (typed, chosen) = (nil, nil) }
    func ask(_ question: Question) { path.append(.ask(question)) }
    func back() { if !path.isEmpty { path.removeLast() } }
}

/// Observes Apple Health for RootView, which doesn't.
private struct WhenHealthIsOff: ViewModifier {
    let say: () -> Void
    @EnvironmentObject private var health: HealthWorkout

    init(_ say: @escaping () -> Void) { self.say = say }

    func body(content: Content) -> some View {
        content.onChange(of: health.shouldSayItIsOff) { _, now in if now { say() } }
    }
}

struct RootView: View {
    @EnvironmentObject private var phone: PhoneLink
    /// Not observed: with every heartbeat the whole stack, Back included, would be made again under a finger.
    private let health = HealthWorkout.shared
    @StateObject private var nav = Nav()
    @ObservedObject private var opening = Opening.shared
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
            } else if WatchWorkout.waitsForPlan(openedAt: opening.since, now: Date().timeIntervalSince1970 * 1000, training: workoutKey != nil) {
                WaitingForPlan()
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
            nav.forgetNumbers()
            if key == nil { nav.path = [] } else { nav.open(); opening.over() }
        }
        .onChange(of: person.map { phone.workout.spot($0.id) }) { nav.forgetNumbers() }
        // In the middle of a workout, and only once the exercise is there to go back to.
        .modifier(WhenHealthIsOff {
            guard workoutKey != nil else { return }
            nav.open()
            nav.path.append(.healthOff)
            health.saidItIsOff()
        })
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
                    case .sets(let line): SetsView(person: person, line: line)
                    case .edit(let set): EditSetView(person: person, opened: set)
                    case .swap: PickExercise(person: person, reason: .swap)
                    case .healthOff: HealthOffView()
                    case .pad(let field, let set): pad(field, set, person)
                    case .ask(let question): ask(question, person)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func pad(_ field: WatchWorkout.Draft.Field, _ set: WatchPlan.SetFacts?, _ person: WatchPlan.Person) -> some View {
        if let step = phone.workout.step(in: nav.line, person.id) {
            let from = set.map { nav.edited ?? WatchWorkout.Draft($0) } ?? phone.workout.numbers(person.id, nav.typed)
            #if DEBUG
            PadView(person: person, step: step, isLogged: set != nil, pad: Demo.typed(.init(field, from: from)))
            #else
            PadView(person: person, step: step, isLogged: set != nil, pad: .init(field, from: from))
            #endif
        }
    }

    // MARK: Questions

    @ViewBuilder
    private func ask(_ question: Nav.Question, _ person: WatchPlan.Person) -> some View {
        let name = phone.workout.places[person.id]?.run?.routineName ?? "your workout"
        switch question {
        case .finish:
            AskView(title: "Finish \(name)?", line: done(person, asksNext: true), yes: "Finish", act: finish)
        case .startInstead(let id):
            AskView(title: "Start \(person.routines.first { $0.id == id }?.name ?? "it")?", line: "\(name.prefix(1).uppercased())\(name.dropFirst()) ends here. \(done(person, asksNext: false))",
                    yes: "Start") { startInstead(id) }
        case .dropTimed:
            AskView(title: "Don’t save this workout?", line: "What you did in it is lost.", yes: "Don’t save", no: "Go back", isLoss: true) {
                WKInterfaceDevice.current().play(.click)
                phone.change { $0.finishTimed(person.id, saving: false, now: $1) }
                health.follow(phone.workout)
            }
        case .deleteSet(let set):
            let name = phone.workout.step(in: nav.line, person.id).map { phone.workout.name(of: set, person.id, $0.exerciseId).lowercased() } ?? "this set"
            AskView(title: "Delete \(name)?", yes: "Delete", no: "Keep it", isLoss: true) { delete(set, person) }
        }
    }

    private func done(_ person: WatchPlan.Person, asksNext: Bool) -> String {
        if phone.workout.places[person.id]?.timed != nil {
            return asksNext ? "Next you choose whether to save it." : "What you’ve done is saved."
        }
        let sets = phone.workout.summary(person.id, now: nowMs()).sets
        return sets == 0 ? "Nothing logged yet." : sets == 1 ? "1 set is saved." : "\(sets) sets are saved."
    }

    private func delete(_ set: WatchPlan.SetFacts, _ person: WatchPlan.Person) {
        // Back to the list of sets it was in.
        let line = nav.line
        if let line = line { nav.path = [.workout, .sets(line)] } else { nav.path = [.workout, .log, .detail] }
        guard let step = phone.workout.step(in: line, person.id) else { return }
        guard let now = phone.workout.find(set, person.id, step.exerciseId) else { return }
        WKInterfaceDevice.current().play(.click)
        phone.change { $0.change(now, of: step, for: person.id, to: nil, now: $1) }
        health.follow(phone.workout)
    }

    // MARK: Finishing

    /// With everything in the routine done there is nothing to ask.
    private func askToFinish() {
        guard let person = person else { return }
        if phone.workout.isAllDone(person.id) { finish() } else { nav.ask(.finish) }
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

/// One question, in the app's own look, with both answers in words.
struct AskView: View {
    let title: String
    var line: String?
    let yes: String
    var no = "Keep going"
    /// What can't be undone isn't the bright one, nor a double tap away.
    var isLoss = false
    let act: () -> Void
    @EnvironmentObject private var nav: Nav

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                VStack(spacing: 2) {
                    Text(title).font(.headline).accessibilityAddTraits(.isHeader)
                    if let line = line { Text(line).font(.footnote).foregroundStyle(Color.muted) }
                }
                .multilineTextAlignment(.center)
                .padding(.bottom, 4)
                Button(yes, action: act).buttonStyle(Pill(primary: !isLoss, warm: isLoss)).doubleTap(!isLoss)
                Button(no) { nav.back() }.buttonStyle(Pill())
            }
            .padding(.horizontal, Fit.isSmall ? 4 : 8)
        }
        .scrollBounceBehavior(.basedOnSize)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Once, after they said no to Apple Health.
struct HealthOffView: View {
    @EnvironmentObject private var nav: Nav

    var body: some View {
        Page {
            VStack(alignment: .leading, spacing: 4) {
                Text("Apple Health is off").font(.headline).accessibilityAddTraits(.isHeader)
                Text("Huddle still works, but the tap when rest is up can come late while your wrist is down.").font(.footnote)
                Text("Turn it on in the iPhone’s Health app: your picture, Apps, Huddle.")
                    .font(.footnote)
                    .foregroundStyle(Color.muted)
            }
            .padding(.horizontal, 6)
            Button("OK") { nav.back() }.buttonStyle(Pill(primary: true)).doubleTap().padding(.top, 4)
        }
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

/// Opened by the iPhone for a workout whose plan is still on its way: a moment, with nothing to read or tap.
struct WaitingForPlan: View {
    var body: some View {
        ProgressView().tint(Color.muted)
    }
}

/// The workout they are in, or one exercise on its own, then their routines, or with none the exercises they do.
struct StartView: View {
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    var body: some View {
        if let person = phone.workout.person {
            let training = phone.workout.isTraining(person.id), several = phone.workout.people.count > 1
            Page {
                if training { now(person) } else { logOne }
                if phone.workout.waiting > 0 { WaitingNote(count: phone.workout.waiting) }
                if !person.routines.isEmpty {
                    Title("Routines").padding(.top, 8)
                    ForEach(person.routines) { routine in
                        if !training || routine.id != phone.workout.places[person.id]?.run?.routineId { row(routine, person, training) }
                    }
                } else if !training {
                    ExerciseLists(person: person, reason: .log)
                }
            }
            .toolbar {
                if several {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { nav.path = [.everyone] } label: { Avatar(person: person) }
                            .buttonStyle(.plain)
                            .accessibilityLabel("\(person.name). Change person")
                    }
                }
            }
            .navigationTitle(several ? "" : "Huddle")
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
        }
        .buttonStyle(Card(color: .editing))
    }

    private var logOne: some View {
        Button { nav.path = [.find(.log)] } label: {
            Label("Log an exercise", systemImage: "plus").labelStyle(Tight()).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(Card(color: .raised, isRound: true))
    }

    private func row(_ routine: WatchPlan.Routine, _ person: WatchPlan.Person, _ training: Bool) -> some View {
        Button {
            if training {
                nav.ask(.startInstead(routine: routine.id))
            } else {
                WKInterfaceDevice.current().play(.start)
                phone.change { $0.start(routine, for: person.id, now: $1) }
            }
        } label: {
            VStack(alignment: .leading, spacing: 1) {
                Text(routine.name).font(.headline).lineLimit(2)
                if let program = routine.nextIn {
                    // While a workout runs, "Now" is the one line in color.
                    Text("Next in \(program)").font(.footnote).foregroundStyle(training ? Color.muted : Color.ready).lineLimit(2)
                } else {
                    Text(Self.detail(routine)).font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
                }
            }
        }
        .buttonStyle(Card())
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
            Page(title: "Who’s logging?") {
                ForEach(phone.workout.people) { person in
                    Button {
                        phone.change { workout, _ in workout.select(person.id) }
                        // The same person again changes nothing else.
                        if phone.workout.isTraining(person.id) { nav.open() } else { nav.path = [] }
                    } label: { row(person, now) }
                    .buttonStyle(Card(color: person.id == phone.workout.person?.id ? .editing : .surface))
                }
            }
        }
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
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
    }
}

// MARK: Finish

struct SummaryView: View {
    let finished: RootView.Finished
    let done: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout

    var body: some View {
        FinishCard(seconds: finished.summary.seconds, line: line, beats: finished.averageHeartRate) {
            if phone.workout.waiting > 0 {
                WaitingNote(count: phone.workout.waiting)
            } else {
                Label(health.saved == .saved ? "Saved to Apple Health" : "Saved", systemImage: "checkmark")
                    .labelStyle(Tight())
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.good)
            }
            Button("Done", action: done).buttonStyle(Pill(primary: true)).doubleTap().padding(.top, 4)
        }
    }

    private var line: String {
        let of = finished.summary
        return "\(of.sets) \(of.sets == 1 ? "set" : "sets") · \(of.exercises) \(of.exercises == 1 ? "exercise" : "exercises")"
    }
}

/// The one card at the end of a workout, timed or not. All of it shows at once, down to the button.
struct FinishCard<Actions: View>: View {
    var title = "Nice work"
    let seconds: Int
    let line: String?
    let beats: Int?
    @ViewBuilder let actions: () -> Actions
    @State private var shown = 0
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        ViewThatFits(in: .vertical) {
            card
            ScrollView { card }
        }
        .navigationBarTitleDisplayMode(.inline)
        // Counts up once.
        .onAppear { withAnimation(still ? nil : .easeOut(duration: 0.4)) { shown = seconds } }
    }

    private var card: some View {
        VStack(spacing: 3) {
            Text(title).font(.headline).foregroundStyle(Color.title).accessibilityAddTraits(.isHeader)
            Text(Say.clock(shown))
                .font(.system(size: Fit.isSmall ? 36 : 42, weight: .bold, design: .rounded).monospacedDigit())
                .contentTransition(.numericText(value: Double(shown)))
                .minimumScaleFactor(0.6)
                .padding(.vertical, -4)
                .accessibilityLabel("Time \(Say.clock(seconds))")
            if let line = line { Text(line).font(.footnote).foregroundStyle(Color.muted) }
            if let beats = beats {
                Label { Text("\(beats) average") } icon: { Image(systemName: "heart.fill").foregroundStyle(Color.heart) }
                    .labelStyle(Tight())
                    .font(.footnote)
                    .foregroundStyle(Color.muted)
                    .accessibilityLabel("Average heart rate \(beats)")
            }
            actions()
        }
        .lineLimit(2)
        .multilineTextAlignment(.center)
        .padding(.horizontal, Fit.isSmall ? 4 : 8)
        .padding(.bottom, 4)
    }
}
