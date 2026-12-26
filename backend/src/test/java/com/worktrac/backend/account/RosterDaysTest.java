package com.worktrac.backend.account;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;

/** "Last trained N days ago" is counted on the calendar of whoever is looking. */
class RosterDaysTest {

    @ParameterizedTest
    @CsvSource({
            // The clocks go forward on March 8, 2026: a day of 23 hours.
            "2026-03-08T16:00:00Z, 2026-03-09, America/New_York, 1",
            "2026-03-01T16:00:00Z, 2026-03-20, America/New_York, 19",
            // And back on November 1.
            "2026-11-01T16:00:00Z, 2026-11-02, America/New_York, 1",
            "2026-10-25T16:00:00Z, 2026-11-10, America/New_York, 16",
            // New Year, and the other side of the world.
            "2026-12-31T16:00:00Z, 2027-01-01, America/New_York, 1",
            "2026-12-31T16:00:00Z, 2027-01-01, Pacific/Auckland, 0",
            // Late at night is still that day.
            "2026-12-27T04:30:00Z, 2026-12-27, America/New_York, 1",
    })
    void isTheNumberOfMidnightsBetween(Instant then, LocalDate today, ZoneId zone, int days) {
        assertThat(RosterService.daysSince(then, today, zone)).isEqualTo(days);
    }

    @Test
    void neverIsNotANumber() {
        assertThat(RosterService.daysSince(null, LocalDate.of(2026, 3, 9), ZoneId.of("UTC"))).isNull();
    }
}
