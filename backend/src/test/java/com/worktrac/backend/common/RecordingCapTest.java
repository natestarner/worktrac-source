package com.worktrac.backend.common;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

// The bound shared by every table a request with nobody signed in can add a row to
// (server_errors, registration refusals, unverified billing webhooks).
class RecordingCapTest {

    private static final Instant START = Instant.parse("2026-12-02T10:00:00Z");

    @Test
    void allowsTheCapInAWindowThenDropsTheRest() {
        RecordingCap cap = new RecordingCap("test rows", Duration.ofHours(1), 3);

        assertThat(cap.tryRecord(START)).isTrue();
        assertThat(cap.tryRecord(START.plusSeconds(10))).isTrue();
        assertThat(cap.tryRecord(START.plusSeconds(20))).isTrue();
        assertThat(cap.tryRecord(START.plusSeconds(30))).isFalse();
        assertThat(cap.tryRecord(START.plusSeconds(3599))).isFalse();
    }

    @Test
    void theNextWindowStartsAgain() {
        RecordingCap cap = new RecordingCap("test rows", Duration.ofHours(1), 1);

        assertThat(cap.tryRecord(START)).isTrue();
        assertThat(cap.tryRecord(START.plusSeconds(1))).isFalse();
        assertThat(cap.tryRecord(START.plus(Duration.ofHours(1)))).isTrue();
        assertThat(cap.tryRecord(START.plus(Duration.ofHours(1)).plusSeconds(1))).isFalse();
    }
}
