import Foundation

/// Finding an exercise by its name, its other names or its muscles: the app's own search
/// (frontend/src/utils/exerciseSearch.js), so both find the same things in the same order. The cases in
/// shared/exercise-search/cases.json check both.
enum ExerciseSearch {
    static func find(_ term: String, in exercises: [WatchPlan.Exercise]) -> [WatchPlan.Exercise] {
        let raw = fold(term.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters)))
        let tokens = raw.split(separator: " ").map(String.init)
        guard !tokens.isEmpty else { return [] }
        let listed = exercises.filter { $0.hidden != true }
        let found = listed.compactMap { exercise in tier(exercise, raw, tokens).map { (exercise, $0) } }
        guard found.isEmpty else { return sorted(found) }
        // Dictation writes "lat pull down" and "pushups" for Lat Pulldown and Push-up.
        let heard = squeeze(raw)
        let one = heard.count > 3 && heard.hasSuffix("s") ? String(heard.dropLast()) : heard
        guard !one.isEmpty else { return [] }
        return sorted(listed.filter { ([$0.name] + $0.aliases).contains { squeeze(fold($0)).contains(one) } }.map { ($0, 0) })
    }

    private static func sorted(_ found: [(WatchPlan.Exercise, Int)]) -> [WatchPlan.Exercise] {
        found.map { ($0.0, $0.1, fold($0.0.name)) }
            .sorted { a, b in
                let (x, y) = (words(a.2), words(b.2))
                return a.1 != b.1 ? a.1 < b.1 : x != y ? x < y : a.2 < b.2
            }
            .map(\.0)
    }

    private static func words(_ name: String) -> Int { name.split(separator: " ").count }

    /// The whole name, a whole other name, then the name, another name and a muscle.
    private static func tier(_ exercise: WatchPlan.Exercise, _ raw: String, _ tokens: [String]) -> Int? {
        if fold(exercise.name) == raw { return -2 }
        if exercise.aliases.contains(where: { fold($0) == raw }) { return -1 }
        if let name = rank(exercise.name, raw, tokens) { return name }
        if let alias = exercise.aliases.compactMap({ rank($0, raw, tokens) }).min() { return 3 + alias }
        return exercise.muscles.compactMap { rank($0, raw, tokens) }.min().map { 6 + $0 }
    }

    private static func rank(_ name: String, _ raw: String, _ tokens: [String]) -> Int? {
        let name = fold(name)
        if name.hasPrefix(raw) { return 0 }
        if name.contains(raw) { return 1 }
        return tokens.allSatisfy(name.contains) ? 2 : nil
    }

    private static func squeeze(_ text: String) -> String { String(text.filter { $0.isLetter || $0.isNumber }) }

    /// Case and accents ignored.
    static func fold(_ text: String) -> String {
        String(String.UnicodeScalarView(text.lowercased().decomposedStringWithCanonicalMapping.unicodeScalars.filter {
            ![.nonspacingMark, .spacingMark, .enclosingMark].contains($0.properties.generalCategory)
        }))
    }
}
