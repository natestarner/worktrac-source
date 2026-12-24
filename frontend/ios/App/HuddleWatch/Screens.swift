import SwiftUI
import WatchKit

struct RootView: View {
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout
    @State private var finished: Finished?

    /// What the finish screen says, taken the moment before the workout goes.
    struct Finished: Equatable {
        let name: String
        let summary: WatchWorkout.Summary
        let averageHeartRate: Int?
    }

    var body: some View {
        Group {
            if let finished = finished {
                SummaryView(finished: finished) { self.finished = nil }
            } else if phone.workout.people.isEmpty {
                ConnectView()
            } else if let person = phone.workout.person, phone.workout.routine(person.id) != nil {
                TrainingView(person: person) { finish(person) }
            } else {
                NavigationStack { RoutinesView() }
            }
        }
        .foregroundStyle(Color.ink)
        #if DEBUG
        .onAppear { if Demo.screen == "summary", let person = phone.workout.person { finish(person) } }
        #endif
        .onChange(of: phone.workout.training.map(\.id)) { _, _ in health.follow(phone.workout) }
    }

    private func finish(_ person: WatchPlan.Person) {
        let last = phone.workout.training.count == 1
        let done = Finished(
            name: phone.workout.routine(person.id)?.name ?? "Workout",
            summary: phone.workout.summary(person.id, now: nowMs()),
            averageHeartRate: last ? health.averageHeartRate : nil)
        phone.change { $0.finish(person.id, now: $1) }
        health.follow(phone.workout)
        WKInterfaceDevice.current().play(.success)
        if done.summary.sets > 0 { finished = done }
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

struct RoutinesView: View {
    @EnvironmentObject private var phone: PhoneLink
    @State private var asking: WatchPlan.Routine?

    var body: some View {
        let person = phone.workout.person
        List {
            ForEach(person?.routines ?? []) { routine in
                Button { choose(routine, person) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(routine.name).font(.headline).lineLimit(2)
                        Text(routine.steps.count == 1 ? "1 exercise" : "\(routine.steps.count) exercises")
                            .font(.footnote)
                            .foregroundStyle(Color.muted)
                    }
                    .padding(.vertical, 6)
                }
                .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(Color.surface))
            }
            if person?.routines.isEmpty ?? true {
                Text("No routines yet. Make one in Huddle on your iPhone.")
                    .font(.footnote)
                    .foregroundStyle(Color.muted)
                    .listRowBackground(Color.clear)
            }
            if phone.workout.waiting > 0 { WaitingNote(count: phone.workout.waiting).listRowBackground(Color.clear) }
        }
        .navigationTitle { Text("Routines").foregroundStyle(Color.title) }
        .toolbar {
            if phone.workout.people.count > 1, let person = person {
                ToolbarItem(placement: .topBarLeading) {
                    NavigationLink { EveryoneView() } label: { Avatar(person: person) }
                        .buttonStyle(.plain)
                }
            }
        }
        .sheet(item: $asking) { routine in WhoView(routine: routine) { asking = nil } }
    }

    private func choose(_ routine: WatchPlan.Routine, _ person: WatchPlan.Person?) {
        guard let person = person else { return }
        if routine.family {
            asking = routine
        } else {
            WKInterfaceDevice.current().play(.start)
            phone.change { $0.start(routine, for: [person.id], now: $1) }
        }
    }
}

struct WhoView: View {
    let routine: WatchPlan.Routine
    let done: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @State private var picked: Set<Int> = []

