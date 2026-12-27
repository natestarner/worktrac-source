package com.worktrac.backend.person;

import jakarta.validation.constraints.NotNull;

public record SuggestWeightsRequest(@NotNull Boolean enabled) {
}
