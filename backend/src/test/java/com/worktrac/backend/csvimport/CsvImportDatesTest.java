package com.worktrac.backend.csvimport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** A day that never was, or a year typed wrong, is refused by its row instead of landing somewhere in History. */
class CsvImportDatesTest {

    private final CsvImportParser parser =
            new CsvImportParser(Clock.fixed(Instant.parse("2026-12-30T12:00:00Z"), ZoneOffset.UTC));

    private ParsedImport withDate(String date) {
        return parser.parse("Date,Exercise,Weight,Reps\n" + date + ",Bench Press,135,5\n", "lb");
    }

    @ParameterizedTest
    @CsvSource({
            "2026-12-30, true", "2026-12-31, true", "12/3/2026, true", "2026/2/28, true", "2024-02-29, true",
            "2026-02-30, false", "2/29/2026, false", "2062-12-30, false", "1926-12-30, false", "0026-12-30, false",
    })
    void takesOnlyADayThatCanBe(String date, boolean taken) {
        assertThat(withDate(date).rowErrors().isEmpty()).isEqualTo(taken);
    }

    @Test
    void saysWhatToDoWithSemicolons() {
        assertThatThrownBy(() -> parser.parse("Date;Exercise;Weight;Reps\n2026-12-30;Bench Press;135;5\n", "lb"))
                .hasMessageContaining("semicolons");
    }
}
