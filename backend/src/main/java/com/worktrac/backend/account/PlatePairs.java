package com.worktrac.backend.account;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * The plates a household owns: how many pairs of each size, in pounds and in kilos apart
 * ({@code accounts.plate_pairs}, V193). A unit that isn't there has a full gym set, as many of each as it takes,
 * and so has one that lists only change plates.
 *
 * <p>Stored as {@code lb 45=2 35=0 2.5=1 0.5=1|kg 0.5=1}: change plates only where there are some. The server only keeps the list: which plates go on
 * a bar is worked out on the phone (frontend utils/plates.js, which has the same sizes).
 */
final class PlatePairs {

    static final int MAX_PAIRS = 20;

    private static final Map<String, List<String>> SIZES = Map.of(
            "lb", List.of("55", "45", "35", "25", "10", "5", "2.5"),
            "kg", List.of("25", "20", "15", "10", "5", "2.5", "1.25"));

    private static final Map<String, List<String>> CHANGE_SIZES = Map.of(
            "lb", List.of("1.25", "1", "0.75", "0.5", "0.25"),
            "kg", List.of("1", "0.75", "0.5", "0.25"));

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
        Map<String, Integer> checked = pairs == null ? Map.of() : checked(unit, pairs);
        if (checked.isEmpty()) {
            units.remove(unit);
        } else {
            units.put(unit, checked);
        }
        return units.isEmpty() ? null : units.entrySet().stream()
                .map(entry -> entry.getKey() + entry.getValue().entrySet().stream()
                        .map(pair -> " " + pair.getKey() + "=" + pair.getValue())
                        .collect(Collectors.joining()))
                .collect(Collectors.joining("|"));
    }

    // Heaviest first. Listing any ordinary plate lists them all, one that wasn't sent as none.
    private static Map<String, Integer> checked(String unit, Map<String, Integer> pairs) {
        List<String> sizes = SIZES.get(unit);
        List<String> changeSizes = CHANGE_SIZES.get(unit);
        for (Map.Entry<String, Integer> pair : pairs.entrySet()) {
            if (!sizes.contains(pair.getKey()) && !changeSizes.contains(pair.getKey())) {
                throw new IllegalArgumentException("That isn't a plate size Huddle knows.");
            }
            Integer count = pair.getValue();
            if (count != null && (count < 0 || count > MAX_PAIRS)) {
                throw new IllegalArgumentException("Use 0 to " + MAX_PAIRS + " pairs of a plate.");
            }
        }
        Map<String, Integer> all = new LinkedHashMap<>();
        if (sizes.stream().anyMatch(pairs::containsKey)) {
            sizes.forEach(size -> all.put(size, countOf(pairs, size)));
        }
        changeSizes.stream().filter(size -> countOf(pairs, size) > 0)
                .forEach(size -> all.put(size, countOf(pairs, size)));
        return all;
    }

    private static int countOf(Map<String, Integer> pairs, String size) {
        Integer count = pairs.get(size);
        return count == null ? 0 : count;
    }
}
