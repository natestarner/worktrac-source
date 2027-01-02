package com.worktrac.backend.csvimport;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** A spreadsheet somebody kept themselves: its own headings are read, or named, and never left out in silence. */
class CsvImportColumnsTest {

    private final CsvImportParser parser =
            new CsvImportParser(Clock.fixed(Instant.parse("2026-12-30T12:00:00Z"), ZoneOffset.UTC));

    private ParsedImport.ParsedRow first(ParsedImport parsed) {
        return parsed.sessions().get(0).rows().get(0);
    }

    // 2.7's end user test, JRN-F2: ten weeks of 155 lb came in as bodyweight.
    @ParameterizedTest
    @CsvSource({
            "Weight (lb), lb", "weight (lbs), lb", "Weight lb, lb", "Weight_lbs, lb", "WEIGHT (Pounds), lb", "Weight[kg], kg",
            "Weight (kg), kg", "Weight (kgs), kg", "Weight in kg, kg",
    })
    void readsTheUnitInTheWeightHeading(String heading, String unit) {
        ParsedImport parsed = parser.parse("Date,Exercise," + heading + ",Reps\n2026-12-20,Bench Press,155,5\n", "kg".equals(unit) ? "lb" : "kg");

        assertThat(first(parsed).weight()).isEqualByComparingTo("155");
        assertThat(first(parsed).unit()).isEqualTo(unit);
        assertThat(parsed.unusedColumns()).isEmpty();
        assertThat(parsed.appliedDefaults()).noneMatch(d -> d.contains("Weight") || d.contains("units"));
    }

    @Test
    void aUnitOnTheRowWinsAndAWeightColumnIsTheOneRead() {
        ParsedImport parsed = parser.parse("Date,Exercise,Weight (lb),Unit,Reps\n2026-12-20,Bench Press,70,kg,5\n", "lb");
        assertThat(first(parsed).unit()).isEqualTo("kg");

        ParsedImport both = parser.parse("Date,Exercise,Weight (kg),Weight,Reps\n2026-12-20,Bench Press,70,155,5\n", "lb");
        assertThat(first(both).weight()).isEqualByComparingTo("155");
        assertThat(both.unusedColumns()).containsExactly("Weight (kg)");
    }

    @Test
    void namesEveryHeadingItDoesNotKnow() {
        ParsedImport parsed = parser.parse("Date,Exercise,Body Weight,Load, Notes ,Reps\n2026-12-20,Bench Press,180,155,Easy,5\n", "lb");
        assertThat(parsed.unusedColumns()).containsExactly("Body Weight", "Load", "Notes");
        assertThat(first(parsed).weight()).isEqualByComparingTo("0");
    }

    @Test
    void saysHowTimesAreReadOnlyForAFileThatDoesNot() {
        assertThat(parser.parse("Date,Time,Exercise,Reps\n2026-11-10,7:02 AM,Push-up,5\n", "lb").timeReadAsUtc())
                .isEqualTo(Instant.parse("2026-11-10T07:02:00Z"));
        assertThat(parser.parse("Date,Exercise,Reps\n2026-11-10,Push-up,5\n", "lb").timeReadAsUtc()).isNull();
        assertThat(parser.parse("Date,Time,Session Start,Exercise,Reps\n2026-11-10,07:02:00,2026-11-10 07:00:00,Push-up,5\n", "lb")
                .timeReadAsUtc()).isNull();
        assertThat(parser.parse("Date,Time,Time Zone,Exercise,Reps\n2026-11-10,07:02:00,America/New_York,Push-up,5\n", "lb")
                .timeReadAsUtc()).isNull();
    }
}
