package com.worktrac.backend.program;

import com.worktrac.backend.routine.ProgramStepTarget;
import com.worktrac.backend.routine.ProgramTargets;
import com.worktrac.backend.routine.RoutineRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Negative;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * A whole program: its name, note, times around and every workout, each week's in the order they are listed.
 * What isn't here is taken out.
 */
public record ProgramRequest(
        @NotBlank @Size(max = Program.NAME_MAX, message = "must be 200 characters or fewer") String name,
        @Size(max = Program.NOTE_MAX, message = "must be 500 characters or fewer") String note,
        @NotNull @Min(value = 1, message = "must be 1 or more")
        @Max(value = Program.TIMES_AROUND_MAX, message = "must be 10 or fewer") Integer timesAround,
        @NotEmpty(message = "needs at least one workout")
        @Size(max = Program.WORKOUTS_MAX, message = "cannot hold more than 364 workouts")
        List<@NotNull @Valid Workout> workouts,
        // Each week that has a name or a note (V222). Null leaves them: a build from before them.
        @Size(max = Program.WEEKS_MAX, message = "cannot hold more than 52 weeks")
        List<@NotNull @Valid Week> weeks,
        // Routines changed while the program was being built, before it had its own copies of them, and second copies.
        @Size(max = Program.WORKOUTS_MAX, message = "cannot hold more than 364 routines")
        List<@NotNull @Valid Edited> routines,
        // Making one just like another (Duplicate): that program's id. Its own routines can be named, and are copied.
        Long copyOf) {

    /**
     * @param routineId the routine on the Routines list, as the workouts name it. That one stays as it is: these
     *                  become the program's own copy
     * @param namedAs   what the workouts call this copy, below 0, when the program has another copy of the same routine
     *                  too: always a new one. Null is the routine's own id, as every older build sends it
     * @param changes   as for saving a routine. A new step's {@code id} is below 0, for the targets of a workout to
     *                  name. Null, for a copy that is just like the routine
     */
    public record Edited(@NotNull Long routineId, @Negative Long namedAs, @Valid RoutineRequest changes) {

        Long name() {
            return namedAs != null ? namedAs : routineId;
        }
    }

    /** @param week the number its workouts carry in this request */
    public record Week(
            @NotNull @Min(value = 1, message = "must be 1 or more")
            @Max(value = Program.WEEKS_MAX, message = "must be 52 or fewer") Integer week,
            @Size(max = ProgramWeek.NAME_MAX, message = "must be 40 characters or fewer") String name,
            @Size(max = ProgramWeek.NOTE_MAX, message = "must be 200 characters or fewer") String note) {
    }

    /**
     * @param id the workout this row is, so what people did in it stays with it; null for a new one. One
     *           that isn't in this program is a new one too, never an error, as for a routine's steps
     * @param targets this person's numbers for this workout alone (V223), by the routine's step ids; empty for
     *                the routine's own, null to leave what is there
     * @param plan    a new workout's sets and reps (V227), when it is a copy of one in the program. On any other the
     *                plan is what whoever plans it aims for, and this isn't read
     */
    public record Workout(
            Long id,
            @NotNull @Min(value = 1, message = "must be 1 or more")
            @Max(value = Program.WEEKS_MAX, message = "must be 52 or fewer") Integer week,
            @NotNull Long routineId,
            @Size(max = 100, message = "cannot hold more than 100 targets")
            List<@NotNull @Valid ProgramStepTarget> targets,
            @Size(max = 100, message = "cannot hold more than 100 targets")
            List<ProgramTargets.@NotNull @Valid PlanStep> plan) {
    }
}
