package com.worktrac.backend.exercise;

import java.text.Collator;
import java.text.Normalizer;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.regex.MatchResult;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

/**
 * How Huddle finds an exercise by name: the same rule as the app's own search
 * (frontend/src/utils/exerciseSearch.js), so asking an AI app finds what typing in the app finds.
 *
 * <p>⚠️ This is a second copy of that rule, in Java because the AI tools answer on the server and
 * the app's search must work offline. The Watch has a third (ExerciseSearch.swift). Change them
 * together: shared/exercise-search/cases.json is checked by every side (ExerciseSearchCasesTest here),
 * so a change to one copy alone fails that side's tests.
 *
 * <p>Every word typed must be in the name, in any order ("barbell squat" finds "Barbell Back Squat").
 * Ranked: the name starts with what was typed, then contains it, then contains every word; then the
 * same three against another name ("OHP"), then every word somewhere among all its names. Plurals,
 * hyphens and apostrophes are ignored ("pull ups" finds Pull-up) and "db", "kb", "bb" and "bw" are read
 * as their words. Only when that finds nothing, words like "alternating" are left out and it looks again.
 * Above them all, a whole name, then a whole other name:
 * "Squat" is another name of Barbell Back Squat, so the common version leads and its variations
 * follow. Ties go to the name with fewer words, then alphabetically. The app also matches a main
 * muscle below those; search_exercises has its own muscle input, so that tier is not ported.
 */
public final class ExerciseSearch {

    // JavaScript's \s and trim() both include Unicode spaces (a no-break space, say); Java's need (?U).
    private static final Pattern SPACES = Pattern.compile("(?U)\\s+");
    private static final Pattern EDGE_SPACES = Pattern.compile("(?U)^\\s+|\\s+$");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final int EXACT_NAME_TIER = -2;
    private static final int EXACT_ALIAS_TIER = -1;
    private static final int ALIAS_TIER = 3;
    private static final int TOGETHER_TIER = 6;
    private static final Pattern APOSTROPHES = Pattern.compile("['\u2019]");
    private static final Pattern WORDS = Pattern.compile("[\\p{L}\\p{N}]+");
    // Short forms and the two commonest misspellings, a whole word at a time ("bb" is in "dumbbell").
    private static final Map<String, String> SHORT_FORMS = Map.of("db", "dumbbell", "kb", "kettlebell",
            "bb", "barbell", "bw", "bodyweight", "dumbell", "dumbbell", "dumbel", "dumbbell", "barbel", "barbell");
    // Words that say how a movement is done, and short forms too risky to read at once: used only when what
    // was typed finds nothing (exerciseSearch.js, LOOSE_WORDS).
    private static final Set<String> HOW_WORDS = Set.of("alternating", "alternate", "alt", "left", "right", "slow",
            "tempo", "partial", "partials", "pulse", "pulses", "pulsing", "standing", "weighted");
    private static final Map<String, String> LOOSE_FORMS = Map.of("flye", "fly", "oh", "overhead",
            "sa", "single arm", "sl", "single leg");

    /** Text as the search compares it: the folded letters, its words, and the words without plurals. */
    public record Text(String full, List<String> words, List<String> singulars) {
        public static Text of(String text) {
            String full = WORDS.matcher(APOSTROPHES.matcher(fold(text)).replaceAll(""))
                    .replaceAll(m -> Matcher.quoteReplacement(SHORT_FORMS.getOrDefault(m.group(), m.group())));
            List<String> words = WORDS.matcher(full).results().map(MatchResult::group).toList();
            return new Text(full, words, words.stream().map(ExerciseSearch::singular).toList());
        }

        /** Whether this whole name is what was typed, give or take plurals, hyphens and spaces. */
        public boolean isWhole(Text typed) {
            return full.equals(typed.full)
                    || (!words.isEmpty() && String.join("", singulars).equals(String.join("", typed.singulars)));
        }

        /**
         * Whether both are one exercise written two ways: {@link #isWhole}, the same words in another order, or one
         * long word a single letter out. For the admin report on names people typed (WantedExercises), never for
         * matching anyone's data.
         */
        public boolean isSameNameAs(Text other) {
            if (isWhole(other)) return true;
            if (words.size() != other.words.size()) return false;
            if (singulars.stream().sorted().toList().equals(other.singulars.stream().sorted().toList())) return true;
            List<Integer> different = IntStream.range(0, words.size())
                    .filter(i -> !singulars.get(i).equals(other.singulars.get(i))).boxed().toList();
            return different.size() == 1
                    && oneSlipApart(singulars.get(different.get(0)), other.singulars.get(different.get(0)));
        }

