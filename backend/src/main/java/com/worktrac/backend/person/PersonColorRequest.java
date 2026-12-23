package com.worktrac.backend.person;

import jakarta.validation.constraints.NotNull;

/** One of {@link PersonColor}'s keys. */
public record PersonColorRequest(@NotNull String color) {
}
