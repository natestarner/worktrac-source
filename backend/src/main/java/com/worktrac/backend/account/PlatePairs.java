package com.worktrac.backend.account;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * The plates a household owns: how many pairs of each size, in pounds and in kilos apart
 * ({@code accounts.plate_pairs}, V193). A unit that isn't there has a full gym set, as many of each as it takes.
 *
 * <p>Stored as {@code lb 45=2 35=0 2.5=1|kg 20=1}. The server only keeps the list: which plates go on
 * a bar is worked out on the phone (frontend utils/plates.js, which has the same sizes).
 */
final class PlatePairs {

    static final int MAX_PAIRS = 20;

    private static final Map<String, List<String>> SIZES = Map.of(
            "lb", List.of("55", "45", "35", "25", "10", "5", "2.5"),
            "kg", List.of("25", "20", "15", "10", "5", "2.5", "1.25"));

    private PlatePairs() {
    }

    static Map<String, Map<String, Integer>> parse(String stored) {
        Map<String, Map<String, Integer>> units = new LinkedHashMap<>();
        if (stored == null || stored.isBlank()) {
            return units;
        }
        for (String part : stored.split("\\|")) {
            String[] words = part.split(" ");
            Map<String, Integer> pairs = new LinkedHashMap<>();
            Arrays.stream(words).skip(1).map(word -> word.split("="))
                    .forEach(pair -> pairs.put(pair[0], Integer.valueOf(pair[1])));
            units.put(words[0], pairs);
        }
        return units;
    }

    /** {@code stored} with one unit's list replaced, or back to a full gym set where {@code pairs} is null. */
    static String with(String stored, String unit, Map<String, Integer> pairs) {
        Map<String, Map<String, Integer>> units = parse(stored);
        if (pairs == null) {
            units.remove(unit);
        } else {
            units.put(unit, checked(unit, pairs));
        }
        return units.isEmpty() ? null : units.entrySet().stream()
                .map(entry -> entry.getKey() + entry.getValue().entrySet().stream()
                        .map(pair -> " " + pair.getKey() + "=" + pair.getValue())
                        .collect(Collectors.joining()))
                .collect(Collectors.joining("|"));
    }

    // Every size of the unit, heaviest first, a size that wasn't sent as none.
    private static Map<String, Integer> checked(String unit, Map<String, Integer> pairs) {
        List<String> sizes = SIZES.get(unit);
        if (!sizes.containsAll(pairs.keySet())) {
            throw new IllegalArgumentException("That isn't a plate size Huddle knows.");
        }
        Map<String, Integer> all = new LinkedHashMap<>();
        for (String size : sizes) {
            Integer count = pairs.get(size);
            if (count != null && (count < 0 || count > MAX_PAIRS)) {
                throw new IllegalArgumentException("Use 0 to " + MAX_PAIRS + " pairs of a plate.");
            }
            all.put(size, count == null ? 0 : count);
        }
        return all;
    }
}