        // One letter added, missing, wrong or swapped with its neighbor ("zercer", "zercher"). Only in a word of
        // five or more letters: "T-bar" and "V-bar" are two exercises.
        private static boolean oneSlipApart(String a, String b) {
            if (a.length() < b.length()) return oneSlipApart(b, a);
            if (b.length() < 5 || a.length() - b.length() > 1) return false;
            int at = 0;
            while (at < b.length() && a.charAt(at) == b.charAt(at)) at++;
            String restA = a.substring(at);
            String restB = b.substring(at);
            if (a.length() > b.length()) return restA.substring(1).equals(restB);
            return restA.substring(1).equals(restB.substring(1))
                    || (restA.length() > 1 && restA.charAt(0) == restB.charAt(1) && restA.charAt(1) == restB.charAt(0)
                            && restA.substring(2).equals(restB.substring(2)));
        }

        boolean says(Text typed) {
            return full.contains(typed.full)
                    || IntStream.range(0, words.size()).anyMatch(i -> wordsMatch(typed, i));
        }

        /** Whether the words from {@code start} say what was typed, whatever the spacing; the last may be half typed. */
        boolean wordsMatch(Text typed, int start) {
            String whole = String.join("", typed.singulars);
            String partial = String.join("", typed.words);
            if (whole.isEmpty() || start >= words.size()) return false;
            // A plural inside a longer word: "chops" in "Woodchopper". Short ones would match anything.
            if (typed.words.size() == 1 && whole.length() > 3 && words.get(start).contains(whole)) return true;
            StringBuilder ones = new StringBuilder();
            StringBuilder typedSoFar = new StringBuilder();
            for (int i = start; i < words.size(); i++) {
                ones.append(singulars.get(i));
                typedSoFar.append(words.get(i));
                if (whole.contentEquals(ones) || typedSoFar.toString().startsWith(partial)) return true;
                if (typedSoFar.length() > partial.length() + 2) return false;
            }
            return false;
        }
    }

    /** What was typed, and each part of it between spaces. */
    private record Typed(Text all, List<Text> tokens) {
        static Typed of(String term) {
            Text all = Text.of(term == null ? "" : EDGE_SPACES.matcher(term).replaceAll(""));
            return new Typed(all, Arrays.stream(SPACES.split(all.full())).filter(t -> !t.isEmpty()).map(Text::of).toList());
        }

        boolean isBlank() {
            return tokens.isEmpty();
        }

        /** The same search read more loosely; blank when that leaves nothing to look for. */
        Typed loosened() {
            return of(all.words().stream().filter(w -> !HOW_WORDS.contains(w))
                    .map(w -> LOOSE_FORMS.getOrDefault(w, w)).collect(Collectors.joining(" ")));
        }

        boolean isLoose() {
            return all.words().stream().anyMatch(w -> HOW_WORDS.contains(w) || LOOSE_FORMS.containsKey(w));
        }
    }

    private ExerciseSearch() {
    }

    /** Whether a name matches what was typed (the History and PRs filter's rule). Blank matches all. */
    public static boolean matches(String name, String term) {
        Typed typed = Typed.of(term);
        if (typed.isBlank()) return true;
        return name != null && rank(Text.of(name), typed) != null;
    }

    /**
     * The catalog minus a library exercise hidden by the household's own of the same name, compared
     * case-insensitively as SQL Server compares names: their row holds their History, and two
     * identical names in one list cannot be told apart.
     */
    public static <T> List<T> searchable(List<T> catalog, Function<T, String> name, Predicate<T> isLibrary) {
        Set<String> own = catalog.stream().filter(isLibrary.negate())
                .map(e -> name.apply(e).toLowerCase(Locale.ROOT)).collect(Collectors.toSet());
        return catalog.stream()
                .filter(e -> !(isLibrary.test(e) && own.contains(name.apply(e).toLowerCase(Locale.ROOT))))
                .toList();
    }

    /** The exercises matching what was typed, best first. Nothing typed finds nothing. */
    public static <T> List<T> search(List<T> catalog, String term, Function<T, String> name,
                                     Function<T, List<String>> aliases, Predicate<T> isLibrary) {
        return ranked(searchable(catalog, name, isLibrary), term, name, aliases);
    }

    /**
     * Every exercise matching what was typed, best first, hiding NONE. For looking data up by name
     * (an AI asking for "RDL"'s stats), where a library exercise's sets count even when the
     * household also has its own of the same name: hiding is for a list a person picks from.
     */
    public static <T> List<T> ranked(List<T> catalog, String term, Function<T, String> name,
                                     Function<T, List<String>> aliases) {
        Typed typed = Typed.of(term);
        List<T> found = ranked(catalog, typed, name, aliases);
        return found.isEmpty() && typed.isLoose() ? ranked(catalog, typed.loosened(), name, aliases) : found;
    }

