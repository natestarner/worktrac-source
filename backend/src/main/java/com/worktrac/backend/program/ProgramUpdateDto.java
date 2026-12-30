package com.worktrac.backend.program;

import com.worktrac.backend.routine.RoutineChangeCounts;
import java.util.List;

/**
 * What "Update my copy" would change in a program: the copy as it is now against its source as it is now.
 * Facts, not sentences: the app words them (utils/programUpdate.js).
 *
 * <p>{@code version} is the source's version these were read from; Update and Keep mine send it back, so nobody
 * accepts a change they weren't shown. {@code nameTo} and {@code timesTo} are null when they stay as they are.
 *
 * @param noteChanged    the program's own note is another one now
 * @param weeks          the weeks whose name or note becomes another one
 * @param targetWeeks    the weeks that ask for other sets or reps (V227)
 * @param coverChanged   its creator has put another photo on it (V234)
 * @param reorderedWeeks the weeks whose workouts come in another order
 */
public record ProgramUpdateDto(int version, String sourceName, String nameTo, int timesFrom, Integer timesTo,
                               boolean noteChanged, List<Workout> workouts, List<Integer> reorderedWeeks,
                               List<ChangedRoutine> routines, List<WeekText> weeks,
                               List<Integer> targetWeeks, boolean coverChanged) {

    static final String ADDED = "added";
    static final String REMOVED = "removed";
    static final String MOVED = "moved";
    static final String REPLACED = "replaced";

    /**
     * One workout added, taken out, moved to another week or given another routine.
     *
     * @param week     where it will be, or was for one taken out
     * @param fromWeek a moved one's week until now, else null
     * @param toName   a replaced one's new routine, else null
     */
    public record Workout(String kind, int week, Integer fromWeek, String name, String toName) {
    }

    /** @param name the week's name from now on, null for none; the same as {@code was} when only its note changed */
    public record WeekText(int week, String name, String was) {
    }

    /** @param edited the person has changed this one themselves, and the update replaces that */
    public record ChangedRoutine(String name, boolean edited, RoutineChangeCounts changes) {
    }
}
