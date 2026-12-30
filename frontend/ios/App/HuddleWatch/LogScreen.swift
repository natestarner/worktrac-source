import SwiftUI
import WatchKit

/// The exercise they are on: the timed routine playing, or the set to log.
struct ExerciseView: View {
    let person: WatchPlan.Person
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @Environment(\.isLuminanceReduced) private var reduced
    @Environment(\.accessibilityReduceMotion) private var still
    @EnvironmentObject private var nav: Nav

    private var dimmed: Bool { isDim(reduced) }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { time in
            let now = time.date.timeIntervalSince1970 * 1000
            let place = phone.workout.places[person.id]
            // With the wrist down watchOS redraws once a second in a workout, and once a minute otherwise.
            let seldom = time.cadence == .minutes
            if let place = place, let run = place.timed?.at(now) {
                if run.isOver {
                    TimedDoneView(person: person, run: run, follows: place.follows == true)
                } else {
                    TimedView(person: person, run: run, place: place, now: now, seldom: seldom, finish: finish)
                }
            } else if let step = phone.workout.step(person.id) {
                let rest = phone.workout.rest(person.id, now: now)
                ZStack {
                    if let rest = rest { ring(rest, now) }
                    if dimmed {
                        DimmedSet(person: person, step: step, draft: phone.workout.numbers(person.id, nav.typed), rest: rest, now: now, seldom: seldom)
                    } else {
                        SetView(person: person, step: step, rest: rest, now: now, finish: finish)
                            .id("\(place?.index ?? 0)-\(step.exerciseId)")
                            .transition(still ? .identity : .asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .opacity))
                    }
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
    }

    private func ring(_ rest: WatchWorkout.Rest, _ now: Double) -> some View {
        let color = rest.isUp(now) ? Color.ready : Color.resting
        return EdgeRing(progress: rest.elapsed(now) / 1000 / max(1, rest.target), color: color.opacity(dimmed ? 0.6 : 1), dimmed: dimmed)
            .animation(still ? nil : .easeInOut(duration: 0.25), value: rest.isUp(now))
    }
}

/// One set: the exercise, its two numbers, Log set and the way on. Resting adds a clock and moves nothing.
struct SetView: View {
    let person: WatchPlan.Person
    let step: WatchPlan.Step
    let rest: WatchWorkout.Rest?
    let now: Double
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var justLogged = false
    @ScaledMetric(relativeTo: .body) private var onWidth = Fit.isSmall ? 52.0 : 62.0

    private var workout: WatchWorkout { phone.workout }

    var body: some View {
        // Text this large doesn't fit one screen: Log set still does, and the way on is just below it.
        if textSize.isAccessibilitySize {
            ScrollView {
                VStack(spacing: 6) {
                    header
                    boxes.frame(height: 62)
                    logButton
                    onButton
                }
                .padding(.horizontal, 8)
            }
        } else {
            VStack(spacing: 0) {
                header.frame(height: Self.headerHeight, alignment: .bottom)
                boxes.frame(maxHeight: .infinity).padding(.top, Fit.isSmall ? 3 : 6).padding(.bottom, Fit.isSmall ? 5 : 7)
                HStack(spacing: 6) {
                    logButton
                    onButton.frame(width: hasOn ? onWidth : 0)
                }
            }
            .padding(.horizontal, Fit.side)
            .padding(.bottom, Fit.bottom)
            .ignoresSafeArea(edges: .bottom)
        }
    }

    /// Always the same height, so nothing below it moves when the rest starts.
    private static let headerHeight: CGFloat = Fit.isSmall ? 38 : 48

    // MARK: The exercise, and one line under it

    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 5) {
                if workout.training.count > 1 {
                    Button { nav.path.append(.everyone) } label: { Avatar(person: person, size: 22) }
                        .accessibilityLabel("\(person.name). Change person")
                }
                Button { nav.path.append(.detail) } label: {
                    HStack(spacing: 4) {
                        Text(step.name).font(hasStatus ? .headline : .title3.weight(.semibold)).lineLimit(hasStatus ? 1 : 2).minimumScaleFactor(hasStatus ? 0.85 : 0.75)
                        Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.muted)
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .accessibilityLabel(step.name)
                .accessibilityHint("Shows its drawing, notes and today’s sets")
            }
            if hasStatus { status }
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 3)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var undoable: WatchSet? { workout.undoableNow(person.id, now: now) }
    /// Never done, and no target: the weight is asked for before anything is logged (WatchWorkout.draft).
    private var asksWeight: Bool { numbers.needsWeight }
    private var hasStatus: Bool { rest != nil || undoable != nil || asksWeight }

