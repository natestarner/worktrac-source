package com.worktrac.backend.routine;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface RoutineRunPlanRepository extends JpaRepository<RoutineRunPlan, Long> {

    Optional<RoutineRunPlan> findFirstByPersonIdAndRoutineIdOrderByIdDesc(Long personId, Long routineId);
}
