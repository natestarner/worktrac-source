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
                               List<Detail> routine, List<Step> steps,
                               List<Circuit> circuitsNow, List<Circuit> circuitsThen) {

    public static final String ADDED = "added";
    public static final String REMOVED = "removed";
    public static final String CHANGED = "changed";
    public static final String MOVED = "moved";

    static final String COVER = "cover";
    static final String TARGETS = "targets";
    static final String CIRCUIT = "circuit";
    static final String ALTERNATIVE = "alternative";
    static final String ALTERNATIVE_KEPT = "alternativeKept";
    static final String ALTERNATIVE_NOTE = "alternativeNote";
    static final String ALTERNATIVE_EXERCISE = "alternativeExercise";

    /**
     * One exercise's change. An added step's details are its own settings (each {@code from} null).
     * {@code position}: where it now sits, from 1; null on a removed one.
     */
    public record Step(String kind, String exerciseName, String imageKey, Integer position, List<Detail> details) {
    }

    /**
     * One circuit of the copy ({@code circuitsNow}) or of its source ({@code circuitsThen}), in order (V206).
     * Both lists are empty unless one of the two routines has circuits; a routine without them is then its one
     * group. {@code was}: on the source's, which of the copy's it is, from 0, or null for a new one.
     * {@code exercises} and {@code firstExercise} are what the app needs to call an unnamed one something.
     */
    public record Circuit(Integer was, CircuitDto circuit, int exercises, String firstExercise) {
    }

    /**
     * One changed setting. {@code field}: name, type, rounds, roundRest or cover (another photo, with nothing before
     * or after) on the routine; section, time,
     * rest, note or position (it moved too) on a step. A time is its seconds or "until_done", a rest its seconds (null for none)
     * or, between rounds, "until_ready". An alternative (V182) is its exercise's name, in {@code to} when
     * added and in {@code from} when taken off: alternativeKept when the person does that one, which stays
     * theirs. alternativeNote is the exercise and its new note. circuit is which of circuitsNow it was in and which
     * of circuitsThen it is in now, from 0, when that isn't the same circuit. targets is the plan's sets and reps
     * (V226) as {@link PlanTarget#text} writes them, null for none.
     * video (whose it is), picture (its key), muscles and loadType are the exercise's own (ExerciseComparison), null for
     * none; alternativeExercise is one of those four, in {@code to}, of the alternative named in {@code from}.
     */
    public record Detail(String field, String from, String to) {
    }
}
