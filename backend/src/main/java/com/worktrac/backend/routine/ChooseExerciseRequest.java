package com.worktrac.backend.routine;

import jakarta.validation.constraints.NotNull;

/** The exercise a person does at a step from now on; the routine's own takes their choice away. */
public record ChooseExerciseRequest(@NotNull Long exerciseId) {
}
