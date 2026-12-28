package com.worktrac.backend.tag;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface TagRepository extends JpaRepository<Tag, Long> {

    List<Tag> findByAccount_IdOrderByNameAsc(Long accountId);

    Optional<Tag> findByIdAndAccount_Id(Long id, Long accountId);

    // The tags a PRIVATE member is offered: the ones they made, the ones on their own exercises and on the
    // routines in their list (RoutineRepository.findListedFor's rule for them), and Huddle's workout types. Unlike
    // an exercise, a staff member's tag is not theirs to see for being staff's. Names are unique per account, so
    // getOrCreate can hand a member a row somebody else made; being on their own things is what lists it.
    @Query("SELECT t FROM Tag t WHERE t.account.id = :accountId AND ("
            + "t.createdByUserId = :viewerUserId OR t.name IN :workoutTypes "
            + "OR EXISTS (SELECT 1 FROM PersonExercise pe JOIN pe.tags pt "
            + "WHERE pt.id = t.id AND pe.person.id = :viewerPersonId) "
            + "OR EXISTS (SELECT 1 FROM Routine r JOIN r.tags rt "
            + "WHERE rt.id = t.id AND (r.person.id = :viewerPersonId "
            + "OR (r.family = true AND r.person.account.id = :accountId AND r.createdByUserId = :viewerUserId)))"
            + ") ORDER BY t.name ASC")
    List<Tag> findVisibleToMember(@Param("accountId") Long accountId,
                                  @Param("viewerUserId") Long viewerUserId,
                                  @Param("viewerPersonId") Long viewerPersonId,
                                  @Param("workoutTypes") Collection<String> workoutTypes);

    // Case sensitivity follows the DB collation (SQL Server default is case-insensitive), so
    // this doubles as the "chest" vs "Chest" de-dup for free-text tagging.
    Optional<Tag> findByAccount_IdAndName(Long accountId, String name);

    void deleteByAccount_Id(Long accountId);

    // Genuine single-statement bulk delete for TestDataCleanupService -- see
    // PersonRepository.deleteByAccountIdIn's comment for why this is safe and preferred over the
    // derived, entity-at-a-time deleteByAccount_Id above for that specific caller.
    // Quota enforcement (QuotaService).
    long countByAccount_Id(Long accountId);

    @Modifying
    @Query("DELETE FROM Tag t WHERE t.account.id IN :accountIds")
    void deleteByAccountIdIn(@Param("accountIds") List<Long> accountIds);
}
