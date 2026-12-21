package com.worktrac.backend.explore;

import jakarta.validation.constraints.NotNull;

public record AdminExploreShownRequest(@NotNull Boolean shown) {
}
