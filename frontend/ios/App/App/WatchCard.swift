import Foundation

/// The Lock Screen card after a tap on the Apple Watch, while the page is frozen and can't say it.
///
/// The page hands over its own card for every part of the routine (liveActivityContent.js#routineCards). A tap
/// from the Watch says which part, when it began and whether it is paused (TimedState), and this sets those
/// times on that part's card and walks on from there: the arithmetic of timedPlay.js#viewOf and #catchUp and no
/// more. The only words made here are a clock. It decides nothing about a workout, and nothing reads it but the
/// card. Foundation only, so `scripts/watch-sim.sh` holds it to the page's own card for the same moment.
struct WatchCards {
    typealias Fields = [String: Any]

    let runKey: String
    /// The key of the card these belong to (LiveActivityCard.shownKey).
    let cardKey: String
    /// The page's own last tap when it handed these over. A tap from before it is not news to the card.
    private let actedAt: Double
    /// The moment every card was written for.
    private let base: Double
    private let parts: [(run: Fields, paused: Fields)]
    private let finished: Fields
    private let ended: Fields

    init?(json: String) {
        guard let all = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? Fields,
              let runKey = all["runKey"] as? String,
              let actedAt = (all["actedAt"] as? NSNumber)?.doubleValue,
              let base = (all["base"] as? NSNumber)?.doubleValue,
              let parts = all["parts"] as? [Fields], !parts.isEmpty,
              let finished = all["finished"] as? Fields, let ended = all["ended"] as? Fields else { return nil }
        var both: [(run: Fields, paused: Fields)] = []
        for part in parts {
            guard let run = part["run"] as? Fields, let paused = part["paused"] as? Fields else { return nil }
            both.append((run, paused))
        }
        guard let cardKey = both[0].run["key"] as? String else { return nil }
        (self.runKey, self.cardKey, self.actedAt, self.base) = (runKey, cardKey, actedAt, base)
        (self.parts, self.finished, self.ended) = (both, finished, ended)
    }

    /// What the card says now, and at each change still to come: soonest first, all but the first with `at`. Nil
    /// when these cards don't cover the tap: a part the page never named, or a tap from before the page's own.
    /// `time` writes a time of day as the page would.
    func faces(after state: TimedState, time: (Double) -> String) -> [Fields]? {
        guard state.lastActionAt > actedAt else { return nil }
        if state.over {
            return state.endedAt.map { [Self.at(ended, time: time($0))] }
        }
        guard parts.indices.contains(state.seg) else { return nil }
        if let pausedAt = state.pausedAt {
            return [paused(parts[state.seg].paused, state: state, at: pausedAt)]
        }

        var faces: [Fields] = []
        var (seg, start, extra) = (state.seg, state.segStartedAt, Double(state.extra))
        while true {
            var card = parts[seg].run
            let length = Self.number(card, "endAt").map { $0 - base + extra * 1000 }
            let stale = (Self.number(card, "staleAt") ?? base) - (Self.number(card, "endAt") ?? base)
            card["startAt"] = start
            if !faces.isEmpty { card["at"] = start }
            guard let length = length else {
                // It waits for a tap, and is idle since it began or since the last one (idleSince).
                card["staleAt"] = max(start, state.lastActionAt) + stale
                faces.append(card)
                return faces
            }
            card["endAt"] = start + length
            card["staleAt"] = start + length + stale
            faces.append(card)
            (seg, start, extra) = (seg + 1, start + length, 0)
            if seg == parts.count {
                var last = Self.at(finished, time: time(start))
                last["at"] = start
                faces.append(last)
                return faces
            }
        }
    }

    private func paused(_ card: Fields, state: TimedState, at pausedAt: Double) -> Fields {
        var card = card
        let elapsed = max(0, pausedAt - state.segStartedAt)
        let stale = (Self.number(card, "staleAt") ?? base) - base
        card["startAt"] = state.segStartedAt
        if let end = Self.number(card, "endAt") {
            let total = end - base + Double(state.extra) * 1000
            card["endAt"] = state.segStartedAt + total
            card["paused"] = Self.clock((max(0, total - elapsed) / 1000).rounded(.up))
            card["progress"] = min(1, total == 0 ? 1 : elapsed / total)
        } else {
            card["paused"] = Self.clock((elapsed / 1000).rounded(.down))
        }
        card["staleAt"] = max(pausedAt, state.lastActionAt) + stale
        return card
    }

    private static func at(_ card: Fields, time: String) -> Fields {
        var card = card
        card["detail"] = (card["detail"] as? String)?.replacingOccurrences(of: "{time}", with: time)
        return card
    }

    private static func number(_ card: Fields, _ field: String) -> Double? { (card[field] as? NSNumber)?.doubleValue }

    /// datetime.js#formatRestTime: "0:07", "12:30", "1:02:03".
    private static func clock(_ seconds: Double) -> String {
        let all = seconds.isFinite ? Int64(seconds) : 0
        let (h, m, s) = (all / 3600, all % 3600 / 60, all % 60)
        let two = { (n: Int64) in n < 10 ? "0\(n)" : "\(n)" }
        return h > 0 ? "\(h):\(two(m)):\(two(s))" : "\(m):\(two(s))"
    }
}
