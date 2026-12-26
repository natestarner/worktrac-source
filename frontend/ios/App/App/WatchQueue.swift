import Foundation

/// The Watch's items on this iPhone, from the moment they arrive until the page has taken them over
/// (frontend/src/lib/watchSets.js). Only the rules: storing, sending and the Watch itself are WatchLink's.
struct WatchQueue: Codable {
    struct Entry: Codable {
        var item: WatchItem
        /// Tried at least once, so the server may hold the set whatever we heard back.
        var sent = false
        var savedId: Int?
        var sessionId: Int?
        var deleted = false
        /// The numbers the server has, once it has said.
        var told: Numbers?
        /// The server refused it, or answered something unreadable. The page takes it from here.
        var blocked = false
        /// The version the page was last shown. It can only have this one forgotten.
        var shownRev: Int?
    }

    struct Numbers: Codable, Equatable {
        let weight: Double
        let reps: Int
        let seconds: Int?

        init(_ set: WatchSet) { (weight, reps, seconds) = (set.weight, set.reps, set.durationSeconds) }
        init(_ edit: WatchEdit) { (weight, reps, seconds) = (edit.weight, edit.reps, edit.durationSeconds) }

        init(weight: Double, reps: Int, seconds: Int?) { (self.weight, self.reps, self.seconds) = (weight, reps, seconds) }

        /// The server keeps two decimals.
        static func == (a: Numbers, b: Numbers) -> Bool {
            abs(a.weight - b.weight) < 0.005 && a.reps == b.reps && a.seconds == b.seconds
        }
    }

    enum Send: Equatable {
        case save(WatchSet)
        case edit(setId: Int, Numbers)
        case delete(setId: Int)
    }

    private(set) var entries: [Entry] = []
    /// The last ones stored, for the Watch. They outlive the entries: the page may take one before the
    /// Watch has heard that it arrived.
    private(set) var receipts: [String] = []
    private(set) var running: WatchRunning?
    /// When the Watch app last answered live, not through something delivered later.
    private var heardAt: Double?
    /// Optional: a queue stored before this existed has none.
    private var recordings: [WatchRecording]?

    static let receiptsKept = 300
    /// How long a Watch that can't be reached is still taken to be running its workout.
    static let quietFor = 10 * 60_000.0
    /// No workout lasts this long. A Watch that died never says that it stopped.
    static let longestWorkout = 3 * 3_600_000.0
    static let daysKept = 30.0
    /// A recording still open after this long never told us how it went.
    static let longestRecording = 12 * 3_600_000.0

    mutating func heard(now: Double) { heardAt = now }

    /// Until when the Watch can be trusted to say "rest's up", so the iPhone doesn't; nil when it can't.
    /// `reachable` alone won't do: iOS sometimes says no to a Watch that is running a workout with the wrist
    /// down. So one heard from lately counts too, and one that died is quiet for `quietFor`, not for hours.
    func runsWorkoutUntil(reachable: Bool, now: Double) -> Double? {
        guard let running = running, running.on else { return nil }
        let last = running.at + Self.longestWorkout
        let until = reachable ? last : min(last, max(running.at, heardAt ?? 0) + Self.quietFor)
        return until > now ? until : nil
    }

    /// False when there was nothing new in it.
    mutating func receive(_ item: WatchItem) -> Bool {
        guard !receipts.contains(item.receipt) else { return false }
        receipts = (receipts + [item.receipt]).suffix(Self.receiptsKept)
        if let now = item.running {
            if now.at >= running?.at ?? 0 { running = now }
            return true
        }
        if let new = item.recording {
            record(new)
            return true
        }
        guard let i = entries.firstIndex(where: { $0.item.key == item.key }) else {
            var entry = Entry(item: item)
            // A change to a set not held here: the page took it earlier and may have saved it.
            entry.sent = item.set != nil && item.rev > 0
            entries.append(entry)
            return true
        }
        guard item.rev > entries[i].item.rev else { return false }
        entries[i].item = item
        return true
    }

    private mutating func record(_ new: WatchRecording) {
        var all = recordings ?? []
        if let to = new.to {
            // It also closes the one a crash left open.
            all.removeAll { $0.to == nil && $0.from <= to }
        } else if all.contains(where: { $0.from == new.from }) {
            return // arrived after its own end
        }
        recordings = all.filter { $0.from != new.from } + [new]
    }

    enum OnWatch: String { case no, notYet, yes }

    /// Whether the Watch has this stretch of time in Apple Health. When it can't be known the answer is yes:
    /// a workout missing there is better than one counted twice.
    func onWatch(from: Double, to: Double, now: Double) -> OnWatch {
        let during = (recordings ?? []).filter { $0.from < to && ($0.to ?? .infinity) > from }
        if during.contains(where: { $0.outcome == .saved || $0.outcome == .unsure }) { return .yes }
        let open = during.filter { $0.to == nil && from < $0.from + Self.longestRecording }
        guard !open.isEmpty else { return .no }
        return open.contains { now < $0.from + Self.longestRecording } ? .notYet : .yes
    }

