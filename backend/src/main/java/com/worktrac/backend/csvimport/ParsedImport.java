package com.worktrac.backend.csvimport;

import com.worktrac.backend.workoutset.SetDistance;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

// The file, understood but not yet reconciled against anything in the database. Everything here
// is derivable from the text alone; exercise resolution, duplicate detection and writing all
// happen afterwards in CsvImportService.
public record ParsedImport(
        List<ParsedSession> sessions,
        List<ImportRowError> rowErrors,
        List<String> appliedDefaults,
        List<String> ignoredColumns,
        // Headings nothing reads, and the first time in a file whose times are somebody's own: see ImportPreviewDto.
        List<String> unusedColumns,
        Instant timeReadAsUtc) {

    // One workout. Either a Session Start value the file supplied, or every row sharing a Date --
    // see CsvImportParser for why the fallback is deliberately that blunt.
    public record ParsedSession(
            Instant startedAt,
            Instant endedAt,
            boolean manual,
            // As the file wrote it, or null. WorkoutSession keeps one it knows.
            String timeZone,
            List<ParsedRow> rows) {
    }

    // One set. Exactly one of reps/durationSeconds is set, and unit and weight have already had
    // their defaults applied, so nothing downstream has to think about absent columns.
    public record ParsedRow(
            int line,
            String exerciseName,
            Instant createdAt,
            Integer setNumber,
            BigDecimal weight,
            String unit,
            int reps,
            Integer durationSeconds,
            Integer restSeconds,
            String exerciseNote,
            boolean favorite,
            List<String> tags,
            String sessionNote,
            // Muscle names or codes as the file wrote them; empty when the file has none.
            List<String> primaryMuscles,
            List<String> secondaryMuscles,
            // A timed routine's set facts; NONE when the file has none of them.
            TimedFacts timed,
            // How far a timed set went, or null: none in the file, or one that can't be stored.
            SetDistance distance,
            // Marked as a warm-up. False when the file doesn't say.
            boolean warmup) {

        public boolean isHold() {
            return durationSeconds != null;
        }
    }

    // The four columns a timed routine's review saves beside the measure (V145, V148), as the file
    // said them. WorkoutSet#recordTimedStep decides which of them the set can carry.
    public record TimedFacts(Integer elapsedSeconds, boolean clockTimed, boolean weightNotRecorded,
                             boolean repsNotRecorded) {
        public static final TimedFacts NONE = new TimedFacts(null, false, false, false);
    }
}
