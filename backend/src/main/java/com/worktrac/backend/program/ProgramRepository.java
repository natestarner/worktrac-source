package com.worktrac.backend.program;

import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.routine.RoutineRepository;
import jakarta.persistence.QueryHint;
import org.hibernate.jpa.HibernateHints;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.QueryHints;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ProgramRepository extends JpaRepository<Program, Long> {

    // Who sees a program is who sees a routine (RoutineRepository, "Family routines"): their own, every
    // Family one in the household where people see each other, and, where they don't, one this login made.
    String SEEN_BY = "(p.person.id = :personId "
            + "OR (:family = true AND p.family = true AND p.person.account.id = :accountId) "
            + "OR (:family = false AND p.family = true AND p.person.account.id = :accountId "
            + "AND p.createdByUserId IN (SELECT m.user.id FROM AccountMembership m WHERE m.person.id = :personId)))";

    /**
     * A person's programs, newest first, with their workouts and the routines' names in the one statement. The rule
     * is SEEN_BY's, as a search for each part and a statement for each kind of household: RoutineRepository's
     * OWN_AND_SHARED says why, and its LOOP_JOIN says why the join is named.
     */
    default List<Program> findListedFor(Long personId, Long accountId, boolean family) {
        return family ? findOwnAndShared(personId, accountId) : findOwnAndMade(personId, accountId);
    }

    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = RoutineRepository.LOOP_JOIN + ", TABLE HINT(w1_0, FORCESEEK)"))
    @Query("SELECT p FROM Program p LEFT JOIN FETCH p.workouts w LEFT JOIN FETCH w.routine WHERE p.id IN ("
            + "SELECT own.id FROM Program own WHERE own.person.id = :personId "
            + "UNION SELECT shared.id FROM Program shared WHERE shared.family = true "
            + "AND shared.person.account.id = :accountId) "
            + "ORDER BY p.id DESC")
    List<Program> findOwnAndShared(@Param("personId") Long personId, @Param("accountId") Long accountId);

    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = RoutineRepository.LOOP_JOIN + ", TABLE HINT(w1_0, FORCESEEK)"))
    @Query("SELECT p FROM Program p LEFT JOIN FETCH p.workouts w LEFT JOIN FETCH w.routine WHERE p.id IN ("
            + "SELECT own.id FROM Program own WHERE own.person.id = :personId "
            + "UNION SELECT made.id FROM Program made WHERE made.family = true "
            + "AND made.person.account.id = :accountId AND made.createdByUserId IN "
            + "(SELECT m.user.id FROM AccountMembership m WHERE m.account.id = :accountId AND m.person.id = :personId)) "
            + "ORDER BY p.id DESC")
    List<Program> findOwnAndMade(@Param("personId") Long personId, @Param("accountId") Long accountId);

    @Query("SELECT p FROM Program p LEFT JOIN FETCH p.workouts w LEFT JOIN FETCH w.routine WHERE p.id = :id AND " + SEEN_BY)
    Optional<Program> findVisibleTo(@Param("id") Long id, @Param("personId") Long personId,
                                    @Param("accountId") Long accountId, @Param("family") boolean family);

    // ── Sharing by link ───────────────────────────────────────────────────────────────────────

    @Query("SELECT p FROM Program p JOIN FETCH p.person JOIN FETCH p.workouts w JOIN FETCH w.routine WHERE p.shareCode = :code")
    Optional<Program> findByShareCode(@Param("code") String code);

    boolean existsByShareCode(String shareCode);

    /** Gives a program a link only if it has none: RoutineRepository#claimShareCode, which says why. */
    @Modifying(flushAutomatically = true)
    @Query("UPDATE Program p SET p.shareCode = :code, p.sharedAt = :at WHERE p.id = :id AND p.shareCode IS NULL")
    int claimShareCode(@Param("id") Long id, @Param("code") String code, @Param("at") Instant at);

    /** Those of these programs that are shared now, with their people (a copy's source: its link and version). */
    @Query("SELECT p FROM Program p JOIN FETCH p.person o JOIN FETCH o.account WHERE p.id IN :ids AND p.shareCode IS NOT NULL")
    List<Program> findSharedByIdIn(@Param("ids") Collection<Long> ids);

    /** The copies of a shared program that this person already sees, oldest first. */
    @Query("SELECT p FROM Program p WHERE p.sourceProgramId = :sourceId AND " + SEEN_BY + " ORDER BY p.id ASC")
    List<Program> findCopiesSeenBy(@Param("personId") Long personId, @Param("accountId") Long accountId,
                                   @Param("family") boolean family, @Param("sourceId") Long sourceId);

    /** The programs in a login's own lists, newest first: the Huddle login's, on the admin Explore page. */
    @Query("SELECT DISTINCT p FROM Program p JOIN FETCH p.person JOIN FETCH p.workouts, AccountMembership m "
            + "WHERE m.user.id = :userId AND p.createdByUserId = :userId AND p.person.id = m.person.id ORDER BY p.id DESC")
    List<Program> findInOwnListsOf(@Param("userId") Long userId);

    /** Several programs by id with their workouts, for Explore's cards in one statement. */
    @Query("SELECT DISTINCT p FROM Program p JOIN FETCH p.person JOIN FETCH p.workouts w JOIN FETCH w.routine WHERE p.id IN :ids")
    List<Program> findWithWorkoutsByIdIn(@Param("ids") Collection<Long> ids);

    // Quota enforcement (QuotaService).
    long countByPerson_Id(Long personId);

    // Before a login is deleted, the programs it made stop naming it: FK_programs_created_by is NO ACTION
    // (V215). Like RoutineRepository#clearCreatorForUsers, and called beside it.
    @Modifying
    @Query("UPDATE Program p SET p.createdByUserId = NULL WHERE p.createdByUserId IN :userIds")
    void clearCreatorForUsers(@Param("userIds") Collection<Long> userIds);

    // One statement each, so deleting a long program is three statements and not one per workout. What
    // people did in it cascades in the database.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM ProgramWorkout w WHERE w.program.id = :id")
    void deleteWorkouts(@Param("id") Long id);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM Program p WHERE p.id = :id")
    void deleteProgram(@Param("id") Long id);
}