    /// The oldest thing still to be said to the server.
    func next(login: String) -> (key: String, send: Send)? {
        entries
            .filter { $0.item.login == login && !$0.blocked }
            .compactMap { entry in (entry.item.set?.loggedAt ?? entry.item.edit?.at).map { (entry, $0) } }
            .sorted { $0.1 < $1.1 }
            .lazy
            .compactMap { entry, _ in Self.send(entry).map { (entry.item.key, $0) } }
            .first
    }

    private static func send(_ entry: Entry) -> Send? {
        if let edit = entry.item.edit {
            if edit.deleted { return entry.deleted ? nil : .delete(setId: edit.setId) }
            return entry.told == Numbers(edit) ? nil : .edit(setId: edit.setId, Numbers(edit))
        }
        guard let set = entry.item.set else { return nil }
        guard let id = entry.savedId else {
            // Undone before it ever left this iPhone: nothing to take back.
            return set.undone && !entry.sent ? nil : .save(set)
        }
        if set.undone { return entry.deleted ? nil : .delete(setId: id) }
        // The numbers it was saved with, which a change since has left behind.
        guard entry.item.rev > 0, entry.told != Numbers(set) else { return nil }
        return .edit(setId: id, Numbers(set))
    }

    mutating func markSent(_ key: String) { update(key) { $0.sent = true } }

    enum Answer { case settled, tryLater, signedOut }

    mutating func answer(_ key: String, _ send: Send, status: Int?, body: Data?) -> Answer {
        guard let status = status else { return .tryLater }
        switch (send, status) {
        case (.save(let set), 200..<300):
            let saved = body.flatMap { try? JSONDecoder().decode(Saved.self, from: $0) }
            update(key) {
                $0.savedId = saved?.set.id
                $0.sessionId = saved?.session?.id
                $0.blocked = saved == nil
                // A repeated key answers with the set as first saved, whatever this one said.
                $0.told = saved?.set.numbers ?? Numbers(set)
            }
            return .settled
        case (.edit(_, let numbers), 200..<300), (.edit(_, let numbers), 404): // 404: deleted elsewhere since
            update(key) { $0.told = numbers }
            return .settled
        case (.delete, 200..<300), (.delete, 404):
            update(key) { $0.deleted = true }
            return .settled
        case (_, 401):
            return .signedOut
        case (_, 408), (_, 429):
            return .tryLater
        case (_, 400..<500):
            update(key) { $0.blocked = true }
            return .settled
        default:
            return .tryLater
        }
    }

    private struct Saved: Decodable {
        struct Row: Decodable {
            let id: Int
            let weight: Double?
            let reps: Int?
            let durationSeconds: Int?

            var numbers: Numbers? {
                guard let weight = weight, let reps = reps else { return nil }
                return Numbers(weight: weight, reps: reps, seconds: durationSeconds)
            }
        }
        let set: Row
        let session: Row?
    }

    private mutating func update(_ key: String, _ change: (inout Entry) -> Void) {
        if let i = entries.firstIndex(where: { $0.item.key == key }) { change(&entries[i]) }
    }

    /// Everything the page should take for this sign-in, as it reads it (WatchSync.jsx).
    mutating func show(login: String) -> [String: Any] {
        var sets: [[String: Any]] = [], edits: [[String: Any]] = [], routines: [[String: Any]] = [], finished: [[String: Any]] = []
        for i in entries.indices where entries[i].item.login == login {
            let entry = entries[i]
            entries[i].shownRev = entry.item.rev
            if let set = entry.item.set, var row = Self.json(set) {
                row["sent"] = entry.sent
                row["deleted"] = entry.deleted
                row["savedId"] = entry.savedId
                row["sessionId"] = entry.sessionId
                // Changed since it was logged, and the server hasn't heard.
                row["edited"] = !set.undone && entry.item.rev > 0 && Self.send(entry) != nil
                sets.append(row)
            }
            if let edit = entry.item.edit, var row = Self.json(edit) {
                row["key"] = entry.item.key
                row["done"] = Self.send(entry) == nil
                edits.append(row)
            }
            if let routine = entry.item.routine, var row = Self.json(routine) {
                row["key"] = entry.item.key
                routines.append(row)
            }
            if let finish = entry.item.finish, var row = Self.json(finish) {
                row["key"] = entry.item.key
                finished.append(row)
            }
        }
        return ["sets": sets, "edits": edits, "routines": routines, "finished": finished]
    }

    private static func json<T: Encodable>(_ value: T) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(value))) as? [String: Any]
    }

    /// The page has these, unless something newer arrived since it was shown them.
    mutating func forget(_ keys: [String]) {
        entries.removeAll { keys.contains($0.item.key) && $0.shownRev == $0.item.rev }
    }

    func heldKeys(login: String) -> [String] { entries.filter { $0.item.login == login }.map(\.item.key) }

    /// Someone signed out and never came back.
    mutating func prune(now: Double) {
        let oldest = now - Self.daysKept * 86_400_000
        entries.removeAll { entry in
            let at = entry.item.set?.loggedAt ?? entry.item.edit?.at ?? entry.item.finish?.endedAt ?? entry.item.routine?.ended
            return at.map { $0 < oldest } ?? false
        }
        recordings?.removeAll { $0.from < oldest }
    }
}
