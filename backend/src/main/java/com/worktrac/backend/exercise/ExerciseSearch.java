package com.worktrac.backend.exercise;

import java.text.Collator;
import java.text.Normalizer;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * How Huddle finds an exercise by name: the same rule as the app's own search
 * (frontend/src/utils/exerciseSearch.js), so asking an AI app finds what typing in the app finds.
 *
 * <p>⚠️ This is a second copy of that rule, in Java because the AI tools answer on the server and
 * the app's search must work offline. Change both together: shared/exercise-search/cases.json is
 * checked by both sides (ExerciseSearchCasesTest here, exerciseSearch.test.js there), so a change to
 * one copy alone fails that side's tests.
 *
 * <p>Every word typed must be in the name, in any order ("barbell squat" finds "Barbell Back Squat").
 * Ranked: the name starts with what was typed, then contains it, then contains every word; then the
 * same three against another name ("OHP"). Above them all, a whole name, then a whole other name:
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

    private ExerciseSearch() {
    }

    /** Whether a name matches what was typed (the History and PRs filter's rule). Blank matches all. */
    public static boolean matches(String name, String term) {
        String raw = raw(term);
        if (raw.isEmpty()) return true;
        return name != null && rank(name, raw, tokens(raw)) != null;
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
        String raw = raw(term);
        if (raw.isEmpty()) return List.of();
        List<String> tokens = tokens(raw);
        // English, as the app's localeCompare is for its English names: case and accents tie first.
        Collator collator = Collator.getInstance(Locale.ENGLISH);
        record Ranked<T>(T item, String name, int tier) {
        }
        return catalog.stream()
                .map(e -> {
                    Integer tier = tier(name.apply(e), aliases.apply(e), raw, tokens);
                    return tier == null ? null : new Ranked<>(e, name.apply(e), tier);
                })
                .filter(r -> r != null)
                .sorted(Comparator.<Ranked<T>>comparingInt(Ranked::tier)
                        .thenComparingInt(r -> tokens(raw(r.name())).size())
                        .thenComparing(Ranked::name, collator))
                .map(Ranked::item)
                .toList();
    }

    private static Integer tier(String name, List<String> aliases, String raw, List<String> tokens) {
        if (fold(name).equals(raw)) return EXACT_NAME_TIER;
        if (aliases != null && aliases.stream().anyMatch(a -> a != null && fold(a).equals(raw))) {
            return EXACT_ALIAS_TIER;
        }
        Integer byName = rank(name, raw, tokens);
        if (byName != null) return byName;
        Integer byAlias = best(aliases, raw, tokens);
        return byAlias == null ? null : ALIAS_TIER + byAlias;
    }

    private static String raw(String term) {
        return term == null ? "" : fold(EDGE_SPACES.matcher(term).replaceAll(""));
    }

    /**
     * Case and accents ignored for MATCHING: "emile" finds "Émile". Lowercase, decompose, drop the
     * combining marks -- the same three steps as exerciseSearch.js#foldForSearch. The same-name check
     * in {@link #searchable} keeps SQL Server's accent-sensitive comparison.
     */
    static String fold(String text) {
        return MARKS.matcher(Normalizer.normalize(text.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)).replaceAll("");
    }

    private static List<String> tokens(String raw) {
        return Arrays.stream(SPACES.split(raw)).filter(t -> !t.isEmpty()).toList();
    }

    /** 0 starts with it, 1 contains it, 2 contains every word; null no match. */
    private static Integer rank(String name, String raw, List<String> tokens) {
        String lower = fold(name);
        if (lower.startsWith(raw)) return 0;
        if (lower.contains(raw)) return 1;
        if (tokens.stream().allMatch(lower::contains)) return 2;
        return null;
    }

    private static Integer best(List<String> names, String raw, List<String> tokens) {
        if (names == null) return null;
        Integer best = null;
        for (String name : names) {
            Integer tier = name == null ? null : rank(name, raw, tokens);
            if (tier != null && (best == null || tier < best)) best = tier;
        }
        return best;
    }
}
