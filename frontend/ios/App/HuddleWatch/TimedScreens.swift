import SwiftUI
import WatchKit

/// A timed routine, playing. The clock is TimedRun's; the wrist is tapped at each change by HealthWorkout.
struct TimedView: View {
    let person: WatchPlan.Person
    let run: TimedRun
    let now: Double
    @EnvironmentObject private var phone: PhoneLink
    @EnvironmentObject private var health: HealthWorkout
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        let working = run.segment.kind == .step
        let color = working ? Color.title : Color.resting
        ZStack {
            EdgeRing(progress: run.progress(now) ?? 0, color: color.opacity(dimmed ? 0.5 : 1), dimmed: dimmed)
            VStack(spacing: 2) {
                Text(title).font(.headline).foregroundStyle(working ? Color.ink : color).lineLimit(1).minimumScaleFactor(0.7)
                    .fixedSize(horizontal: false, vertical: true)
                clock
                if !detail.isEmpty {
                    Text(detail).font(.footnote.weight(.medium)).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.7)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let next = run.next, working || run.segment.kind == .rest {
                    Text("Next: \(next.name)").font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !dimmed { buttons.padding(.top, 4) }
            }
            .padding(.horizontal, 14)
            .padding(.top, 8)
        }
        .overlay(alignment: .topLeading) { HeartBadge(beats: dimmed ? nil : health.heartRate) }
    }

    private var title: String {
        if run.isPaused { return "Paused" }
        switch run.segment.kind {
        case .ready: return "Get ready"
        case .rest: return "Rest"
        case .step: return run.step.name
        }
    }

    @ViewBuilder
    private var clock: some View {
        let left = run.remaining(now)
        if dimmed, let left = left, !run.isPaused {
            // Redrawn about once a minute with the wrist down, so a time that stays true.
            Text(Date(timeIntervalSince1970: (now + left) / 1000), style: .time)
                .font(.system(size: 40, weight: .medium).monospacedDigit())
                .minimumScaleFactor(0.6)
        } else {
            // Up to the next second left, as the iPhone's player counts.
            let seconds = left.map { Int(($0 / 1000).rounded(.up)) } ?? Int(run.elapsed(now) / 1000)
            Text(Say.clock(seconds)).font(.system(size: 48, weight: .bold).monospacedDigit())
        }
    }

    private var detail: String {
        if dimmed, run.remaining(now) != nil, !run.isPaused { return "Changes at" }
        switch run.segment.kind {
        case .ready:
            return run.next?.name ?? ""
        case .rest:
            return run.waits ? "Start when you’re ready" : "Time left"
        case .step:
            let round = run.rounds > 1 ? run.step.round.map { "Round \($0) of \(run.rounds)" } : nil
            return [run.waits ? run.step.target.map { "Target \($0)" } ?? "So far" : run.step.target, round].compactMap { $0 }.joined(separator: " · ")
        }
    }

    @ViewBuilder
    private var buttons: some View {
        HStack(spacing: 6) {
            if run.isPaused {
                Button("Resume") { tap(.start) { $0.togglePause($1) } }.buttonStyle(Pill(primary: true, height: 38))
            } else if run.waits {
                Button(run.segment.kind == .rest ? "Start" : run.next == nil ? "Finish" : "Next step") {
                    tap(.success) { run, now in if run.at(now).segment.kind == .step { run.done(now) } else { run.skip(now) } }
                }
                .buttonStyle(Pill(primary: true, height: 38))
            } else {
                Button { tap(.stop) { $0.togglePause($1) } } label: { Image(systemName: "pause.fill") }
                    .buttonStyle(Pill(height: 38))
                    .accessibilityLabel("Pause")
                if run.segment.kind == .step {
                    Button("+30") { tap(.click) { $0.addTime($1) } }
                        .buttonStyle(Pill(height: 38))
                        .accessibilityLabel("Add 30 seconds")
                } else {
                    Button("Start") { tap(.start) { $0.skip($1) } }.buttonStyle(Pill(height: 38))
                }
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
    @EnvironmentObject private var phone: PhoneLink
    @State private var leaving = false

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                Text(phone.workout.title(person.id))
                    .font(.headline)
                    .foregroundStyle(Color.title)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 8)
                HStack(spacing: 6) {
                    Stat(Say.clock(Int(run.worked(nowMs()) / 1000)), "Time")
                    Stat("\(run.stepsDone)", run.stepsDone == 1 ? "Step" : "Steps")
                }
                if run.stepsDone > 0 {
                    Text("Uses your routine’s numbers. Edit them later on your iPhone.")
                        .font(.footnote)
                        .foregroundStyle(Color.muted)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button("Save") { finish(saving: true) }.buttonStyle(Pill(primary: true))
                    Button("Don’t save") { leaving = true }.buttonStyle(Pill())
                } else {
                    Button("Close") { finish(saving: false) }.buttonStyle(Pill(primary: true))
                }
            }
        }
        .confirmationDialog("Don’t save this workout?", isPresented: $leaving, titleVisibility: .visible) {
            Button("Don’t save", role: .destructive) { finish(saving: false) }
            Button("Cancel", role: .cancel) {}
        }
    }

    private func finish(saving: Bool) {
        WKInterfaceDevice.current().play(saving ? .success : .click)
        phone.change { $0.finishTimed(person.id, saving: saving, now: $1) }
        HealthWorkout.shared.follow(phone.workout)
    }
}

/// Beside the set, for a timed routine.
struct TimedControls: View {
    let person: WatchPlan.Person
    let back: () -> Void
    @EnvironmentObject private var phone: PhoneLink
    @State private var ending = false

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                Text(phone.workout.title(person.id))
                    .font(.headline)
                    .foregroundStyle(Color.title)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 8)
                Button { tap { $0.back($1) } } label: { Label("Back", systemImage: "backward.end.fill") }.buttonStyle(Pill())
                Button { tap { $0.skip($1) } } label: { Label("Skip", systemImage: "forward.end.fill") }.buttonStyle(Pill())
                Button { ending = true } label: { Label("End", systemImage: "flag.checkered") }.buttonStyle(Pill(primary: true))
            }
        }
        .confirmationDialog("End this routine?", isPresented: $ending, titleVisibility: .visible) {
            Button("End") { tap { $0.end($1) } }
            Button("Keep going", role: .cancel) {}
        }
    }

    private func tap(_ change: @escaping (inout TimedRun, Double) -> Void) {
        WKInterfaceDevice.current().play(.click)
        phone.change { $0.play(person.id, now: $1, change) }
        HealthWorkout.shared.follow(phone.workout)
        back()
    }
}