    private var status: some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            if let rest = rest {
                let seconds = Int(rest.elapsed(now) / 1000), isUp = rest.isUp(now)
                Text(isUp ? "Ready" : Say.clock(seconds))
                    .font(.title3.monospacedDigit().weight(.bold))
                    .foregroundStyle(isUp ? Color.ready : Color.resting)
                Text(isUp ? "+\(Say.clock(seconds - Int(rest.target)))" : "of \(Say.clock(Int(rest.target)))")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(Color.muted)
            } else if undoable != nil {
                Text("Set \(workout.setNumber(person.id) - 1) logged").font(.footnote).foregroundStyle(Color.muted)
            } else {
                // The iPhone's own words, under its Log set. Here the line under the name is the one there is.
                Text("Enter 0 for bodyweight").font(.footnote).foregroundStyle(Color.muted)
            }
            Spacer(minLength: 0)
            if undoable != nil {
                Button("Undo", action: undo)
                    .font(.footnote.weight(.bold))
                    .padding(.leading, 12)
                    .contentShape(Rectangle())
                    .accessibilityLabel("Undo set")
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }

    // MARK: The numbers and the buttons

    private var numbers: WatchWorkout.Draft { workout.numbers(person.id, nav.typed) }

    private var boxes: some View {
        let spot = workout.spot(person.id)
        return NumberBoxes(
            numbers: Binding(get: { numbers }, set: { nav.typed = .init(spot: spot, draft: $0) }),
            chosen: Binding(get: { nav.chosen?.spot == spot ? nav.chosen?.field : nil }, set: { nav.chosen = $0.map { .init(spot: spot, field: $0) } }),
            step: step, person: person, unit: workout.plan?.unit ?? "lb", type: { nav.path.append(.pad($0, of: nil)) },
            // Never done before: the weight is the one to set.
            startsAtWeight: asksWeight || (!step.bodyweight && !step.hold && numbers.weight == 0))
    }

    private var logButton: some View {
        Button(action: log) {
            if justLogged {
                Label("Logged", systemImage: "checkmark").labelStyle(Tight())
            } else if asksWeight {
                // As the iPhone's Log set reads until there is a weight to log.
                Text("Enter a weight")
            } else if let of = workout.goal(person.id) {
                let set = workout.setNumber(person.id)
                ViewThatFits(in: .horizontal) {
                    Text("Log set \(set) of \(of)")
                    Text("Log set \(set)/\(of)")
                }
                .accessibilityLabel("Log set \(set) of \(of)")
            } else {
                Text("Log set \(workout.setNumber(person.id))")
            }
        }
        .buttonStyle(Pill(primary: !workout.isDone(person.id) && !asksWeight))
        .doubleTap(!workout.isDone(person.id) && !asksWeight)
        .disabled(asksWeight)
    }

    private var on: (title: String, act: () -> Void)? {
        let logged = workout.setNumber(person.id) > 1
        if let index = workout.nextIndex(person.id) {
            return (logged || workout.places[person.id]?.exercise != nil ? "Next" : "Skip", { go(to: index) })
        }
        if workout.routine(person.id) != nil { return ("Finish", finish) }
        return logged ? ("Next", { nav.path.append(.find(.next)) }) : nil
    }

    private var hasOn: Bool { on != nil }

    @ViewBuilder
    private var onButton: some View {
        if let on = on {
            Button(on.title, action: on.act)
                .buttonStyle(Pill(primary: workout.isDone(person.id), size: .callout))
                .doubleTap(workout.isDone(person.id))
                .accessibilityLabel(on.title == "Finish" ? "Finish workout" : on.title == "Skip" ? "Skip this exercise" : "Next exercise")
        }
    }

    private func log() {
        guard !justLogged else { return } // two taps on one set
        let set = numbers
        guard !set.needsWeight else { return } // never a number that isn't on screen
        WKInterfaceDevice.current().play(.success)
        justLogged = true
        nav.typed = nil
        withAnimation(still ? nil : .easeOut(duration: 0.2)) { phone.change { $0.log(set, for: person.id, now: $1) } }
        HealthWorkout.shared.follow(phone.workout)
        Task {
            try? await Task.sleep(for: .milliseconds(700))
            justLogged = false
        }
    }

    private func undo() {
        WKInterfaceDevice.current().play(.click)
        nav.typed = nil
        withAnimation(still ? nil : .easeOut(duration: 0.2)) { phone.change { workout, _ in workout.undo(person.id) } }
        HealthWorkout.shared.follow(phone.workout)
    }

