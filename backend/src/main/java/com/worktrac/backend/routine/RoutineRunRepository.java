package com.worktrac.backend.routine;

import com.worktrac.backend.person.Person;
import com.worktrac.backend.workoutset.WorkoutSet;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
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

    interface ProgramOfRun {
        Long getProgramId();

        String getProgramName();

        int getWeek();
    }

    // The program a workout belongs to, for somebody doing it. Nothing for anyone else's.
    @Query(value = """
            SELECT p.id AS programId, p.name AS programName, w.week AS week
            FROM program_workouts w JOIN programs p ON p.id = w.program_id
            WHERE w.id = :workoutId
              AND EXISTS (SELECT 1 FROM program_people d WHERE d.program_id = p.id AND d.person_id = :personId)
            """, nativeQuery = true)
    Optional<ProgramOfRun> findProgramOf(@Param("workoutId") Long workoutId, @Param("personId") Long personId);

    // One person's runs of a routine (by id, its programs' copies among them) that have at least one set -- a routine
    // started and ended with nothing logged was not done. Oldest first.
    @Query("""
            SELECT r FROM RoutineRun r
            WHERE r.personId = :personId AND r.routineId IN :routineIds
              AND EXISTS (SELECT 1 FROM WorkoutSet s WHERE s.routineRunId = r.id AND s.person.id = :personId)
            ORDER BY r.startedAt ASC, r.id ASC
            """)
    List<RoutineRun> findDoneRuns(@Param("personId") Long personId,
                                  @Param("routineIds") java.util.Collection<Long> routineIds);

    // Every run of these routines that has a set, by anyone in the account but this person, oldest
    // first: [person id, name, run]. For the report's "Who has done it". The caller keeps the people this
    // login may see.
    @Query("""
            SELECT p.id, p.name, r FROM RoutineRun r JOIN Person p ON p.id = r.personId
            WHERE r.routineId IN :routineIds AND p.account.id = :accountId AND p.id <> :personId
              AND EXISTS (SELECT 1 FROM WorkoutSet s WHERE s.routineRunId = r.id AND s.person.id = p.id)
            ORDER BY r.startedAt ASC, r.id ASC
            """)
    List<Object[]> findDoneRunsByOthers(@Param("routineIds") java.util.Collection<Long> routineIds,
                                        @Param("accountId") Long accountId, @Param("personId") Long personId);

    // [person, routine name] for anyone in the account in the middle of one of these routines: a run nobody ended, with a
    // set in a workout that is still going.
    @Query("""
            SELECT p, r.routineName FROM RoutineRun r JOIN Person p ON p.id = r.personId
            WHERE r.routineId IN :routineIds AND p.account.id = :accountId AND r.endedAt IS NULL
              AND EXISTS (SELECT 1 FROM WorkoutSet s WHERE s.routineRunId = r.id AND s.person.id = p.id
                            AND s.session.endedAt IS NULL AND s.session.lastActivityAt > :since)
            ORDER BY r.startedAt DESC, r.id DESC
            """)
    List<Object[]> findBeingDone(@Param("routineIds") java.util.Collection<Long> routineIds,
                                 @Param("accountId") Long accountId, @Param("since") Instant since,
                                 org.springframework.data.domain.Limit limit);

    // [run id, step id (null if unknown), exercise id] for each step or exercise with a set in these runs.
    @Query("""
            SELECT DISTINCT s.routineRunId, s.routineStepId, s.exercise.id FROM WorkoutSet s
            WHERE s.routineRunId IN :runIds
            """)
    List<Object[]> findStepsWithSets(@Param("runIds") java.util.Collection<Long> runIds);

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

    // The person's sets in their runs of these routines, for the routine's report. Person-scoped twice
    // over: the runs are theirs and so is every set.
    @Query("""
            SELECT s FROM WorkoutSet s JOIN FETCH s.exercise
            WHERE s.person.id = :personId
              AND s.routineRunId IN (SELECT r.id FROM RoutineRun r
                                     WHERE r.personId = :personId AND r.routineId IN :routineIds)
            ORDER BY s.createdAt ASC, s.id ASC
            """)
    List<WorkoutSet> findSetsInRuns(@Param("personId") Long personId,
                                    @Param("routineIds") java.util.Collection<Long> routineIds);

    // Per routine: [routine_id, times done, the latest run's start (UTC), its key, a person who took part
    // in it, the listed routine it is a program's own copy of (Routine.isProgramsCopy) or null].
    // Runs count only with a set. ONE statement for the person's whole Routines list, never one per routine
    // (the list is opened constantly); the latest run is picked by ROW_NUMBER so its key
    // comes from the same row as its start. Rows rather than a projection: a native DATETIME2 does not
    // map to Instant, and the database's clock is UTC (application.yml), which RoutineRunService
    // converts from.
    //
    // The last column (phase 2b) is who did that latest run together: one row per person whose run
    // shares its group key and has a set, scoped to the account. A run started alone (no group key)
    // gives one row with a null person, so a routine yields between one row and one per person in the
    // household. It is what "Who's doing this?" ticks the next time this person starts the routine.
    //
    // ⚠️ "With a set" looks each run's sets up by the run. Left to choose, SQL Server read every set the person
    // ever logged and looked for its run: five years of them, even with no run at all.
    @Query(value = """
            WITH done AS (
                SELECT r.routine_id, r.client_key, r.started_at, r.group_key,
                       ROW_NUMBER() OVER (PARTITION BY r.routine_id ORDER BY r.started_at DESC, r.id DESC) AS rn,
                       COUNT(*) OVER (PARTITION BY r.routine_id) AS times_done
                FROM routine_runs r
                WHERE r.person_id = :personId AND r.routine_id IS NOT NULL
                  AND EXISTS (SELECT 1 FROM workout_sets s
                                  WITH (FORCESEEK (IX_workout_sets_routine_run_id (routine_run_id)))
                              WHERE s.routine_run_id = r.id AND s.person_id = :personId)
            )
            SELECT d.routine_id, d.times_done, d.started_at, d.client_key, o.person_id, c.source_routine_id
            FROM done d
            LEFT JOIN routines c ON c.id = d.routine_id AND c.program_id IS NOT NULL AND c.source_version IS NULL
            LEFT JOIN routine_runs o
              ON d.group_key IS NOT NULL AND o.group_key = d.group_key
             AND EXISTS (SELECT 1 FROM workout_sets s
                             WITH (FORCESEEK (IX_workout_sets_routine_run_id (routine_run_id)))
                         WHERE s.routine_run_id = o.id AND s.person_id = o.person_id)
             AND EXISTS (SELECT 1 FROM people p WHERE p.id = o.person_id AND p.account_id = :accountId)
            WHERE d.rn = 1
            """, nativeQuery = true)
    List<Object[]> tallyByRoutine(@Param("personId") Long personId, @Param("accountId") Long accountId);

    // A program's copies about to be deleted hand what was done in them to the listed routine each was made from, whose
    // number it is (Nate, 2027-01-01): else "Done 3 times" goes back to 2 with the program. By people first, which is
    // how the runs are indexed. ⚠️ Right after moveHistoryOf: a run's routine is in History, and nothing else tells a
    // device its copy of that month is old.
    @Modifying
    @Query(value = """
            UPDATE r SET routine_id = c.source_routine_id
            FROM people p
            JOIN routine_runs r ON r.person_id = p.id
            JOIN routines c ON c.id = r.routine_id
            WHERE p.account_id = :accountId AND c.id IN (:routineIds)
              AND c.program_id IS NOT NULL AND c.source_routine_id IS NOT NULL AND c.source_version IS NULL
            """, nativeQuery = true)
    void handBack(@Param("accountId") Long accountId, @Param("routineIds") java.util.Collection<Long> routineIds);

    // A new row_version for every workout `handBack` is about to change in History (HistoryFingerprints).
    @Modifying(flushAutomatically = true)
    @Query(value = """
            UPDATE w SET routine_name = w.routine_name
            FROM workout_sessions w
            WHERE w.id IN (
                SELECT s.session_id
                FROM people p
                JOIN routine_runs r ON r.person_id = p.id
                JOIN routines c ON c.id = r.routine_id
                JOIN workout_sets s ON s.routine_run_id = r.id
                WHERE p.account_id = :accountId AND c.id IN (:routineIds)
                  AND c.program_id IS NOT NULL AND c.source_routine_id IS NOT NULL AND c.source_version IS NULL)
            """, nativeQuery = true)
    void moveHistoryOf(@Param("accountId") Long accountId, @Param("routineIds") java.util.Collection<Long> routineIds);

    // Who did this person's runs of a routine with them (phase 2b): [the person's own run id, a name, that
    // person's id], one row for every run in the account that shares a group key and has a set, by name.
    // The person's own runs come back too. For the report's "Who"; a run started alone has no group key
    // and gives no row.
    //
    // The caller keeps the rows for the runs it shows. Checking the person's own sets and the Free-tier
    // window in here too took SQL Server about eight times as long to plan (data-model-reference.md, "Runs
    // done together").
    @Query("""
            SELECT m.id, p.name, p.id
            FROM RoutineRun m
            JOIN RoutineRun o ON o.groupKey = m.groupKey
            JOIN Person p ON p.id = o.personId
            WHERE m.personId = :personId AND m.routineId IN :routineIds
              AND p.account.id = :accountId
              AND EXISTS (SELECT 1 FROM WorkoutSet s WHERE s.routineRunId = o.id AND s.person.id = o.personId)
            ORDER BY p.name ASC, p.id ASC
            """)
    List<Object[]> findTogetherWith(@Param("personId") Long personId,
                                    @Param("routineIds") java.util.Collection<Long> routineIds,
                                    @Param("accountId") Long accountId);
}
