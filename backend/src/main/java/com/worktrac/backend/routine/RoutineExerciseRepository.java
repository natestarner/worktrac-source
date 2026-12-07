package com.worktrac.backend.routine;

import org.springframework.data.jpa.repository.JpaRepository;

public interface RoutineExerciseRepository extends JpaRepository<RoutineExercise, Long> {

    // Is this step (still) one of this routine's? A set logged at a step that has since been taken out
    // of the routine -- or a step id from somewhere else entirely -- is kept in its run at no step.
    boolean existsByIdAndRoutine_Id(Long id, Long routineId);
}
