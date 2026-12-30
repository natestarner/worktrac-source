package com.worktrac.backend.routine;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.SqlParameterValue;
import org.springframework.stereotype.Component;

import java.sql.Types;
import java.util.List;

/**
 * Writes what a person was aiming for in one run ({@code routine_run_targets}, V181), copied when the run
 * opened ({@link RoutineTargets#keepForRun}). History: written once, never changed, whatever happens to the
 * target or the routine.
 *
 * <p>⚠️ ALL OF A RUN'S ROWS GO TO THE DATABASE TOGETHER. An eight-exercise routine with four sets each is 32
 * rows, written while the start holds its person's lock and a connection. Hibernate can't batch rows with an
 * IDENTITY id, so {@code saveAll} made 32 trips, and a class starting together queued behind each other
 * (e2e/barrage, {@code api:starts}).
 */
@Component
class RoutineRunTargetWriter {

    record Row(Long stepId, int position, Integer setCount, TargetValues values) {
    }

    private final JdbcTemplate jdbcTemplate;

    RoutineRunTargetWriter(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    /** The run must already be in the database, in this transaction: these rows point at it. */
    void write(Long runId, List<Row> rows) {
        if (rows.isEmpty()) {
            return;
        }
        // Typed, because a null without a type makes the driver ask the server what the column is.
        jdbcTemplate.batchUpdate("INSERT INTO routine_run_targets (routine_run_id, routine_step_id, position, "
                        + "set_count, target_weight, target_reps, target_reps_max, target_unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                rows.stream().map(row -> new Object[] {
                        runId, row.stepId(), row.position(),
                        new SqlParameterValue(Types.INTEGER, row.setCount()),
                        new SqlParameterValue(Types.DECIMAL, 2, row.values().weight()),
                        new SqlParameterValue(Types.INTEGER, row.values().reps()),
                        new SqlParameterValue(Types.INTEGER, row.values().repsMax()),
                        new SqlParameterValue(Types.NVARCHAR, row.values().unit())}).toList());
    }
}
