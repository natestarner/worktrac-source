package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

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

    // ── The plan's sets and reps (V175, V226), for anyone who hasn't set a target ──────────────
    //
    // Everyone's own targets live in routine_step_targets (RoutineTargets). These are what the routine
    // was planned with, never a weight: a family's, and what a link, Explore and a copy carry. Written only
    // by a save of the routine (RoutineTargets#writePlan), an Add and an update. The first set is these two
    // columns, which are all a build from before V226 knows; the later ones are rows, where the sets
    // differ. (target_reps is V77's column; its target_weight and target_unit are still unused.)
    @Column(name = "target_reps")
    private Integer sharedReps;

    @Column(name = "target_reps_max")
    private Integer sharedRepsMax;

    @Column(name = "target_set_count")
    private Integer planSetCount;

    // SUBSELECT, for the alternatives' reason below.
    @OneToMany(mappedBy = "step", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("position ASC")
    @Fetch(FetchMode.SUBSELECT)
    private List<RoutineExerciseSet> laterSets = new ArrayList<>();

    // ── Section (V147): warm-up and cool-down play once, main plays every round ─────────────────
    public static final String WARMUP = "warmup";
    public static final String MAIN = "main";
    public static final String COOLDOWN = "cooldown";

    @Column(name = "section", nullable = false, length = 10)
    private String section = MAIN;

    // Its circuit (V207): only on a Workout step of a routine that has circuits. Ask RoutineCircuits#of,
    // never this: a step a server from before circuits added has none and belongs to the one before it.
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "circuit_id")
    private RoutineCircuit circuit;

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

    // Exercises that can stand in for this one (V182). SUBSELECT: the first step asked brings every
    // step's in one statement, so a list of routines costs one more read, never one per step
    // (RoutineListQueryCostTest). They can't be fetched with the steps: two lists in one statement
    // multiply each other's rows.
    @OneToMany(mappedBy = "step", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("sortOrder ASC, id ASC")
    @Fetch(FetchMode.SUBSELECT)
    private List<RoutineStepAlternative> alternatives = new ArrayList<>();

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

    public List<RoutineStepAlternative> getAlternatives() {
        return alternatives;
    }

    /**
     * The alternatives become exactly {@code values}, in that order. An exercise listed twice counts once,
     * and the step's own is never one. Rows are kept by exercise: replacing them would insert before
     * Hibernate deletes, against the unique (step, exercise).
     */
    void setAlternatives(List<RoutineStepAlternative.Values> values) {
        List<RoutineStepAlternative> next = new ArrayList<>();
        for (RoutineStepAlternative.Values value : values) {
            Long exerciseId = value.exercise().getId();
            if (exerciseId.equals(exercise.getId())
                    || next.stream().anyMatch(a -> a.getExercise().getId().equals(exerciseId))) {
                continue;
            }
            RoutineStepAlternative row = alternatives.stream()
                    .filter(a -> a.getExercise().getId().equals(exerciseId)).findFirst()
                    .orElseGet(() -> new RoutineStepAlternative(this, value.exercise()));
            row.place(next.size(), value.note());
            next.add(row);
        }
        alternatives.removeIf(row -> !next.contains(row));
        for (RoutineStepAlternative row : next) {
            if (!alternatives.contains(row)) {
                alternatives.add(row);
            }
        }
        alternatives.sort(java.util.Comparator.comparingInt(RoutineStepAlternative::getSortOrder));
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

    public Integer getSharedRepsMax() {
        return sharedRepsMax;
    }

    /** The sets and reps the routine plans here, or null for none. */
    public PlanTarget getPlan() {
        List<PlanTarget.Reps> sets = new ArrayList<>();
        if (sharedReps != null || !laterSets.isEmpty()) {
            sets.add(new PlanTarget.Reps(sharedReps, sharedRepsMax));
            laterSets.forEach(set -> sets.add(set.getReps()));
        }
        return PlanTarget.orNone(planSetCount, sets);
    }

    void setPlan(PlanTarget plan) {
        List<PlanTarget.Reps> sets = plan == null ? List.of() : plan.sets();
        this.planSetCount = plan == null ? null : plan.setCount();
        this.sharedReps = sets.isEmpty() ? null : sets.getFirst().reps();
        this.sharedRepsMax = sets.isEmpty() ? null : sets.getFirst().repsMax();
        // In place, by position, as RoutineStepTarget#setLaterSets does and says why.
        laterSets.removeIf(set -> set.getPosition() > sets.size());
        for (int i = 1; i < sets.size(); i++) {
            int position = i + 1;
            RoutineExerciseSet row = laterSets.stream().filter(set -> set.getPosition() == position).findFirst().orElse(null);
            if (row == null) {
                row = new RoutineExerciseSet(this, position);
                laterSets.add(row);
            }
            row.setReps(sets.get(i));
        }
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

    RoutineCircuit getCircuit() {
        return circuit;
    }

    void setCircuit(RoutineCircuit circuit) {
        this.circuit = circuit;
    }

    public Long getSourceStepId() {
        return sourceStepId;
    }

    public void setSourceStepId(Long sourceStepId) {
        this.sourceStepId = sourceStepId;
    }

    /** Each of {@code source}'s steps, by id, as the step at the same place in its copy, where that is still the same exercise. */
    static Map<Long, Long> stepsByPlace(Routine source, Routine copy) {
        Map<Long, Long> steps = new HashMap<>();
        for (int i = 0; i < Math.min(source.getExercises().size(), copy.getExercises().size()); i++) {
            RoutineExercise from = source.getExercises().get(i);
            RoutineExercise to = copy.getExercises().get(i);
            if (from.getExercise().getId().equals(to.getExercise().getId())) {
                steps.put(from.getId(), to.getId());
            }
        }
        return steps;
    }
}
