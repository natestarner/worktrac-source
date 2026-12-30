package com.worktrac.backend.program;

import com.worktrac.backend.routine.Routine;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/**
 * One workout of a program: a routine, in a week, in a place (V216). Its id lasts through every edit that
 * keeps the workout, because what people have done names it ({@link ProgramEntry}).
 */
@Entity
@Table(name = "program_workouts")
public class ProgramWorkout {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "program_id", nullable = false, updatable = false)
    private Program program;

    @Column(name = "week", nullable = false)
    private int week;

    @Column(name = "position", nullable = false)
    private int position;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "routine_id", nullable = false)
    private Routine routine;

    // On a program added from a link, the workout this one was copied from: how an update finds it.
    @Column(name = "source_workout_id", updatable = false)
    private Long sourceWorkoutId;

    protected ProgramWorkout() {
    }

    ProgramWorkout(Program program, Routine routine, Long sourceWorkoutId) {
        this.program = program;
        this.routine = routine;
        this.sourceWorkoutId = sourceWorkoutId;
    }

    public Long getId() {
        return id;
    }

    public int getWeek() {
        return week;
    }

    public int getPosition() {
        return position;
    }

    void moveTo(int week, int position) {
        this.week = week;
        this.position = position;
    }

    public Routine getRoutine() {
        return routine;
    }

    public Long getSourceWorkoutId() {
        return sourceWorkoutId;
    }

    void setRoutine(Routine routine) {
        this.routine = routine;
    }
}
