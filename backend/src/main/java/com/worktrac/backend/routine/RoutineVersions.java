package com.worktrac.backend.routine;

import org.springframework.stereotype.Component;

/**
 * An exercise's picture, video, muscles or type changed, and they travel with every routine it is in: each has a new
 * version, and so does each program with one of those in it, so whoever added a copy is offered the change. The routine
 * itself isn't "edited" for it ({@link Routine#markPlanChanged}'s rule): its steps are what they were.
 */
@Component
public class RoutineVersions {

    private final RoutineRepository routineRepository;

    public RoutineVersions(RoutineRepository routineRepository) {
        this.routineRepository = routineRepository;
    }

    public void exerciseChanged(Long exerciseId) {
        // Through the entities, not one UPDATE: a caller saving one of these routines after this would write the
        // version it read back over it.
        for (Routine routine : routineRepository.findAllUsing(exerciseId)) {
            routine.markPlanChanged();
            routineRepository.markProgramsChanged(routine.getId(), false);
        }
    }
}
