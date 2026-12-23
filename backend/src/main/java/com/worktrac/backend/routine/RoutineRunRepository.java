package com.worktrac.backend.routine;

import com.worktrac.backend.person.Person;
import com.worktrac.backend.workoutset.WorkoutSet;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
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

    // The names of the person's runs that have a set in this workout, first started first: what the
    // workout may be named for once a run that saved nothing gives its name up.
    @Query("""
            SELECT r.routineName FROM RoutineRun r
            WHERE r.personId = :personId
              AND EXISTS (SELECT 1 FROM WorkoutSet s
                          WHERE s.routineRunId = r.id AND s.person.id = :personId AND s.session.id = :sessionId)
            ORDER BY r.startedAt ASC, r.id ASC
            """)
    List<String> findNamesOfRunsWithSetsIn(@Param("personId") Long personId, @Param("sessionId") Long sessionId);

    @Query("""
            SELECT COUNT(s) > 0 FROM WorkoutSet s WHERE s.routineRunId = :runId AND s.person.id = :personId
            """)
    boolean hasSets(@Param("personId") Long personId, @Param("runId") Long runId);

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

    // Per routine: [routine_id, times done, the latest run's start (UTC), its key, a person who took part
    // in it]. Runs count only with a set. ONE statement for the person's whole Routines list, never one
    // per routine (the list is opened constantly); the latest run is picked by ROW_NUMBER so its key
    // comes from the same row as its start. Rows rather than a projection: a native DATETIME2 does not
    // map to Instant, and the database's clock is UTC (application.yml), which RoutineRunService
    // converts from.
    //
    // The last column (phase 2b) is who did that latest run together: one row per person whose run
    // shares its group key and has a set, scoped to the account. A run started alone (no group key)
    // gives one row with a null person, so a routine yields between one row and one per person in the
    // household. It is what "Who's doing this?" ticks the next time this person starts the routine.
    @Query(value = """
            WITH done AS (
                SELECT r.routine_id, r.client_key, r.started_at, r.group_key,
                       ROW_NUMBER() OVER (PARTITION BY r.routine_id ORDER BY r.started_at DESC, r.id DESC) AS rn,
                       COUNT(*) OVER (PARTITION BY r.routine_id) AS times_done
                FROM routine_runs r
                WHERE r.person_id = :personId AND r.routine_id IS NOT NULL
                  AND EXISTS (SELECT 1 FROM workout_sets s
                              WHERE s.routine_run_id = r.id AND s.person_id = :personId)
            )
            SELECT d.routine_id, d.times_done, d.started_at, d.client_key, o.person_id
            FROM done d
            LEFT JOIN routine_runs o
              ON d.group_key IS NOT NULL AND o.group_key = d.group_key
             AND EXISTS (SELECT 1 FROM workout_sets s WHERE s.routine_run_id = o.id AND s.person_id = o.person_id)
             AND EXISTS (SELECT 1 FROM people p WHERE p.id = o.person_id AND p.account_id = :accountId)
            WHERE d.rn = 1
            """, nativeQuery = true)
    List<Object[]> tallyByRoutine(@Param("personId") Long personId, @Param("accountId") Long accountId);

    // Everyone in the account who did this routine together with this person (phase 2b): the people
    // whose runs share a group key with one of this person's runs of it since `floor`, counting only
    // runs with a set on both sides. The person themselves is included whenever they have such a run.
    // For the report's "Who"; a run started alone has no group key and adds nobody.
    @Query("""
            SELECT p FROM Person p
            WHERE p.account.id = :accountId
              AND EXISTS (
                  SELECT 1 FROM RoutineRun o
                  WHERE o.personId = p.id
                    AND EXISTS (SELECT 1 FROM WorkoutSet s WHERE s.routineRunId = o.id AND s.person.id = o.personId)
                    AND o.groupKey IN (
                        SELECT m.groupKey FROM RoutineRun m
                        WHERE m.personId = :personId AND m.routineId = :routineId
                          AND m.groupKey IS NOT NULL AND m.startedAt >= :floor
                          AND EXISTS (SELECT 1 FROM WorkoutSet t WHERE t.routineRunId = m.id AND t.person.id = :personId)))
            ORDER BY p.name ASC, p.id ASC
            """)
    List<Person> findTogetherWith(@Param("personId") Long personId, @Param("routineId") Long routineId,
                                  @Param("accountId") Long accountId, @Param("floor") Instant floor);
}
