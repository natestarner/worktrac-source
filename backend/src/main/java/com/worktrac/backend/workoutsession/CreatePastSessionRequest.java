package com.worktrac.backend.workoutsession;

import jakarta.validation.constraints.NotNull;

import java.time.Instant;

// timeZone is the device's, which is the zone the date and time were typed in. Optional and never refused.
public record CreatePastSessionRequest(@NotNull Instant startedAt, String timeZone) {
}