    /// Only people who have this routine too.
    private var people: [WatchPlan.Person] {
        phone.workout.people.filter { $0.routines.contains { $0.id == routine.id } }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                ForEach(people) { person in
                    let on = picked.contains(person.id)
                    Button { picked.formSymmetricDifference([person.id]) } label: {
                        HStack(spacing: 8) {
                            Avatar(person: person)
                            Text(person.name).font(.headline).lineLimit(1)
                            Spacer(minLength: 0)
                            Image(systemName: on ? "checkmark.circle.fill" : "circle")
                                .font(.title3)
                                .foregroundStyle(on ? Color.title : Color.muted)
                        }
                        .padding(.horizontal, 10)
                        .frame(minHeight: 44)
                        .background(Color.surface, in: RoundedRectangle(cornerRadius: 16))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
                Button(picked.count > 1 ? "Start for \(picked.count)" : "Start") {
                    let ids = people.map(\.id).filter(picked.contains)
                    WKInterfaceDevice.current().play(.start)
                    phone.change { $0.start(routine, for: ids, now: $1) }
                    done()
                }
                .buttonStyle(Pill(primary: true))
                .disabled(picked.isEmpty)
                .opacity(picked.isEmpty ? 0.5 : 1)
                .padding(.top, 4)
            }
        }
        .navigationTitle("Who’s in?")
        .onAppear { picked = Set([phone.workout.person?.id].compactMap { $0 }) }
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

// MARK: Training

/// Controls to the left, the set in the middle, everyone to the right.
struct TrainingView: View {
    let person: WatchPlan.Person
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @State private var page = Page.now

    enum Page { case controls, now, everyone }

    var body: some View {
        TabView(selection: $page) {
            ControlsView(person: person, finish: finish) { page = .now }.tag(Page.controls)
            NowView(person: person, finish: finish).id(person.id).tag(Page.now)
            if phone.workout.people.count > 1 {
                EveryoneView { page = .now }.tag(Page.everyone)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        #if DEBUG
        .onAppear {
            switch Demo.screen {
            case "controls": page = .controls
            case "everyone": page = .everyone
            default: break
            }
        }
        #endif
    }
}

/// The rest while there is one, otherwise the set. Checked once a second, and drawn less with the wrist down.
struct NowView: View {
    let person: WatchPlan.Person
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { time in
            let now = time.date.timeIntervalSince1970 * 1000
            if let rest = phone.workout.rest(person.id, now: now) {
                RestView(person: person, rest: rest, now: now)
            } else {
                // Named by the set it is for, so its numbers are filled in afresh for each one.
                SetView(person: person, finish: finish)
                    .id("\(phone.workout.places[person.id]?.index ?? 0)-\(phone.workout.setNumber(person.id))")
            }
        }
    }
}

struct SetView: View {
    let person: WatchPlan.Person
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @State private var draft: WatchWorkout.Draft?
    @State private var editing = Field.count
    @State private var crown = 0.0
    @State private var turned = 0
    @FocusState private var focused: Bool

    enum Field { case weight, count }

    var body: some View {
        let workout = phone.workout
        if let step = workout.step(person.id) {
            let now = draft ?? workout.draft(person.id)
            VStack(alignment: .leading, spacing: 6) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(step.name).font(.headline).lineLimit(1).minimumScaleFactor(0.75)
                    Text(subtitle(step)).font(.footnote).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.8)
                }
                HStack(spacing: 6) {
                    field(.weight, Say.weight(now.weight), step.bodyweight ? "\(workout.plan?.unit ?? "lb") added" : workout.plan?.unit ?? "lb", "Weight")
                    if step.hold {
                        field(.count, Say.clock(now.seconds), "hold", "Time")
                    } else {
                        field(.count, "\(now.reps)", "reps", "Reps")
                    }
                }
                HStack(spacing: 6) {
                    Button("Log set") { log(now) }
                        .buttonStyle(Pill(primary: true))
                    if let next = workout.nextIndex(person.id) {
                        Button { phone.change { $0.go(to: next, for: person.id, now: $1) } } label: { Image(systemName: "arrow.right") }
                            .buttonStyle(Pill())
                            .frame(width: 48)
                            .accessibilityLabel("Next exercise")
                    } else if workout.setNumber(person.id) > 1 {
                        Button(action: finish) { Image(systemName: "flag.checkered") }
                            .buttonStyle(Pill())
                            .frame(width: 48)
                            .accessibilityLabel("Finish workout")
                    }
                }
            }
            .padding(.horizontal, 4)
            .focusable()
            .focused($focused)
            .digitalCrownRotation(
                $crown, from: -100_000, through: 100_000, by: 1, sensitivity: .medium, isContinuous: true,
                isHapticFeedbackEnabled: true)
            .onChange(of: crown) { _, value in turn(to: Int(value.rounded()), step) }
            .onAppear { focused = true }
        }
    }

    private func subtitle(_ step: WatchPlan.Step) -> String {
        let number = phone.workout.setNumber(person.id)
        let set = "Set \(number)"
        if !step.last.isEmpty {
            let last = step.last[min(number, step.last.count) - 1]
            return "\(set) · Last time \(Say.set(weight: last.weight, reps: last.reps, seconds: last.seconds))"
        }
        return step.target.map { "\(set) · Target \($0)" } ?? set
    }

