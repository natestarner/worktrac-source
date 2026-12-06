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
    List<RoutineStepTarget> findByPersonId(Long personId);

    // One person's targets on one routine's steps.
    @Query("SELECT t FROM RoutineStepTarget t WHERE t.personId = :personId AND t.stepId IN "
            + "(SELECT re.id FROM RoutineExercise re WHERE re.routine.id = :routineId)")
    List<RoutineStepTarget> findForRoutine(@Param("personId") Long personId, @Param("routineId") Long routineId);

    // The targets each family routine's OWN person (its creator's side) set on it, across the household:
    // where somebody who hasn't set a target takes the reps from (never the weight). One statement.
    @Query("SELECT t FROM RoutineStepTarget t, RoutineExercise re "
            + "WHERE t.stepId = re.id AND re.routine.family = true "
            + "AND t.personId = re.routine.person.id AND re.routine.person.account.id = :accountId")
    List<RoutineStepTarget> findFamilyRoutineOwnersTargets(@Param("accountId") Long accountId);

    // A person removed from the household takes their targets with them (person_id has no FK, V139).
    @Modifying
    @Query("DELETE FROM RoutineStepTarget t WHERE t.personId = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
