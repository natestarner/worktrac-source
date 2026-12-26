package com.worktrac.backend.routine;

import java.util.List;

/**
 * What "Update my copy" would change: the copy as it is now against its source as it is now. Facts, not
 * sentences: the app words them (utils/routineUpdate.js).
 *
 * <p>{@code version} is the source's version these changes were read from; Update and Keep mine send it
 * back, so nobody accepts a change they weren't shown. {@code edited}: the person has changed this
 * copy, so updating replaces that. {@code routine} is what changes about the routine itself, and is
 * empty when only its exercises do.
 */
public record RoutineUpdateDto(int version, String name, String sourceName, boolean edited,
                               List<Detail> routine, List<Step> steps) {

    public static final String ADDED = "added";
    public static final String REMOVED = "removed";
    public static final String CHANGED = "changed";
    public static final String MOVED = "moved";

    static final String ALTERNATIVE = "alternative";
    static final String ALTERNATIVE_KEPT = "alternativeKept";
    static final String ALTERNATIVE_NOTE = "alternativeNote";

    /**
     * One exercise's change. An added step's details are its own settings (each {@code from} null).
     * {@code position}: where it now sits, from 1; null on a removed one.
     */
    public record Step(String kind, String exerciseName, String imageKey, Integer position, List<Detail> details) {
    }

    /**
     * One changed setting. {@code field}: name, type, rounds or roundRest on the routine; section, time,
     * rest, note or position (it moved too) on a step. A time is its seconds or "until_done", a rest its seconds (null for none)
     * or, between rounds, "until_ready". An alternative (V182) is its exercise's name, in {@code to} when
     * added and in {@code from} when taken off: alternativeKept when the person does that one, which stays
     * theirs. alternativeNote is the exercise and its new note.
     */
    public record Detail(String field, String from, String to) {
    }
}
