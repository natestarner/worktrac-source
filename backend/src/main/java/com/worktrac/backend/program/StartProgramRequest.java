package com.worktrac.backend.program;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Starting a program, or coming back to one.
 *
 * @param personIds    who is starting it; empty or absent is the person in the path
 * @param startAt      where to start, or null: the beginning, or where they stopped if they have done some
 * @param trainingDays {@link ProgramPerson#EVERY_DAY}'s bits; null is not set
 * @param letThemKnow  tell everyone else it is started for ({@link ProgramGiving}); absent is no
 * @param carryingOn   those of them who stopped it partway and go on from there, whatever {@code startAt} says for the
 *                     others; only the app knows who that is (programPlan.js). Absent, as from an older app, is nobody
 */
public record StartProgramRequest(
        @Size(max = 100, message = "cannot be more than 100 people") List<@NotNull Long> personIds,
        @Valid StartAt startAt,
        @Min(value = 0, message = "must be a set of days")
        @Max(value = ProgramPerson.EVERY_DAY, message = "must be a set of days") Integer trainingDays,
        Boolean letThemKnow,
        @Size(max = 100, message = "cannot be more than 100 people") List<@NotNull Long> carryingOn) {

    StartProgramRequest onlyFor(Long personId) {
        return new StartProgramRequest(List.of(personId), startAt, trainingDays, null, carryingOn);
    }

    boolean carriesOn(Long personId) {
        return carryingOn != null && carryingOn.contains(personId);
    }

    public record StartAt(
            @NotNull @Min(value = 1, message = "must be 1 or more")
            @Max(value = Program.TIMES_AROUND_MAX, message = "must be 10 or fewer") Integer lap,
            @NotNull @Min(value = 1, message = "must be 1 or more")
            @Max(value = Program.WEEKS_MAX, message = "must be 52 or fewer") Integer week) {
    }
}