    private func field(_ which: Field, _ value: String, _ unit: String, _ label: String) -> some View {
        let on = editing == which
        return Button { editing = which } label: {
            VStack(spacing: 0) {
                Text(value)
                    .font(.system(size: 36, weight: .bold).monospacedDigit())
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(unit).font(.footnote).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.7)
            }
            .frame(maxWidth: .infinity, minHeight: 70)
            .padding(.horizontal, 4)
            .background(on ? Color.editing : Color.surface, in: RoundedRectangle(cornerRadius: 18))
            .overlay { if on { RoundedRectangle(cornerRadius: 18).strokeBorder(Color.title, lineWidth: 2.5) } }
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue("\(value) \(unit)")
        .accessibilityAdjustableAction { direction in
            editing = which
            guard let step = phone.workout.step(person.id) else { return }
            change(by: direction == .increment ? 1 : -1, step)
        }
    }

    private func turn(to value: Int, _ step: WatchPlan.Step) {
        guard value != turned else { return }
        change(by: value - turned, step)
        turned = value
    }

    private func change(by amount: Int, _ step: WatchPlan.Step) {
        var new = draft ?? phone.workout.draft(person.id)
        switch editing {
        case .weight: new.weight = min(WatchWorkout.maxWeight, max(0, new.weight + Double(amount) * person.weightStep))
        case .count where step.hold: new.seconds = max(1, new.seconds + amount * person.secondsStep)
        case .count: new.reps = max(0, new.reps + amount)
        }
        draft = new
    }

    private func log(_ set: WatchWorkout.Draft) {
        WKInterfaceDevice.current().play(.success)
        phone.change { $0.log(set, for: person.id, now: $1) }
        HealthWorkout.shared.follow(phone.workout)
    }
}

struct RestView: View {
    let person: WatchPlan.Person
    let rest: WatchWorkout.Rest
    let now: Double
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        let isUp = rest.isUp(now)
        let seconds = Int(rest.elapsed(now) / 1000)
        let color = isUp ? Color.ready : Color.resting
        ZStack {
            EdgeRing(progress: Double(seconds) / max(1, rest.target), color: color.opacity(dimmed ? 0.5 : 1), dimmed: dimmed)
            VStack(spacing: 2) {
                Text(isUp ? "Ready" : "Rest").font(.headline).foregroundStyle(color)
                if dimmed && !isUp {
                    // Redrawn about once a minute with the wrist down, so a time that stays true.
                    Text("Ready at").font(.footnote).foregroundStyle(Color.muted)
                    Text(Date(timeIntervalSince1970: rest.upAt / 1000), style: .time)
                        .font(.system(size: 40, weight: .medium).monospacedDigit())
                        .minimumScaleFactor(0.6)
                } else {
                    Text(Say.clock(seconds)).font(.system(size: 54, weight: .bold).monospacedDigit())
                    Text(isUp ? "+\(Say.clock(seconds - Int(rest.target)))" : "of \(Say.clock(Int(rest.target)))")
                        .font(.footnote.monospacedDigit().weight(.semibold))
                        .foregroundStyle(isUp ? Color.heart : Color.muted)
                }
                Text(next).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7).padding(.top, 2)
                if !dimmed {
                    HStack(spacing: 6) {
                        if phone.workout.undoable(person.id) != nil {
                            Button {
                                WKInterfaceDevice.current().play(.click)
                                phone.change { workout, _ in workout.undo(person.id) }
                                health.follow(phone.workout)
                            } label: { Label("Undo", systemImage: "arrow.uturn.backward").labelStyle(.iconOnly) }
                                .buttonStyle(Pill(height: 38))
                                .frame(width: 48)
                        }
                        Button("Set \(phone.workout.setNumber(person.id))") {
                            phone.change { $0.endRest(person.id, now: $1) }
                            health.follow(phone.workout)
                        }
                        .buttonStyle(Pill(primary: isUp, height: 38))
                    }
                    .padding(.top, 4)
                }
            }
            .padding(.horizontal, 14)
            .padding(.top, 8)
        }
        .overlay(alignment: .topLeading) {
            if let beats = health.heartRate, !dimmed {
                Label("\(beats)", systemImage: "heart.fill")
                    .font(.footnote.monospacedDigit().weight(.semibold))
                    .labelStyle(HeartLabel())
                    .padding(.leading, 14)
                    .accessibilityLabel("Heart rate \(beats)")
            }
        }
    }

    private var next: String {
        let draft = phone.workout.draft(person.id)
        let hold = phone.workout.step(person.id)?.hold == true
        return "Next \(Say.set(weight: draft.weight, reps: draft.reps, seconds: hold ? draft.seconds : nil))"
    }
}

