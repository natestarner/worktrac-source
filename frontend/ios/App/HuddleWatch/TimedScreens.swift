import SwiftUI
import WatchKit

/// A timed routine, playing. The clock is TimedRun's; the wrist is tapped at each change by HealthWorkout.
/// With other people in it, it is moved on from another device and only shown here.
struct TimedView: View {
    let person: WatchPlan.Person
    let run: TimedRun
    let place: WatchWorkout.Place
    let now: Double
    let seldom: Bool
    let finish: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout
    @EnvironmentObject private var nav: Nav
    @Environment(\.isLuminanceReduced) private var dimmed

    private var follows: Bool { place.follows == true }
    private var isWork: Bool { run.segment.kind == .step }

    var body: some View {
        let color = isWork ? Color.title : Color.resting
        ZStack {
            EdgeRing(progress: run.progress(now) ?? 0, color: color.opacity(dimmed ? 0.6 : 1), dimmed: dimmed)
            if dimmed { DimmedCard(title: title, number: dimmedNumber, line: dimmedLine, color: isWork ? .ink : .resting) } else { playing(color) }
        }
    }

    private func playing(_ color: Color) -> some View {
        VStack(spacing: 0) {
            Button { nav.path.append(.detail) } label: {
                HStack(spacing: 4) {
                    Text(title).font(.headline).foregroundStyle(isWork ? Color.ink : color).lineLimit(1).minimumScaleFactor(0.7)
                    if isWork { Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.muted) }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!isWork)
            Text(Say.clock(seconds))
                .font(.system(size: 54, weight: .bold, design: .rounded).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Color.muted) }
            if let next = next { Text(next).font(.footnote.weight(.semibold)) }
            Spacer(minLength: 2)
            if follows {
                Text(company).font(.footnote).foregroundStyle(Color.muted).padding(.bottom, 14)
            } else {
                buttons
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .padding(.horizontal, 12)
        .padding(.bottom, 12)
        .ignoresSafeArea(edges: .bottom)
    }

    // MARK: Words

    private var title: String {
        if run.isPaused { return "Paused" }
        switch run.segment.kind {
        case .ready: return "Get ready"
        case .rest: return "Rest"
        case .step: return run.step.name
        }
    }

    /// Up to the next second left, as the iPhone's player counts.
    private var seconds: Int { run.remaining(now).map { Int(($0 / 1000).rounded(.up)) } ?? Int(run.elapsed(now) / 1000) }

    private var detail: String {
        // Nothing here can move it on, so it says what it waits for rather than look stuck.
        if follows, run.waits, !run.isPaused {
            return [isWork ? run.step.target : nil, place.joined == true ? "Waiting for the group" : "Waiting for the iPhone"].compactMap { $0 }.joined(separator: " · ")
        }
        let round = run.rounds > 1 && isWork ? run.step.round.map { "Round \($0) of \(run.rounds)" } : nil
        if run.waits, !isWork { return "Start when you’re ready" }
        return [isWork ? run.step.target : nil, round].compactMap { $0 }.joined(separator: " · ")
    }

    private var next: String? {
        if let next = run.next { return run.segment.kind == .ready ? "First: \(next.name)" : "Next: \(next.name)" }
        return isWork ? "Last one" : nil
    }

    private var company: String {
        let names = place.with ?? []
        switch names.count {
        case 0: return "Following along"
        case 1: return "With \(names[0])"
        case 2: return "With \(names[0]) and \(names[1])"
        default: return "With \(names[0]) and \(names.count - 1) more"
        }
    }

    private var dimmedNumber: String {
        // Redrawn about once a minute without a workout running, so a time that stays true.
        guard seldom, !run.isPaused, let left = run.remaining(now) else { return Say.clock(seconds) }
        return Date(timeIntervalSince1970: (now + left) / 1000).formatted(date: .omitted, time: .shortened)
    }

    private var dimmedLine: String { seldom && !run.isPaused && run.remaining(now) != nil ? "Changes then" : next ?? detail }

    // MARK: Taps

    private var buttons: some View {
        HStack(spacing: 6) {
            Button(run.isPaused ? "Resume" : "Pause") { tap(run.isPaused ? .start : .stop) { $0.togglePause($1) } }
                .buttonStyle(Pill(primary: run.isPaused, size: .callout))
                .doubleTap(run.isPaused || !run.waits)
            if isWork, run.next == nil, run.waits {
                Button("Finish") { tap(.success) { $0.done($1) } }.buttonStyle(Pill(primary: !run.isPaused, size: .callout)).doubleTap(!run.isPaused)
            } else {
                Button(isWork ? run.waits ? "Next step" : "Skip" : "Start") {
                    tap(run.waits ? .success : .click) { run, now in
                        if run.waits, run.at(now).segment.kind == .step { run.done(now) } else { run.skip(now) }
                    }
                }
                .buttonStyle(Pill(primary: run.waits && !run.isPaused, size: .callout))
                .doubleTap(run.waits && !run.isPaused)
            }
        }
    }

    private func tap(_ haptic: WKHapticType, _ change: @escaping (inout TimedRun, Double) -> Void) {
        WKInterfaceDevice.current().play(haptic)
        phone.change { $0.play(person.id, now: $1, change) }
        health.follow(phone.workout)
    }
}

/// The end of a timed routine. Nothing is saved until they say so, as on the iPhone.
struct TimedDoneView: View {
    let person: WatchPlan.Person
    let run: TimedRun
    let follows: Bool
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout
    @State private var leaving = false

    var body: some View {
        FinishCard(stats: stats) {
            if follows {
                Text("Save it where it was started.").font(.footnote).foregroundStyle(Color.muted)
                Button("Done") { leave() }.buttonStyle(Pill(primary: true)).doubleTap()
            } else if run.stepsDone > 0 {
                HStack(spacing: 6) {
                    Button("Don’t save") { leaving = true }.buttonStyle(Pill(size: .callout))
                    Button("Save") { finish(saving: true) }.buttonStyle(Pill(primary: true, size: .callout)).doubleTap()
                }
                .padding(.top, 2)
                Text("Uses your routine’s numbers. Edit them later on your iPhone.").font(.footnote).foregroundStyle(Color.muted)
            } else {
                Button("Close") { finish(saving: false) }.buttonStyle(Pill(primary: true)).doubleTap()
            }
        }
        .navigationBarBackButtonHidden()
        .confirmationDialog("Don’t save this workout?", isPresented: $leaving, titleVisibility: .visible) {
            Button("Don’t save", role: .destructive) { finish(saving: false) }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var stats: [Stat] {
        [Stat(Int(run.worked(nowMs()) / 1000), "Time", isTime: true), Stat(run.stepsDone, run.stepsDone == 1 ? "Step" : "Steps")]
            + (health.averageHeartRate.map { [Stat($0, "Avg heart")] } ?? [])
    }

    private func leave() {
        phone.change { $0.finish(person.id, now: $1) }
        health.follow(phone.workout)
    }

    private func finish(saving: Bool) {
        WKInterfaceDevice.current().play(saving ? .success : .click)
        phone.change { $0.finishTimed(person.id, saving: saving, now: $1) }
        health.follow(phone.workout)
    }
}
