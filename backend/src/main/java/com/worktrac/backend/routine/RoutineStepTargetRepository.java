package com.worktrac.backend.routine;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface RoutineStepTargetRepository extends JpaRepository<RoutineStepTarget, Long> {

    // Every target one person has, on every routine: what the Routines list reads, in one statement
    // keyed on the person (IX_routine_step_targets_person), never an IN list of step ids that grows
    // with the routines (backend-core.md, "Never bind an id list that grows").
    // The later sets come in the same statement: fetched lazily they would be one query per target.
    @Query("SELECT t FROM RoutineStepTarget t LEFT JOIN FETCH t.laterSets WHERE t.personId = :personId")
    List<RoutineStepTarget> findByPersonId(@Param("personId") Long personId);

    // One person's targets on one routine's steps.
    @Query("SELECT t FROM RoutineStepTarget t LEFT JOIN FETCH t.laterSets WHERE t.personId = :personId AND t.stepId IN "
            + "(SELECT re.id FROM RoutineExercise re WHERE re.routine.id = :routineId)")
    List<RoutineStepTarget> findForRoutine(@Param("personId") Long personId, @Param("routineId") Long routineId);

    // A person removed from the household takes their targets with them (person_id has no FK, V139); the
    // later sets cascade from each target (V176).
    @Modifying
    @Query("DELETE FROM RoutineStepTarget t WHERE t.personId = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