private struct HeartLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 3) {
            configuration.icon.foregroundStyle(Color.heart)
            configuration.title
        }
    }
}

// MARK: Beside the set

struct EveryoneView: View {
    /// After choosing someone, when it isn't a pushed screen that closes itself.
    var chosen: (() -> Void)?
    @EnvironmentObject private var phone: PhoneLink
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { time in
            let now = time.date.timeIntervalSince1970 * 1000
            List(phone.workout.people) { person in
                Button {
                    phone.change { workout, _ in workout.select(person.id) }
                    if let chosen = chosen { chosen() } else { dismiss() }
                } label: { row(person, now) }
                    .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(Color.surface))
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
                Text(workout.step(person.id) == nil ? "Not training" : rest != nil && !isUp ? "Resting" : "Set \(workout.setNumber(person.id))")
                    .font(.footnote)
                    .foregroundStyle(Color.muted)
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

struct ControlsView: View {
    let person: WatchPlan.Person
    let finish: () -> Void
    let back: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @State private var choosing = false
    @State private var ending = false

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                Text(phone.workout.routine(person.id)?.name ?? "")
                    .font(.headline)
                    .foregroundStyle(Color.title)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button { choosing = true } label: { Label("Exercises", systemImage: "list.bullet") }
                    .buttonStyle(Pill())
                if phone.workout.undoable(person.id) != nil {
                    Button {
                        WKInterfaceDevice.current().play(.click)
                        phone.change { workout, _ in workout.undo(person.id) }
                        HealthWorkout.shared.follow(phone.workout)
                        back()
                    } label: { Label("Undo set", systemImage: "arrow.uturn.backward") }
                        .buttonStyle(Pill())
                }
                Button { ending = true } label: { Label("Finish", systemImage: "flag.checkered") }
                    .buttonStyle(Pill(primary: true))
                if phone.workout.waiting > 0 { WaitingNote(count: phone.workout.waiting).padding(.top, 4) }
            }
        }
        .confirmationDialog("Finish \(person.name)’s workout?", isPresented: $ending, titleVisibility: .visible) {
            Button("Finish", action: finish)
            Button("Keep going", role: .cancel) {}
        }
        .sheet(isPresented: $choosing) { exercises }
    }

    private var exercises: some View {
        let place = phone.workout.places[person.id]
        let steps = phone.workout.routine(person.id)?.steps ?? []
        return List(steps.indices, id: \.self) { i in
            Button {
                phone.change { $0.go(to: i, for: person.id, now: $1) }
                choosing = false
                back()
            } label: {
                HStack {
                    Text(steps[i].name).font(i == place?.index ? .headline : .body).lineLimit(2)
                    Spacer(minLength: 0)
                    if place?.logged.contains(i) == true {
                        Image(systemName: "checkmark").foregroundStyle(Color.good).accessibilityLabel("Done")
                    }
                }
            }
            .listRowBackground(RoundedRectangle(cornerRadius: 17).fill(i == place?.index ? Color.editing : Color.surface))
        }
    }
}

// MARK: Finish

struct SummaryView: View {
    let finished: RootView.Finished
    let done: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                Text(finished.name)
                    .font(.headline)
                    .foregroundStyle(Color.title)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                LazyVGrid(columns: [GridItem(spacing: 6), GridItem(spacing: 6)], spacing: 6) {
                    stat(Say.clock(finished.summary.seconds), "Time")
                    stat("\(finished.summary.sets)", finished.summary.sets == 1 ? "Set" : "Sets")
                    stat("\(finished.summary.exercises)", finished.summary.exercises == 1 ? "Exercise" : "Exercises")
                    if let beats = finished.averageHeartRate { stat("\(beats)", "Avg heart") }
                }
                if phone.workout.waiting > 0 {
                    WaitingNote(count: phone.workout.waiting)
                } else {
                    Label(health.saved == .saved ? "Saved · Added to Health" : "Saved", systemImage: "checkmark")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.good)
                        .padding(.vertical, 4)
                }
                Button("Done", action: done).buttonStyle(Pill(primary: true))
            }
        }
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(value).font(.title3.monospacedDigit().weight(.bold)).lineLimit(1).minimumScaleFactor(0.7)
            Text(label).font(.footnote).foregroundStyle(Color.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(Color.surface, in: RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .combine)
    }
}
