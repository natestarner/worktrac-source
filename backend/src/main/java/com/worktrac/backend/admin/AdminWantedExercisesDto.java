package com.worktrac.backend.admin;

import java.util.List;

/**
 * Exercises people added as their own, most wanted first, for the admin portal's Exercises tab.
 *
 * @param hiddenNames how many more names too few households added to show. The count only, never a name
 */
public record AdminWantedExercisesDto(int minimumHouseholds, int hiddenNames, List<Wanted> exercises) {

    /** OTHER_NAME: the library has it, as {@code libraryName}. MISSING: it doesn't. IGNORE: it isn't one exercise. */
    public enum Fix { OTHER_NAME, MISSING, IGNORE }

    public record Wanted(String name, int households, Fix fix, String libraryName) {
    }
}
