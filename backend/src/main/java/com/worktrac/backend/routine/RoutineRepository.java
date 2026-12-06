package com.worktrac.backend.routine;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface RoutineRepository extends JpaRepository<Routine, Long> {

    // Quota enforcement (QuotaService).
    long countByPerson_Id(Long personId);


    // The head of a person's list, for placing a new routine at the top on create/copy. One row
    // rather than loading every routine just to read the first one's position.
    Optional<Routine> findFirstByPerson_IdOrderBySortOrderAsc(Long personId);

    Optional<Routine> findByIdAndPerson_Id(Long id, Long personId);

    // ── Family routines (phase 2a) ─────────────────────────────────────────────────────────────
    //
    // A person sees their own routines and, when `family` is true, every Family routine in their
    // household. `family` is the caller's AccountAccess.membersSeeEveryone(): where people can't see
    // each other (a Pro practice) nothing is shared, so a family routine is only its own person's.
    //
    // Ordered by the routines' own sort_order, which is the person's order only for routines that are
    // theirs: RoutineListOrder#listFor places somebody else's family routine by the person's
    // routine_list_positions row (V140).

    //
    // ⚠️ Steps and their exercises are fetched in this one statement, because every caller maps every
    // routine's steps (the Routines list, reorder's reply, copy's names): left lazy, that was one
    // SELECT per routine and one per exercise, on a list a client opens constantly (backend-core.md,
    // "A list that reads a lazy collection ... loads it in the list's own queries").
    // RoutineListQueryCostTest pins it. The steps come in Routine.exercises' @OrderBy, which Hibernate
    // appends to the fetch; naming re.sortOrder here as well is a duplicate SQL Server refuses.
    @Query("SELECT r FROM Routine r LEFT JOIN FETCH r.exercises re LEFT JOIN FETCH re.exercise "
            + "WHERE r.person.id = :personId "
            + "OR (:family = true AND r.family = true AND r.person.account.id = :accountId) "
            + "ORDER BY r.sortOrder ASC, r.id ASC")
    List<Routine> findListedFor(@Param("personId") Long personId, @Param("accountId") Long accountId,
                                @Param("family") boolean family);

    @Query("SELECT r FROM Routine r WHERE r.id = :id AND (r.person.id = :personId "
            + "OR (:family = true AND r.family = true AND r.person.account.id = :accountId))")
    Optional<Routine> findVisibleTo(@Param("id") Long id, @Param("personId") Long personId,
                                    @Param("accountId") Long accountId, @Param("family") boolean family);

    // Before a login is deleted (its last household gone), the routines it made elsewhere stop naming
    // it: FK_routines_created_by is NO ACTION (V138). Like clearing membership_invites.invited_by.
    @Modifying
    @Query("UPDATE Routine r SET r.createdByUserId = NULL WHERE r.createdByUserId IN :userIds")
    void clearCreatorForUsers(@Param("userIds") Collection<Long> userIds);
}