    private func go(to index: Int) {
        WKInterfaceDevice.current().play(.click)
        withAnimation(still ? nil : .easeOut(duration: 0.22)) { phone.change { $0.go(to: index, for: person.id, now: $1) } }
        HealthWorkout.shared.follow(phone.workout)
    }
}

/// Weight, and reps or time. A tap chooses one and the crown changes it. Another tap types it.
struct NumberBoxes: View {
    @Binding var numbers: WatchWorkout.Draft
    @Binding var chosen: WatchWorkout.Draft.Field?
    let step: WatchPlan.Step
    let person: WatchPlan.Person
    let unit: String
    let type: (WatchWorkout.Draft.Field) -> Void
    var startsAtWeight = false
    @State private var crown = 0.0
    @State private var turned = 0
    @FocusState private var focused: Bool
    @Environment(\.accessibilityReduceMotion) private var still

    private typealias Field = WatchWorkout.Draft.Field
    private var editing: Field { chosen ?? (step.hold ? .seconds : .reps) }

    var body: some View {
        // The weight has the longer number.
        Shares(first: 0.54, spacing: 6) {
            box(.weight, step.bodyweight ? "\(unit) added" : unit, "Weight", numbers.weight)
            if step.hold {
                box(.seconds, "hold", "Time", Double(numbers.seconds))
            } else {
                box(.reps, "reps", "Reps", Double(numbers.reps))
            }
        }
        .focusable()
        .focused($focused)
        .digitalCrownRotation(
            $crown, from: -100_000, through: 100_000, by: 1, sensitivity: .medium, isContinuous: true, isHapticFeedbackEnabled: true)
        .digitalCrownAccessory(.hidden)
        .onChange(of: crown) { _, value in
            let to = Int(value.rounded())
            guard to != turned else { return }
            change(by: to - turned)
            turned = to
        }
        .onAppear {
            focused = true
            if chosen == nil, startsAtWeight { chosen = .weight }
        }
    }

