package com.worktrac.backend.program;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

/** @param trainingDays {@link ProgramPerson#EVERY_DAY}'s bits; null or 0 is not set */
public record TrainingDaysRequest(
        @Min(value = 0, message = "must be a set of days")
        @Max(value = ProgramPerson.EVERY_DAY, message = "must be a set of days") Integer trainingDays) {
}
