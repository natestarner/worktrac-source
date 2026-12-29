package com.worktrac.backend.program;

import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.routine.PlanTarget;
import com.worktrac.backend.routine.SharedRoutineDto;
import java.util.List;

/**
 * A shared program as anyone with its link sees it (GET /api/shared-programs/{code}, signed in or not), and as
 * an Explore card shows it: the program and the routines in it, and nothing about who is doing it or what
 * they did, nor anybody's own numbers or weights. No ids: a workout names its routine by its place in
 * {@code routines}, which holds each one once. {@code cover} is a creator's photo, or null.
 */
public record SharedProgramDto(String code, String name, String note, int timesAround, String sharedBy,
                               SharedRoutineDto.Creator creator, List<Workout> workouts,
                               List<SharedRoutineDto> routines, List<ProgramDto.Week> weekNames,
                               CoverDto cover) {

    /**
     * @param routine its place in {@code routines}, from 0
     * @param plan    the sets and reps this workout asks for in place of the routine's (V227), or null
     */
    public record Workout(int week, int routine, List<Step> plan) {
    }

    /** @param step its place in the routine, from 0 */
    public record Step(int step, Integer setCount, List<PlanTarget.Reps> sets) {
    }

    int weeks() {
        return workouts.getLast().week() * timesAround;
    }

    int workoutCount() {
        return workouts.size() * timesAround;
    }
}
