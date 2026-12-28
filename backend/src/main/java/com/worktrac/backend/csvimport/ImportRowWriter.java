package com.worktrac.backend.csvimport;

import com.worktrac.backend.workoutsession.WorkoutSession;
import com.worktrac.backend.workoutset.WorkoutSet;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.SqlParameterValue;
import org.springframework.stereotype.Component;

import java.sql.Types;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

/**
 * Writes an import's workouts, sets and session notes, many rows to a trip.
 *
 * <p>⚠️ NOT {@code saveAll}. Hibernate can't batch rows with an IDENTITY id, so 1,200 sets were 1,200 trips
 * to the database. On lower that passed the 60 seconds the app waits (IMPORT_TIMEOUT_MS), and the person was
 * told the import failed while it was still being saved.
 *
 * <p>The entities are only carriers here, never persisted: their constructors and normalisers decide what a
 * row may say, exactly as for one logged in the app. A column added to {@link WorkoutSet} or
 * {@link WorkoutSession} that a file can carry has to be added here too.
 */
@Component
class ImportRowWriter {

    record SetRow(Long sessionId, WorkoutSet set) {
    }

    record NoteRow(Long sessionId, Long exerciseId, String note) {
    }

    private final JdbcTemplate jdbcTemplate;

    ImportRowWriter(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    /** Returns the new ids, in the order the sessions were given. */
    List<Long> writeSessions(Long personId, Long batchId, List<WorkoutSession> sessions, Instant now) {
        if (sessions.isEmpty()) {
            return List.of();
        }
        jdbcTemplate.batchUpdate("INSERT INTO workout_sessions (person_id, started_at, ended_at, last_activity_at, "
                        + "manual, created_at, import_batch_id, time_zone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                sessions.stream().map(session -> new Object[] {
                        personId, time(session.getStartedAt()), time(session.getEndedAt()),
                        time(session.getLastActivityAt()), session.isManual(), time(now), batchId,
                        new SqlParameterValue(Types.NVARCHAR, session.getTimeZone())}).toList());
        // One INSERT per row, in order, so the ids rise in the order given. The batch is this import's own.
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM workout_sessions WHERE import_batch_id = ? AND person_id = ? ORDER BY id",
                Long.class, batchId, personId);
        if (ids.size() != sessions.size()) {
            throw new IllegalStateException("Import batch " + batchId + " wrote " + ids.size() + " workouts, not "
                    + sessions.size());
        }
        return ids;
    }

    void writeSets(Long personId, Long batchId, List<SetRow> rows) {
        if (rows.isEmpty()) {
            return;
        }
        // Typed, because a null without a type makes the driver ask the server what the column is.
        jdbcTemplate.batchUpdate("INSERT INTO workout_sets (session_id, person_id, exercise_id, weight, reps, "
                        + "duration_seconds, unit, created_at, rest_seconds, elapsed_seconds, clock_timed, "
                        + "weight_not_recorded, reps_not_recorded, distance, distance_unit, warmup, import_batch_id) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                rows.stream().map(row -> {
                    WorkoutSet set = row.set();
                    return new Object[] {
                            row.sessionId(), personId, set.getExercise().getId(),
                            new SqlParameterValue(Types.DECIMAL, set.getWeight()), set.getReps(),
                            new SqlParameterValue(Types.INTEGER, set.getDurationSeconds()),
                            new SqlParameterValue(Types.NVARCHAR, set.getUnit()), time(set.getCreatedAt()),
                            new SqlParameterValue(Types.INTEGER, set.getRestSeconds()),
                            new SqlParameterValue(Types.INTEGER, set.getElapsedSeconds()),
                            flag(set.isClockTimed()), flag(set.isWeightNotRecorded()), flag(set.isRepsNotRecorded()),
                            new SqlParameterValue(Types.DECIMAL, set.getDistance()),
                            new SqlParameterValue(Types.NVARCHAR, set.getDistanceUnit()),
                            flag(set.isWarmup()), batchId};
                }).toList());
    }

    void writeSessionNotes(Long batchId, List<NoteRow> rows, Instant now) {
        if (rows.isEmpty()) {
            return;
        }
        jdbcTemplate.batchUpdate("INSERT INTO session_exercise_notes (session_id, exercise_id, note, created_at, "
                        + "updated_at, import_batch_id) VALUES (?, ?, ?, ?, ?, ?)",
                rows.stream().map(row -> new Object[] {
                        row.sessionId(), row.exerciseId(), new SqlParameterValue(Types.NVARCHAR, row.note()),
                        time(now), time(now), batchId}).toList());
    }

    // Yes or null, never no: that is how these columns are stored (WorkoutSet).
    private static SqlParameterValue flag(boolean set) {
        return new SqlParameterValue(Types.BIT, set ? Boolean.TRUE : null);
    }

    // UTC, like every stored time. A java.sql.Timestamp would use the server's own zone.
    private static LocalDateTime time(Instant instant) {
        return LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
