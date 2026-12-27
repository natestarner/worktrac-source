package com.worktrac.backend.workoutsession;

import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.Modifying;

public interface WorkoutSessionRepository extends JpaRepository<WorkoutSession, Long> {

    Optional<WorkoutSession> findFirstByPerson_IdAndEndedAtIsNull(Long personId);

    // The workout that a set done at :at would continue, if any (WorkoutSessionService.workoutLeftOpen).
    Optional<WorkoutSession> findFirstByPerson_IdAndStartedAtLessThanEqualOrderByStartedAtDesc(Long personId, Instant at);

    // Takes a write lock on the PERSON row (WITH (UPDLOCK, HOLDLOCK, ROWLOCK)) until the transaction
    // ends -- see WorkoutSessionService.getOrCreateLiveSession for why. Returns nothing useful; the
    // lock is the point. Lives here rather than on PersonRepository because it exists only for that
    // one decision.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p.id from Person p where p.id = :personId")
    Optional<Long> lockPersonForLiveSession(@Param("personId") Long personId);

    List<WorkoutSession> findByPerson_IdOrderByStartedAtDesc(Long personId);

    Optional<WorkoutSession> findByIdAndPerson_Id(Long id, Long personId);

    // Defense-in-depth: lets a controller confirm a session belongs to the caller's
    // account without trusting a client-supplied personId at all.
    Optional<WorkoutSession> findByIdAndPerson_Account_Id(Long id, Long accountId);

    // How much of this person's history the Free-tier window is hiding, as ONE aggregate rather
    // than a full-history load: COUNT plus the oldest startedAt, in a single round trip. StatsService
    // already loads every set a person has ever logged on four separate paths, and
    // .claude/rules/trends.md forbids adding a fifth -- a projection/aggregate is the sanctioned way
    // to add a number.
    //
    // The EXISTS sub-select is not an optimization: WorkoutSessionService#getHistory drops sessions
    // with no sets (an abandoned retroactive session), so counting them here would promise the
    // person more hidden workouts than upgrading could ever show them.
    //
    // Returns a single row; COUNT is 0 and MIN is null when nothing is hidden.
    @Query("SELECT new com.worktrac.backend.workoutsession.HiddenHistorySummary("
            + "COUNT(s), MIN(s.startedAt)) FROM WorkoutSession s "
            + "WHERE s.person.id = :personId AND s.startedAt < :floor "
            + "AND EXISTS (SELECT 1 FROM WorkoutSet w WHERE w.session = s)")
    HiddenHistorySummary summarizeHiddenBefore(@Param("personId") Long personId, @Param("floor") Instant floor);

    // ── The trainer roster ─────────────────────────────────────────────────────────────────────
    //
    // ⚠️ BOTH carry the same EXISTS sub-select as summarizeHiddenBefore above, and for the same
    // reason: getHistory drops sessions with no sets, so counting them here would tell a trainer a
    // client trained on a day their own History shows as empty. An abandoned session is not a
    // workout on any other screen and must not become one here.
    //
    // ⚠️ Both are GROUPED or WINDOWED account-wide rather than asked per person. The roster is the
    // one screen whose cost scales with the size of the practice, so an Unlimited band would run
    // forty round trips per open -- see ExerciseAttributionResolver for the same rule applied to
    // the exercise catalogue.

    /** The most recent real workout per person, all time. Null-safe: a person with none is absent. */
    @Query("SELECT s.person.id, MAX(s.startedAt) FROM WorkoutSession s "
            + "WHERE s.person.account.id = :accountId "
            + "AND EXISTS (SELECT 1 FROM WorkoutSet w WHERE w.session = s) "
            + "GROUP BY s.person.id")
    List<Object[]> lastWorkoutGroupedByPerson(@Param("accountId") Long accountId);

    /**
     * Every real workout start in the trailing window, per person — ONE query behind both the
     * adherence count and the streak, so the two cannot be computed from different row sets.
     */
    @Query("SELECT s.person.id, s.startedAt FROM WorkoutSession s "
            + "WHERE s.person.account.id = :accountId AND s.startedAt >= :since "
            + "AND EXISTS (SELECT 1 FROM WorkoutSet w WHERE w.session = s)")
    List<Object[]> workoutTimesSince(@Param("accountId") Long accountId, @Param("since") Instant since);

    /** The rest of the history of the few people whose streak reaches past the window above. */
    @Query("SELECT s.person.id, s.startedAt FROM WorkoutSession s "
            + "WHERE s.person.id IN :personIds AND s.startedAt < :since "
            + "AND EXISTS (SELECT 1 FROM WorkoutSet w WHERE w.session = s)")
    List<Object[]> workoutTimesBefore(@Param("personIds") Collection<Long> personIds, @Param("since") Instant since);

    // Admin-only aggregates below, consumed only by AdminService.

    @Query("SELECT ws.person.account.id, COUNT(ws) FROM WorkoutSession ws GROUP BY ws.person.account.id")
    List<Object[]> countGroupedByAccount();

    @Query("SELECT ws.person.account.id, MAX(ws.startedAt) FROM WorkoutSession ws GROUP BY ws.person.account.id")
    List<Object[]> lastActivityGroupedByAccount();

    @Query("SELECT COUNT(DISTINCT ws.person.account.id) FROM WorkoutSession ws WHERE ws.startedAt >= :cutoff")
    long countDistinctActiveAccountsSince(@Param("cutoff") Instant cutoff);

    // Hands a workout's routine name on when the run that gave it ended with nothing saved
    // (RoutineRunService#end). Only while the name is still that run's, and only this column: writing
    // the whole row would put back an end or an activity time another request had just saved. It moves
    // the row's row_version, so devices hold the new name after their next History sync.
    @Modifying
    @Query("UPDATE WorkoutSession s SET s.routineName = :next "
            + "WHERE s.id = :sessionId AND s.person.id = :personId AND s.routineName = :current")
    int renameRoutine(@Param("sessionId") Long sessionId, @Param("personId") Long personId,
                      @Param("current") String current, @Param("next") String next);

    // Only sessions this import CREATED (an appended-to one is never stamped) and only once they
    // are empty -- a set logged by hand into an imported workout keeps that workout alive. Scoped
    // by owner as well as batch, for the reason in ImportUndoService.
    @Modifying
    @Query("DELETE FROM WorkoutSession s WHERE s.importBatchId = :batchId AND s.person.id = :personId "
            + "AND NOT EXISTS (SELECT 1 FROM WorkoutSet w WHERE w.session = s)")
    int deleteEmptyByImportBatchIdForPerson(@Param("batchId") Long batchId, @Param("personId") Long personId);

}
