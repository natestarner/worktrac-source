package com.worktrac.backend.csvimport;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ImportBatchRepository extends JpaRepository<ImportBatch, Long> {

    List<ImportBatch> findByPerson_IdOrderByCreatedAtDesc(Long personId);

    // Person-scoped lookup, never findById: a batch is only ever addressed through the person
    // whose data it touched, so "someone else's batch id" is indistinguishable from "no such
    // batch" -- the same shape as PersonService.requireOwnedPerson.
    Optional<ImportBatch> findByIdAndPerson_Id(Long id, Long personId);

    /** A deleted login's imports stay with the person, undo included, and stop naming it (V157). */
    @Modifying
    @Query("UPDATE ImportBatch b SET b.createdByUser = NULL WHERE b.createdByUser.id = :userId")
    void detachCreator(@Param("userId") Long userId);

    // The bulk queries below back ImportBatchCleanup; see that class for why the detaches have to
    // run before the delete. Written as single statements rather than derived deleteBy... methods
    // for the reason spelled out in TestDataCleanupService: a derived delete loads and removes
    // every entity one at a time, and that is what once took account cleanup past the frontend's
    // request timeout.
    @Modifying
    @Query("UPDATE WorkoutSet s SET s.importBatchId = NULL "
            + "WHERE s.importBatchId IS NOT NULL AND s.person.account.id IN :accountIds")
    void detachSetsForAccounts(@Param("accountIds") List<Long> accountIds);

    @Modifying
    @Query("UPDATE WorkoutSession s SET s.importBatchId = NULL "
            + "WHERE s.importBatchId IS NOT NULL AND s.person.account.id IN :accountIds")
    void detachSessionsForAccounts(@Param("accountIds") List<Long> accountIds);

    @Modifying
    @Query("UPDATE SessionExerciseNote n SET n.importBatchId = NULL "
            + "WHERE n.importBatchId IS NOT NULL AND n.session.person.account.id IN :accountIds")
    void detachNotesForAccounts(@Param("accountIds") List<Long> accountIds);

    @Modifying
    @Query("DELETE FROM ImportBatch b WHERE b.person.account.id IN :accountIds")
    void deleteByAccountIdIn(@Param("accountIds") List<Long> accountIds);

    // One person's batches, for removing that person (PersonService.remove). Keyed on the BATCHES,
    // not on whose rows they are: the foreign keys point at the batch, so every row stamped with one
    // of this person's batches is cleared, whoever it belongs to.
    @Modifying
    @Query("UPDATE WorkoutSet s SET s.importBatchId = NULL "
            + "WHERE s.importBatchId IN (SELECT b.id FROM ImportBatch b WHERE b.person.id = :personId)")
    void detachSetsForPerson(@Param("personId") Long personId);

    @Modifying
    @Query("UPDATE WorkoutSession s SET s.importBatchId = NULL "
            + "WHERE s.importBatchId IN (SELECT b.id FROM ImportBatch b WHERE b.person.id = :personId)")
    void detachSessionsForPerson(@Param("personId") Long personId);

    @Modifying
    @Query("UPDATE SessionExerciseNote n SET n.importBatchId = NULL "
            + "WHERE n.importBatchId IN (SELECT b.id FROM ImportBatch b WHERE b.person.id = :personId)")
    void detachNotesForPerson(@Param("personId") Long personId);

    @Modifying
    @Query("DELETE FROM ImportBatch b WHERE b.person.id = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
