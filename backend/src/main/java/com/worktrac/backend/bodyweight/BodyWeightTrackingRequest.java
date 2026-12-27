package com.worktrac.backend.bodyweight;

import jakarta.validation.constraints.NotNull;

/** @param adult the person turning it on said this person is 18 or older; needed to turn it on */
public record BodyWeightTrackingRequest(@NotNull Boolean enabled, Boolean adult) {
}
