package com.worktrac.backend.person;

import java.util.Arrays;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The 18 colors a person can have (Duet loop 6). Only the key is stored and sent; the hex values live
 * in the frontend's {@code personColors.js}, which lists the same keys.
 *
 * <p>⚠️ The declaration order is the order a new person's color is picked in: the eight the app had
 * before people could choose (also the color of a person with none saved, by place in the household),
 * then the ten added with the picker.
 */
public enum PersonColor {
    TERRACOTTA, BLUE, VIOLET, TEAL, BERRY, BRONZE, FERN, SLATE,
    BRICK, AMBER, OLIVE, SAGE, LAGOON, DENIM, INDIGO, MAUVE, PLUM, STONE;

    /** How many of the values, from the first, are the colors people had by place. */
    private static final int BY_PLACE = 8;

    public String key() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** The color with this key. Anything else is refused (a 400), never stored. */
    public static PersonColor fromKey(String key) {
        return Arrays.stream(values())
                .filter(color -> color.key().equals(key))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("That isn't one of the colors."));
    }

    /** The color somebody signed up with, or the first when they sent none, or one this version doesn't know. */
    public static PersonColor orFirst(String key) {
        return Arrays.stream(values())
                .filter(color -> color.key().equals(key))
                .findFirst()
                .orElse(TERRACOTTA);
    }

    /**
     * The color a new person starts on: the first nobody in the household has, or, once all 18 are
     * taken, the first of those the fewest people have.
     *
     * @param household everyone already in it, oldest first
     */
    static PersonColor nextFor(List<Person> household) {
        Map<PersonColor, Integer> taken = new EnumMap<>(PersonColor.class);
        for (int place = 0; place < household.size(); place++) {
            taken.merge(shownFor(household.get(place), place), 1, Integer::sum);
        }
        return Arrays.stream(values())
                .min(Comparator.comparingInt(color -> taken.getOrDefault(color, 0)))
                .orElse(TERRACOTTA);
    }

    // What the app shows for them: their own color, or the one of their place if none is saved.
    private static PersonColor shownFor(Person person, int place) {
        return Arrays.stream(values())
                .filter(color -> color.key().equals(person.getColor()))
                .findFirst()
                .orElse(values()[place % BY_PLACE]);
    }
}
