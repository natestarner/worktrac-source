package com.worktrac.backend.program;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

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

    /** A person's programs, newest first, with their workouts and the routines' names in the one statement. */
    @Query("SELECT p FROM Program p LEFT JOIN FETCH p.workouts w LEFT JOIN FETCH w.routine WHERE " + SEEN_BY
            + " ORDER BY p.id DESC")
    List<Program> findListedFor(@Param("personId") Long personId, @Param("accountId") Long accountId,
                                @Param("family") boolean family);

    @Query("SELECT p FROM Program p LEFT JOIN FETCH p.workouts w LEFT JOIN FETCH w.routine WHERE p.id = :id AND " + SEEN_BY)
    Optional<Program> findVisibleTo(@Param("id") Long id, @Param("personId") Long personId,
                                    @Param("accountId") Long accountId, @Param("family") boolean family);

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
