package com.worktrac.backend.routine;

import com.worktrac.backend.workoutset.WorkoutSet;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface RoutineRunRepository extends JpaRepository<RoutineRun, Long> {

    // ⚠️ Unscoped on purpose, and only ever followed by a scope check (RoutineRunService):
    // UX_routine_runs_client_key is unique across the whole table, so a lookup narrower than the
    // index would answer "no run" for a key that then fails to insert.
    Optional<RoutineRun> findByClientKey(String clientKey);

    Optional<RoutineRun> findByClientKeyAndPersonId(String clientKey, Long personId);

    // One person's runs of one routine that have at least one set -- a routine started and ended with
    // nothing logged was not done. Oldest first.
    @Query("""
            SELECT r FROM RoutineRun r
            WHERE r.personId = :personId AND r.routineId = :routineId
              AND EXISTS (SELECT 1 FROM WorkoutSet s WHERE s.routineRunId = r.id AND s.person.id = :personId)
            ORDER BY r.startedAt ASC, r.id ASC
            """)
    List<RoutineRun> findDoneRuns(@Param("personId") Long personId, @Param("routineId") Long routineId);

    // The person's sets in their runs of one routine, for the routine's report. Person-scoped twice
    // over: the runs are theirs and so is every set.
    @Query("""
            SELECT s FROM WorkoutSet s JOIN FETCH s.exercise
            WHERE s.person.id = :personId
              AND s.routineRunId IN (SELECT r.id FROM RoutineRun r
                                     WHERE r.personId = :personId AND r.routineId = :routineId)
            ORDER BY s.createdAt ASC, s.id ASC
            """)
    List<WorkoutSet> findSetsInRuns(@Param("personId") Long personId, @Param("routineId") Long routineId);

    // Per routine: [routine_id, times done, the latest run's start (UTC), its key]. Runs count only
    // with a set. ONE statement for the person's whole Routines list, never one per routine (the list
    // is opened constantly); the latest run is picked by ROW_NUMBER so its key comes from the same row
    // as its start. Rows rather than a projection: a native DATETIME2 does not map to Instant, and the
    // database's clock is UTC (application.yml), which RoutineRunService converts from.
    @Query(value = """
            WITH done AS (
                SELECT r.routine_id, r.client_key, r.started_at,
                       ROW_NUMBER() OVER (PARTITION BY r.routine_id ORDER BY r.started_at DESC, r.id DESC) AS rn,
                       COUNT(*) OVER (PARTITION BY r.routine_id) AS times_done
                FROM routine_runs r
                WHERE r.person_id = :personId AND r.routine_id IS NOT NULL
                  AND EXISTS (SELECT 1 FROM workout_sets s
                              WHERE s.routine_run_id = r.id AND s.person_id = :personId)
            )
            SELECT routine_id, times_done, started_at, client_key
            FROM done WHERE rn = 1
            """, nativeQuery = true)
    List<Object[]> tallyByRoutine(@Param("personId") Long personId);
}