    /**
     * The exercises a FINISHED name could mean, best first: {@link #ranked}, but only those with every word whole.
     * The search also reads half-typed words, so "Z Press" finds "Squeeze Press".
     */
    public static <T> List<T> withEveryWord(List<T> catalog, String finishedName, Function<T, String> name,
                                            Function<T, List<String>> aliases) {
        Typed typed = Typed.of(finishedName);
        List<String> words = (typed.isLoose() ? typed.loosened() : typed).all().singulars();
        if (words.isEmpty()) return List.of();
        return ranked(catalog, String.join(" ", words), name, aliases).stream()
                .filter(item -> Stream.concat(Stream.of(name.apply(item)), aliases.apply(item).stream())
                        .flatMap(n -> Text.of(n).singulars().stream()).collect(Collectors.toSet()).containsAll(words))
                .toList();
    }

    private static <T> List<T> ranked(List<T> catalog, Typed typed, Function<T, String> name,
                                      Function<T, List<String>> aliases) {
        if (typed.isBlank()) return List.of();
        // English, as the app's localeCompare is for its English names: case and accents tie first.
        Collator collator = Collator.getInstance(Locale.ENGLISH);
        record Ranked<T>(T item, String name, int tier) {
        }
        return catalog.stream()
                .map(e -> {
                    Integer tier = tier(name.apply(e), aliases.apply(e), typed);
                    return tier == null ? null : new Ranked<>(e, name.apply(e), tier);
                })
                .filter(r -> r != null)
                .sorted(Comparator.<Ranked<T>>comparingInt(Ranked::tier)
                        .thenComparingInt(r -> wordCount(r.name()))
                        .thenComparing(Ranked::name, collator))
                .map(Ranked::item)
                .toList();
    }

    private static Integer tier(String name, List<String> aliases, Typed typed) {
        Text own = Text.of(name);
        List<Text> others = aliases == null ? List.of()
                : aliases.stream().filter(Objects::nonNull).map(Text::of).toList();
        if (own.isWhole(typed.all())) return EXACT_NAME_TIER;
        if (others.stream().anyMatch(o -> o.isWhole(typed.all()))) return EXACT_ALIAS_TIER;
        Integer byName = rank(own, typed);
        if (byName != null) return byName;
        Integer byAlias = others.stream().map(o -> rank(o, typed)).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).orElse(null);
        if (byAlias != null) return ALIAS_TIER + byAlias;
        boolean together = typed.tokens().stream()
                .allMatch(t -> own.says(t) || others.stream().anyMatch(o -> o.says(t)));
        return together ? TOGETHER_TIER : null;
    }

    /**
     * Case and accents ignored for MATCHING: "emile" finds "Émile". Lowercase, decompose, drop the
     * combining marks -- the same three steps as exerciseSearch.js#foldForSearch. The same-name check
     * in {@link #searchable} keeps SQL Server's accent-sensitive comparison.
     */
    static String fold(String text) {
        return MARKS.matcher(Normalizer.normalize(text.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)).replaceAll("");
    }

    private static int wordCount(String name) {
        return SPACES.split(EDGE_SPACES.matcher(name).replaceAll("")).length;
    }

    /**
     * "crunches" to "crunch", "flyes" and "flies" to "fly", "squats" to "squat"; "press" stays. Only ever
     * compared with another word put through the same steps, so a wrong guess is harmless.
     */
    private static String singular(String word) {
        int length = word.length();
        if (length < 3 || !word.endsWith("s") || word.endsWith("ss") || word.endsWith("us") || word.endsWith("is")) {
            return word;
        }
        if (length > 4 && (word.endsWith("ies") || word.endsWith("yes"))) return word.substring(0, length - 3) + "y";
        if (word.endsWith("ches") || word.endsWith("shes") || word.endsWith("sses") || word.endsWith("xes")) {
            return word.substring(0, length - 2);
        }
        return word.substring(0, length - 1);
    }

    /** 0 starts with it, 1 contains it, 2 contains every word; null no match. */
    private static Integer rank(Text name, Typed typed) {
        if (name.full().startsWith(typed.all().full()) || name.wordsMatch(typed.all(), 0)) return 0;
        if (name.says(typed.all())) return 1;
        return typed.tokens().stream().allMatch(name::says) ? 2 : null;
    }
}
