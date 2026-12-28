package com.worktrac.backend.routine;

import com.worktrac.backend.cover.CoverDto;
import java.util.List;

/**
 * A shared routine as anyone with its link sees it (GET /api/shared/{code}, signed in or not), and as
 * an Explore card shows it. Deliberately only the routine itself: no routine, person, account or user
 * ids, nobody's own targets or weights, no done counts, no photos of anyone's own exercises.
 * Step notes are part of the routine, and the share sheet says so.
 *
 * <p>{@code sharedBy} is "Pat S." (SharedByName), or the creator's name ("Huddle") for a creator's
 * routine, in which case {@code creator} is set too. {@code imageKey} names the
 * exercise's picture: a library drawing, or the one chosen for somebody's own exercise. Null for none.
 *
 * <p>{@code tags} holds only Huddle's own workout types ({@link RoutineTags#WORKOUT_TYPES}): a household's
 * own words never leave it. A step's muscles, whether it counts toward them and its distance style are what
 * the app suggests a workout type from, and are public facts of a library exercise. So is its load type, which
 * is how the app knows to say "No equipment".
 *
 * <p>A step's {@code plan} (V226) is the sets and reps it asks for, or null: a link from before them has none.
 *
 * <p>{@code circuits} (V206) are as on RoutineDto, except that a circuit's {@code id}, and so a step's
 * {@code circuitId}, is only its place from 1.
 *
 * <p>{@code cover} is a creator's photo (V234), null for none and on everybody else's routine.
 */
public record SharedRoutineDto(String code, String name, String routineType, int rounds,
                               Integer roundRestSeconds, boolean roundRestUntilReady,
                               String sharedBy, Creator creator, List<Step> exercises,
                               List<String> tags, boolean suggestedTagOff, List<CircuitDto> circuits,
                               CoverDto cover) {

    public record Creator(String key, String name, String photoFocus) {
    }

    public record Step(String exerciseName, String trackingType, String section, String stepMode,
                       Integer durationSeconds, Integer restAfterSeconds, String note, String imageKey,
                       List<Alternative> alternatives, List<String> primaryMuscles,
                       boolean countsTowardMuscles, String distanceStyle, String loadType, Long circuitId,
                       PlanTarget plan) {
    }

    /** An exercise that can stand in for the step's (V182). Nobody's own choice is ever shown here. */
    public record Alternative(String exerciseName, String note, String imageKey) {
    }
}
