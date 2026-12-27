import Foundation

/// Finding an exercise by its name, its other names or its muscles: the app's own search
/// (frontend/src/utils/exerciseSearch.js), so all find the same things in the same order. The cases in
/// shared/exercise-search/cases.json check this, the app and the server (ExerciseSearch.java): change all three together.
enum ExerciseSearch {
    static func find(_ term: String, in exercises: [WatchPlan.Exercise]) -> [WatchPlan.Exercise] {
        // Dictation ends a phrase with a full stop.
        let typed = Text(term.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters)))
        let found = find(typed, in: exercises)
        guard found.isEmpty, typed.words.contains(where: { looseWords[$0] != nil }) else { return found }
        return find(Text(typed.words.map { looseWords[$0] ?? $0 }.filter { !$0.isEmpty }.joined(separator: " ")), in: exercises)
    }

    private static func find(_ typed: Text, in exercises: [WatchPlan.Exercise]) -> [WatchPlan.Exercise] {
        let tokens = typed.full.split(whereSeparator: \.isWhitespace).map { Text(String($0)) }
        guard !tokens.isEmpty else { return [] }
        return exercises.filter { $0.hidden != true }
            .compactMap { exercise in tier(exercise, typed, tokens).map { (exercise, $0, fold(exercise.name)) } }
            .sorted { a, b in
                let (x, y) = (words(a.2), words(b.2))
                return a.1 != b.1 ? a.1 < b.1 : x != y ? x < y : a.2 < b.2
            }
            .map(\.0)
    }

    private static func words(_ name: String) -> Int { name.split(whereSeparator: \.isWhitespace).count }

    /// The whole name, a whole other name, then the name, another name, all its names together and a muscle.
    private static func tier(_ exercise: WatchPlan.Exercise, _ typed: Text, _ tokens: [Text]) -> Int? {
        let name = Text(exercise.name)
        let others = exercise.aliases.map(Text.init)
        if name.isWhole(typed) { return -2 }
        if others.contains(where: { $0.isWhole(typed) }) { return -1 }
        if let own = rank(name, typed, tokens) { return own }
        if let alias = others.compactMap({ rank($0, typed, tokens) }).min() { return 3 + alias }
        if tokens.allSatisfy({ token in name.says(token) || others.contains { $0.says(token) } }) { return 6 }
        return exercise.muscles.compactMap { rank(Text($0), typed, tokens) }.min().map { 7 + $0 }
    }

    private static func rank(_ name: Text, _ typed: Text, _ tokens: [Text]) -> Int? {
        if name.full.hasPrefix(typed.full) || name.wordsMatch(typed, from: 0) { return 0 }
        if name.says(typed) { return 1 }
        return tokens.allSatisfy(name.says) ? 2 : nil
    }

    /// Text as the search compares it: the folded letters, its words, and the words without plurals.
    private struct Text {
        let full: String
        let words: [String]
        let singulars: [String]

        init(_ text: String) {
            var full = ""
            var word = ""
            var words: [String] = []
            func endWord() {
                guard !word.isEmpty else { return }
                let whole = ExerciseSearch.shortForms[word] ?? word
                full += whole
                words.append(whole)
                word = ""
            }
            for character in ExerciseSearch.fold(text) where character != "'" && character != "\u{2019}" {
                if character.isLetter || character.isNumber {
                    word.append(character)
                } else {
                    endWord()
                    full.append(character)
                }
            }
            endWord()
            self.full = full
            self.words = words
            singulars = words.map(ExerciseSearch.singular)
        }

        func isWhole(_ typed: Text) -> Bool {
            full == typed.full || (!words.isEmpty && singulars.joined() == typed.singulars.joined())
        }

        func says(_ typed: Text) -> Bool {
            full.contains(typed.full) || words.indices.contains { wordsMatch(typed, from: $0) }
        }

        /// Whether the words from `start` say what was typed, whatever the spacing; the last may be half typed.
        func wordsMatch(_ typed: Text, from start: Int) -> Bool {
            let whole = typed.singulars.joined()
            let partial = typed.words.joined()
            guard !whole.isEmpty, start < words.count else { return false }
            // A plural inside a longer word: "chops" in "Woodchopper". Short ones would match anything.
            if typed.words.count == 1, whole.count > 3, words[start].contains(whole) { return true }
            var ones = ""
            var soFar = ""
            for i in start..<words.count {
                ones += singulars[i]
                soFar += words[i]
                if ones == whole || soFar.hasPrefix(partial) { return true }
                if soFar.count > partial.count + 2 { return false }
            }
            return false
        }
    }

    /// Short forms and the two commonest misspellings, a whole word at a time ("bb" is in "dumbbell").
    private static let shortForms = [
        "db": "dumbbell", "kb": "kettlebell", "bb": "barbell", "bw": "bodyweight",
        "dumbell": "dumbbell", "dumbel": "dumbbell", "barbel": "barbell",
    ]

    /// Words that say how a movement is done, and short forms too risky to read at once: used only when
    /// what was said finds nothing (exerciseSearch.js, LOOSE_WORDS).
    private static let looseWords = [
        "alternating": "", "alternate": "", "alt": "", "left": "", "right": "", "slow": "", "tempo": "",
        "partial": "", "partials": "", "pulse": "", "pulses": "", "pulsing": "", "standing": "", "weighted": "",
        "flye": "fly", "oh": "overhead", "sa": "single arm", "sl": "single leg",
    ]

    /// "crunches" to "crunch", "flyes" and "flies" to "fly", "squats" to "squat"; "press" stays.
    private static func singular(_ word: String) -> String {
        guard word.count > 2, word.hasSuffix("s"), !["ss", "us", "is"].contains(where: word.hasSuffix) else { return word }
        if word.count > 4, ["ies", "yes"].contains(where: word.hasSuffix) { return word.dropLast(3) + "y" }
        if ["ches", "shes", "sses", "xes"].contains(where: word.hasSuffix) { return String(word.dropLast(2)) }
        return String(word.dropLast())
    }

    /// Case and accents ignored.
    static func fold(_ text: String) -> String {
        String(String.UnicodeScalarView(text.lowercased().decomposedStringWithCanonicalMapping.unicodeScalars.filter {
            ![.nonspacingMark, .spacingMark, .enclosingMark].contains($0.properties.generalCategory)
        }))
    }
}
