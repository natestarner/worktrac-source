package com.worktrac.backend.program;

import com.worktrac.backend.routine.SharedRoutineDto;
import java.util.List;

/**
 * A shared program as anyone with its link sees it (GET /api/shared-programs/{code}, signed in or not), and as
 * an Explore card shows it: the program and the routines in it, and nothing about who is doing it or what
 * they did, nor anybody's numbers. No ids: a workout names its routine by its place in {@code routines}, which holds each one once.
 */
public record SharedProgramDto(String code, String name, String note, int timesAround, String sharedBy,
                               SharedRoutineDto.Creator creator, List<Workout> workouts,
                               List<SharedRoutineDto> routines, List<ProgramDto.Week> weekNames) {

    /** @param routine its place in {@code routines}, from 0 */
    public record Workout(int week, int routine) {
    }

    int weeks() {
        return workouts.getLast().week() * timesAround;
    }

    int workoutCount() {
        return workouts.size() * timesAround;
    }
}