    private func box(_ which: Field, _ unit: String, _ label: String, _ amount: Double) -> some View {
        let on = editing == which, value = numbers.shown(which)
        return Button {
            if on { type(which) }
            chosen = which
            focused = true
        } label: {
            VStack(spacing: Fit.isSmall ? -4 : -2) {
                Text(value)
                    .font(.system(size: Fit.isSmall ? 28 : 32, weight: .bold, design: .rounded).monospacedDigit())
                    .contentTransition(.numericText(value: amount))
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    // A long number shrinks, and its unit stays level with the other box's.
                    .frame(height: Fit.isSmall ? 34 : 38)
                HStack(spacing: 4) {
                    Text(unit).font(.footnote).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.7)
                    if on { Image(systemName: "circle.grid.3x3.fill").font(.system(size: Fit.isSmall ? 8 : 9)).foregroundStyle(Color.title) }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(.horizontal, 6)
            .background(Color.quiet, in: RoundedRectangle(cornerRadius: 18))
            .overlay { if on { RoundedRectangle(cornerRadius: 18).strokeBorder(Color.title, lineWidth: 1.5) } }
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue("\(value) \(unit)")
        .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
        .accessibilityHint(on ? "Opens a number pad" : "Chooses it")
        .accessibilityAdjustableAction { direction in
            chosen = which
            change(by: direction == .increment ? 1 : -1)
        }
    }

    private func change(by amount: Int) {
        withAnimation(still ? nil : .snappy(duration: 0.12)) { numbers = numbers.turned(editing, by: amount, for: person) }
    }
}

/// Any number, typed. Nothing is saved here: Done puts it in its box.
struct PadView: View {
    let person: WatchPlan.Person
    let step: WatchPlan.Step
    /// A set being corrected, not the one to log next.
    let isLogged: Bool
    @State var pad: WatchWorkout.Pad
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var nav: Nav

    private static let gap: CGFloat = 4

    var body: some View {
        VStack(spacing: Fit.isSmall ? 3 : 5) {
            number.frame(height: Fit.isSmall ? 22 : 28)
            GeometryReader { space in
                let row = (space.size.height - Self.gap * 3) / 4
                HStack(spacing: Self.gap) {
                    VStack(spacing: Self.gap) {
                        ForEach(["123", "456", "789", pad.field == .weight ? ".0 " : " 0 "].map(Array.init), id: \.self) { keys in
                            HStack(spacing: Self.gap) { ForEach(keys.indices, id: \.self) { key(keys[$0]) } }
                        }
                    }
                    VStack(spacing: Self.gap) {
                        Button { pad.delete() } label: { Image(systemName: "delete.left").font(.system(size: 17, weight: .semibold)) }
                            .buttonStyle(Key())
                            .frame(height: row)
                            .accessibilityLabel("Delete")
                        Button("Done", action: done)
                            .buttonStyle(Key(primary: true))
                            .doubleTap(pad.draft != nil)
                            .disabled(pad.draft == nil)
                            .opacity(pad.draft == nil ? 0.4 : 1)
                    }
                    .frame(width: (space.size.width - Self.gap * 3) / 4)
                }
            }
        }
        .padding(.horizontal, Fit.side - 5)
        .padding(.bottom, Fit.bottom - 4)
        .ignoresSafeArea(edges: .bottom)
        .navigationBarTitleDisplayMode(.inline)
        // Moved on from the iPhone: the number was for the exercise before. Not when it is for a set of a line of
        // the workout's list, which isn't the exercise they are on.
        .onChange(of: phone.workout.spot(person.id)) { if nav.line == nil { nav.back() } }
    }

    private var unit: String {
        let weight = phone.workout.plan?.unit ?? "lb"
        switch pad.field {
        case .weight: return step.bodyweight ? "\(weight) added" : weight
        case .reps: return "reps"
        case .seconds: return pad.means.map { "is \($0)" } ?? "hold"
        }
    }

    private var number: some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            Text(pad.shown)
                .font(.system(size: Fit.isSmall ? 24 : 30, weight: .bold, design: .rounded).monospacedDigit())
                // Still the one from before.
                .foregroundStyle(pad.isEmpty ? Color.muted : Color.ink)
            Text(unit).font(.footnote).foregroundStyle(Color.muted)
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func key(_ key: Character) -> some View {
        if key == " " {
            Color.clear
        } else {
            Button(String(key)) { pad.press(key) }.buttonStyle(Key()).accessibilityLabel(key == "." ? "Point" : String(key))
        }
    }

    private func done() {
        guard let draft = pad.draft else { return }
        if isLogged { nav.edited = draft } else { nav.typed = .init(spot: phone.workout.spot(person.id), draft: draft) }
        nav.back()
    }

    private struct Key: ButtonStyle {
        var primary = false

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .font(.system(size: primary ? (Fit.isSmall ? 12 : 15) : Fit.isSmall ? 18 : 21, weight: primary ? .bold : .semibold, design: primary ? .default : .rounded))
                .fixedSize() // "Done" is cut off rather than shrunk on the small Watches
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .foregroundStyle(primary ? Color.white : Color.ink)
                .background(primary ? Color.accent : Color.raised, in: RoundedRectangle(cornerRadius: 13))
                .contentShape(Rectangle())
                .opacity(configuration.isPressed ? 0.6 : 1)
        }
    }
}

/// Two views side by side, the first with its share of the width.
struct Shares: Layout {
    let first: CGFloat
    let spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { proposal.replacingUnspecifiedDimensions() }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        for (i, view) in subviews.enumerated() {
            let width = (bounds.width - spacing) * (i == 0 ? first : 1 - first)
            view.place(at: CGPoint(x: x, y: bounds.minY), proposal: ProposedViewSize(width: width, height: bounds.height))
            x += width + spacing
        }
    }
}

/// Wrist down: the exercise and the one number they need.
struct DimmedSet: View {
    let person: WatchPlan.Person
    let step: WatchPlan.Step
    let draft: WatchWorkout.Draft
    let rest: WatchWorkout.Rest?
    let now: Double
    let seldom: Bool
    @EnvironmentObject private var phone: PhoneLink

    private var setLine: String {
        let set = "Set \(phone.workout.setNumber(person.id))"
        return phone.workout.goal(person.id).map { "\(set) of \($0)" } ?? set
    }

    var body: some View {
        let set = draft.said(hold: step.hold)
        if let rest = rest, !rest.isUp(now) {
            if seldom {
                DimmedCard(title: step.name, number: Date(timeIntervalSince1970: rest.upAt / 1000).formatted(date: .omitted, time: .shortened),
                           line: "Rest is up", color: .resting)
            } else {
                DimmedCard(title: step.name, number: Say.clock(Int(rest.elapsed(now) / 1000)), line: "Next: \(set)", color: .resting)
            }
        } else {
            DimmedCard(title: step.name, number: set, line: setLine, color: rest == nil ? .ink : .ready)
        }
    }
}

struct DimmedCard: View {
    let title: String
    let number: String
    let line: String
    let color: Color

    var body: some View {
        VStack(spacing: 2) {
            Text(title).font(.headline).foregroundStyle(Color.muted).lineLimit(2)
            Text(number)
                .font(.system(size: 50, weight: .semibold, design: .rounded).monospacedDigit())
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            Text(line).font(.footnote).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.7)
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
