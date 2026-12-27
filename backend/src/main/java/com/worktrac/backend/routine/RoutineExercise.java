package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "routine_exercises")
public class RoutineExercise {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "routine_id", nullable = false)
    private Routine routine;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false)
    private Exercise exercise;

    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    // ── A family routine's reps, for anyone who hasn't set a target (V175) ─────────────────────
    //
    // Everyone's own targets live in routine_step_targets (RoutineTargets). On a family routine,
    // somebody with none of their own is shown these: the reps its maker planned, never a weight.
    // They used to be read off the routine's person's targets, which stopped working when every
    // family routine came to belong to the account's primary person. Written only by RoutineTargets,
    // and meaningless while the routine isn't Family. (The column is V77's; its target_weight and
    // target_unit are still unused.)
    @Column(name = "target_reps")
    private Integer sharedReps;

    // ── Section (V147): warm-up and cool-down play once, main plays every round ─────────────────
    public static final String WARMUP = "warmup";
    public static final String MAIN = "main";
    public static final String COOLDOWN = "cooldown";

    @Column(name = "section", nullable = false, length = 10)
    private String section = MAIN;

    // ── Step settings (V143, phase 3) ──────────────────────────────────────────────────────────
    //
    // What a TIMED routine's step shares with everyone doing it; personal weight and reps live in
    // routine_step_targets. All null on a step that has never been in a timed routine. Kept, hidden,
    // when a routine's Timed switch goes off, and kept on a step an older app build saves without
    // them (RoutineService#keepSteps). Set together through setSettings.
    @Column(name = "step_mode", length = 12)
    private String stepMode;

    @Column(name = "duration_seconds")
    private Integer durationSeconds;

    @Column(name = "rest_after_seconds")
    private Integer restAfterSeconds;

    @Column(name = "note", length = 200)
    private String note;

    // On a copy made with Add (V154): the source routine's step this one came from. No foreign key.
    @Column(name = "source_step_id")
    private Long sourceStepId;

    protected RoutineExercise() {
    }

    public RoutineExercise(Routine routine, Exercise exercise, int sortOrder) {
        this.routine = routine;
        this.exercise = exercise;
        this.sortOrder = sortOrder;
    }

    public Long getId() {
        return id;
    }

    public Routine getRoutine() {
        return routine;
    }

    public Exercise getExercise() {
        return exercise;
    }

    public int getSortOrder() {
        return sortOrder;
    }

    public void setSortOrder(int sortOrder) {
        this.sortOrder = sortOrder;
    }

    /** On a family routine, the reps shown to anyone with no target of their own; null for none. */
    public Integer getSharedReps() {
        return sharedReps;
    }

    void setSharedReps(Integer sharedReps) {
        this.sharedReps = sharedReps;
    }

    public StepSettings getSettings() {
        return new StepSettings(stepMode, durationSeconds, restAfterSeconds, note);
    }

    /** The step's shared settings, all four at once (StepSettings normalizes them). */
    public void setSettings(StepSettings settings) {
        StepSettings s = settings == null ? StepSettings.NONE : settings;
        this.stepMode = s.stepMode();
        this.durationSeconds = s.durationSeconds();
        this.restAfterSeconds = s.restAfterSeconds();
        this.note = s.note();
    }

    public String getSection() {
        return section;
    }

    /** Anything but warm-up or cool-down is main (RoutineExerciseRequest refuses the rest first). */
    public void setSection(String section) {
        this.section = WARMUP.equals(section) || COOLDOWN.equals(section) ? section : MAIN;
    }

    /** Warm-up, then main, then cool-down: the order the sections play in. */
    public static int sectionRank(String section) {
        return WARMUP.equals(section) ? 0 : COOLDOWN.equals(section) ? 2 : 1;
    }

    public Long getSourceStepId() {
        return sourceStepId;
    }

    public void setSourceStepId(Long sourceStepId) {
        this.sourceStepId = sourceStepId;
    }
}
