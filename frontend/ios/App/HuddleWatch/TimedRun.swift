import Foundation

/// A timed routine playing on the Watch: the iPhone player's rules (frontend/src/utils/timedPlay.js, which has
/// the reasons) for one person. The segments come ready made in the plan, so only the walk through them is
/// here. Change both together: shared/timed-player/cases.json checks both.
///
/// Nothing counts. Everything is worked out from when the segment on screen started, so it is right after any
/// time with the wrist down.
struct TimedRun: Codable {
    let play: WatchPlan.Play
    private(set) var state: TimedState

    static let backRestartMs = 3000.0
    static let skipFloorMs = 5000.0
    static let idleEndMs = 3_600_000.0
    static let addSeconds = 30

    init(_ play: WatchPlan.Play, at now: Double) {
        self.play = play
        state = TimedState(segStartedAt: now, startedAt: now, lastActionAt: now)
    }

    init(_ play: WatchPlan.Play, state: TimedState) {
        self.play = play
        self.state = state
        self.state.seg = min(max(0, state.seg), max(0, play.segments.count - 1))
    }

    // MARK: Reading. On a run brought up to `now` first (`at`).

    func at(_ now: Double) -> TimedRun {
        var run = self
        run.catchUp(now)
        return run
    }

    var isOver: Bool { state.over }
    var isPaused: Bool { state.pausedAt != nil }
    var segment: WatchPlan.Play.Segment { play.segments[state.seg] }
    /// Waits for a tap: there is no time to count down.
    var waits: Bool { segment.seconds == nil }
    var step: WatchPlan.Play.Step { play.steps[segment.step] }
    /// The step after what is on screen. Getting ready, that is the first one.
    var next: WatchPlan.Play.Step? {
        let i = segment.kind == .ready ? 0 : segment.step + 1
        return play.steps.indices.contains(i) ? play.steps[i] : nil
    }

    /// Which one the list marks: resting or getting ready, the one coming up.
    var current: Int { segment.kind == .rest ? min(segment.step + 1, play.steps.count - 1) : segment.step }

    var rounds: Int { play.steps.compactMap(\.round).max() ?? 1 }
    var stepsDone: Int { state.results.values.filter { !$0.skipped }.count }

    /// What the finish says: each of the routine's exercises once, whatever its rounds and steps, as the iPhone's
    /// does (timedReview.js#exercisesIn).
    var exercisesDone: Int {
        let done = state.results.filter { play.steps.indices.contains($0.key) && (!$0.value.skipped || $0.value.saved) }
        return Set(done.keys.map { play.steps[$0].written ?? play.steps[$0].exerciseId }).count
    }

    func elapsed(_ now: Double) -> Double { max(0, (state.pausedAt ?? now) - state.segStartedAt) }
    private var total: Double? { segment.seconds.map { Double($0 + state.extra) * 1000 } }
    func remaining(_ now: Double) -> Double? { total.map { max(0, $0 - elapsed(now)) } }
    func progress(_ now: Double) -> Double? { total.map { $0 == 0 ? 1 : min(1, elapsed(now) / $0) } }

    /// Time worked: since the start, less any pause.
    func worked(_ now: Double) -> Double {
        max(0, (state.endedAt ?? state.pausedAt ?? now) - state.startedAt - state.pausedMs)
    }

    /// When the segments still to come begin, up to the next one that waits for a tap.
    func changes(after now: Double) -> [Double] {
        let run = at(now)
        guard !run.isOver, !run.isPaused else { return [] }
        var time = run.state.segStartedAt, extra = run.state.extra, times: [Double] = []
        for segment in play.segments[run.state.seg...] {
            guard let seconds = segment.seconds else { break }
            time += Double(seconds + extra) * 1000
            extra = 0
            times.append(time)
        }
        return times.filter { $0 > now }
    }

    /// What it saves, one set for each step done, at the time it ended: the review's own rule, with its keys.
    func sets(for personId: Int, run: RoutineRun, timeZone: String? = nil) -> [WatchSet] {
        play.steps.indices.compactMap { i in
            guard let result = state.results[i], !result.skipped, !result.saved else { return nil }
            let step = play.steps[i]
            var joined = run
            joined.stepId = step.stepId
            return WatchSet(
                key: "review-\(run.key)-\(i)", personId: personId, exerciseId: step.exerciseId, exerciseName: step.name,
                unit: step.unit, weight: step.weight, reps: step.reps,
                durationSeconds: step.hold ? result.seconds ?? step.seconds : nil,
                loggedAt: result.endedAt ?? state.endedAt ?? state.startedAt, routineRun: joined,
                elapsedSeconds: step.hold ? nil : result.seconds, clockTimed: step.hold && result.clockTimed ? true : nil,
                weightNotRecorded: step.weightNotRecorded ? true : nil, repsNotRecorded: step.repsNotRecorded ? true : nil,
                timeZone: timeZone, warmup: step.warmup == true ? true : nil)
        }
    }

    // MARK: The clock

    mutating func catchUp(_ now: Double) {
        while !isOver, !isPaused, let total = total, now - state.segStartedAt >= total {
            let end = state.segStartedAt + total
            record(seconds: total / 1000, skipped: false, endedAt: end)
            moveOn(end)
        }
        endIfIdle(now)
    }

