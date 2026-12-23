package com.worktrac.backend.routine;

import jakarta.validation.constraints.NotNull;

/** Update my copy, or Keep mine: the source's version the person was shown (RoutineUpdateDto). */
public record RoutineUpdateRequest(@NotNull Integer version) {
}
