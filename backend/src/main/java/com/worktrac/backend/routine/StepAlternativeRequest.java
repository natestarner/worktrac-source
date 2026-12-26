package com.worktrac.backend.routine;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** One alternative on a routine's row, on the way in: an exercise and its own short note (V182). */
public record StepAlternativeRequest(
        @NotNull Long exerciseId,
        @Size(max = 200, message = "must be 200 characters or fewer") String note) {

    static final int MAX = 10;
    static final String MAX_MESSAGE = "cannot hold more than 10 alternatives";
}