    private mutating func record(seconds: Double, skipped: Bool, endedAt: Double) {
        guard segment.kind == .step else { return }
        let i = segment.step
        let saved = state.results[i]?.saved ?? state.undone[i]?.saved ?? false
        // Went Back to a step already done and left it again: it stays done.
        if skipped, var before = state.undone[i], !before.skipped {
            before.saved = before.saved || saved
            state.results[i] = before
            return
        }
        state.results[i] = TimedState.Result(
            seconds: skipped ? nil : max(1, Int(seconds.rounded())), skipped: skipped, endedAt: endedAt,
            clockTimed: segment.seconds != nil, saved: saved)
    }

    private mutating func moveOn(_ start: Double) {
        if segment.kind == .step { state.undone[segment.step] = nil }
        state.extra = 0
        guard state.seg + 1 < play.segments.count else {
            state.over = true
            state.endedAt = start
            state.pausedAt = nil
            return
        }
        state.seg += 1
        state.segStartedAt = start
        if isPaused { state.pausedAt = start }
    }

    private mutating func leave(_ now: Double, done: Bool = false, skipped: Bool = false) {
        let ran = elapsed(now)
        record(seconds: ran / 1000, skipped: skipped || (!done && ran < Self.skipFloorMs), endedAt: now)
    }

    /// Left waiting for an hour: over, from the moment it went idle.
    private mutating func endIfIdle(_ now: Double) {
        guard !isOver, isPaused || waits else { return }
        let since = max(state.pausedAt ?? state.segStartedAt, state.lastActionAt)
        guard now - since >= Self.idleEndMs else { return }
        if segment.kind == .step, state.results[segment.step] == nil, let before = state.undone[segment.step], !before.skipped {
            state.results[segment.step] = before
        }
        (state.over, state.endedAt, state.pausedAt, state.extra) = (true, since, nil, 0)
    }

    // MARK: Taps

    private mutating func act(_ now: Double, _ change: (inout TimedRun) -> Void) {
        catchUp(now)
        guard !isOver else { return }
        change(&self)
        state.lastActionAt = now
    }

    mutating func togglePause(_ now: Double) {
        act(now) { run in
            guard let paused = run.state.pausedAt else {
                run.state.pausedAt = now
                return
            }
            run.state.segStartedAt += now - paused
            run.state.pausedMs += now - paused
            run.state.pausedAt = nil
        }
    }

    /// The step on screen is finished: the time it took counts, however short.
    mutating func done(_ now: Double) {
        guard at(now).segment.kind == .step else { return catchUp(now) }
        act(now) { run in
            run.leave(now, done: true)
            run.moveOn(now)
        }
    }

    /// On a Countdown, "we didn't do this": straight to the next step. Otherwise on to what comes next.
    mutating func skip(_ now: Double) {
        act(now) { run in
            let countdown = run.segment.kind == .step && !run.waits
            run.leave(now, skipped: countdown)
            run.moveOn(now)
            while countdown, !run.isOver, run.segment.kind == .rest { run.moveOn(now) }
        }
    }

    /// Restarts the step, or within its first seconds goes to the one before.
    mutating func back(_ now: Double) {
        act(now) { run in
            var target = run.state.seg
            if run.elapsed(now) < Self.backRestartMs {
                target = run.play.segments.indices.last { $0 < run.state.seg && run.play.segments[$0].kind == .step } ?? target
            }
            if run.play.segments[target].kind == .step {
                let step = run.play.segments[target].step
                if let before = run.state.results.removeValue(forKey: step) { run.state.undone[step] = before }
            }
            run.state.seg = target
            run.state.segStartedAt = now
            run.state.extra = 0
            if run.isPaused { run.state.pausedAt = now }
        }
    }

    /// Straight to a step chosen from the list. The iPhone's player has no list; it takes over the state it leaves.
    mutating func jump(to step: Int, _ now: Double) {
        guard let target = play.segments.firstIndex(where: { $0.kind == .step && $0.step == step }) else { return }
        act(now) { run in
            run.leave(now, skipped: true)
            if let before = run.state.results.removeValue(forKey: step) { run.state.undone[step] = before }
            (run.state.seg, run.state.segStartedAt, run.state.extra) = (target, now, 0)
            if run.isPaused { run.state.pausedAt = now }
        }
    }

    mutating func addTime(_ now: Double) {
        act(now) { run in if !run.waits { run.state.extra += Self.addSeconds } }
    }

    mutating func end(_ now: Double) {
        act(now) { run in
            run.leave(now)
            if let paused = run.state.pausedAt { run.state.pausedMs += now - paused }
            (run.state.over, run.state.endedAt, run.state.pausedAt, run.state.extra) = (true, now, nil, 0)
        }
    }
}

/// The taps this Watch gives by itself, to tell which of the iPhone's alerts would only cover Huddle with something
/// the wrist already said. Any doubt counts as no: an alert too many is better than one missed.
struct WristTaps {
    /// The moments still to tap for.
    var coming: [Double] = []
    private var done: [Double] = []
    private var last = 0.0

    mutating func tapped(for moment: Double, now: Double) {
        done = done.suffix(20) + [moment]
        last = now
    }

    /// `step`: the moment a timed routine's alert is about, which both devices count from the same start. The alert
    /// itself can arrive many seconds late, or twice. Without it (a rest), only one that arrives with the tap.
    func say(step: Double?, now: Double) -> Bool {
        let isNow = { (time: Double) in abs(time - now) < 3000 }
        guard let step = step else { return (coming + [last]).contains(where: isNow) }
        return (coming.filter(isNow) + done).contains { abs($0 - step) < 1000 }
    }
}
