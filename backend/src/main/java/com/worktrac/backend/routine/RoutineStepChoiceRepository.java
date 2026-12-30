package com.worktrac.backend.routine;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface RoutineStepChoiceRepository extends JpaRepository<RoutineStepChoice, Long> {

    // One person's choices on every routine, for the Routines list: one statement keyed on the person,
    // with each exercise's name, like RoutineStepTargetRepository#findByPersonId.
    @Query("SELECT c FROM RoutineStepChoice c JOIN FETCH c.exercise WHERE c.personId = :personId")
    List<RoutineStepChoice> findByPersonId(@Param("personId") Long personId);

    @Query("SELECT c FROM RoutineStepChoice c JOIN FETCH c.exercise WHERE c.personId = :personId AND c.stepId IN "
            + "(SELECT re.id FROM RoutineExercise re WHERE re.routine.id = :routineId)")
    List<RoutineStepChoice> findForRoutine(@Param("personId") Long personId, @Param("routineId") Long routineId);

    @Query("SELECT c FROM RoutineStepChoice c JOIN FETCH c.exercise WHERE c.stepId IN "
            + "(SELECT re.id FROM RoutineExercise re WHERE re.routine.id = :routineId)")
    List<RoutineStepChoice> findForRoutine(@Param("routineId") Long routineId);

    // A person removed from the household takes their choices with them (person_id has no FK, V183).
    @Modifying
    @Query("DELETE FROM RoutineStepChoice c WHERE c.personId = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
