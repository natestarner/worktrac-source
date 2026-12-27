package com.worktrac.backend.workoutset;

import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.workoutsession.WorkoutSession;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.math.BigDecimal;
import java.time.Instant;

// Named WorkoutSet (not Set) to avoid clashing with java.util.Set.
@Entity
@Table(name = "workout_sets")
public class WorkoutSet {

    public static final String UNIT_LB = "lb";
    public static final String UNIT_KG = "kg";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_id", nullable = false)
    private WorkoutSession session;

    // Denormalized from session.person for query convenience; app-layer invariant that
    // it always matches session.getPerson().
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "person_id", nullable = false)
    private Person person;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false)
    private Exercise exercise;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal weight;

    @Column(nullable = false)
    private int reps;

    // Seconds held, for a set of a duration-tracked exercise (V47). Null for every strength set.
    // When this is set, reps is 0 -- a hold genuinely has zero repetitions, which keeps volume
    // (weight * reps) and totalReps correct with no null handling. CK_workout_sets_duration_reps
    // (V48) enforces that pairing.
    //
    // What marks a row as a hold is its EXERCISE's tracking_type, never reps == 0 -- 0 is also a
    // legal strength value (a failed set).
    @Column(name = "duration_seconds")
    private Integer durationSeconds;

    @Column(nullable = false, length = 2)
    private String unit;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // Seconds of rest before this set, snapshotted once at insert time -- see the
    // V17 migration and WorkoutSetService.insertSetAndDetectPr for the full rule (live
    // sets only, null for the first set of an exercise in a session). Deliberately has
    // no setter: it must never be recomputed after the fact (e.g. from editSet, or if an
    // earlier/later set is edited or deleted), since it records what actually happened
    // at the time, not a live-derived value. Never set this from anywhere but the
    // constructor.
    @Column(name = "rest_seconds", updatable = false)
    private Integer restSeconds;

    // Client-generated idempotency key (see V40/V41). Unique when present; lets a retried/replayed
    // log-set be deduped by the service. Null for historical rows and any write without one.
    @Column(name = "client_key", length = 64, updatable = false)
    private String clientKey;

    // Set only when a CSV/Excel import created this row (V54/V55). Null for everything logged in
    // the app, which is the honest answer rather than "unknown": the column exists so an import
    // can be undone and so imported data stays identifiable. Set once at creation by
    // csvimport/CsvImportService and never changed afterwards.
    @Column(name = "import_batch_id")
    private Long importBatchId;

    // The routine run this set was logged in, and the step it was logged at (V134). Both null for a
    // set logged outside a routine, which is almost every set; during a run the step is 0 for an
    // exercise not in the routine, and null when unknown (RoutineRunService.stepOf). Set once, before
    // insert, by RoutineRunService.attach, and never changed: which run a set was part of is a fact
    // about when it was logged. routine_step_id is a soft reference to routine_exercises.id -- a step
    // removed from its routine leaves its sets alone.
    @Column(name = "routine_run_id", updatable = false)
    private Long routineRunId;

    @Column(name = "routine_step_id", updatable = false)
    private Long routineStepId;

    // What a timed routine's review saves beside the measure (phase 5, V145); all three null on every
    // other set. elapsedSeconds is how long a REP step took -- never on a hold, whose time is
    // durationSeconds, and kept out of durationSeconds because every build reads a set carrying that
    // as a hold. clockTimed marks a hold whose time a Countdown set, so it ranks for nothing on time
    // (SetMeasures#ranksOnValue). weightNotRecorded marks a set saved with no weight to use: its 0 is
    // "unknown", not bodyweight, so it ranks for nothing and adds no volume. The first two are facts
    // about how the set was done and never change; an edit that gives the set a weight clears the third.
    @Column(name = "elapsed_seconds", updatable = false)
    private Integer elapsedSeconds;

    @Column(name = "clock_timed", updatable = false)
    private Boolean clockTimed;

    @Column(name = "weight_not_recorded")
    private Boolean weightNotRecorded;

    // repsNotRecorded (V148): the review saved the set with no reps anyone knew, so its reps 0 is
    // "unknown", not a failed set. It ranks for nothing and adds no volume, like an unknown weight; an
    // edit that gives the set reps clears it.
    @Column(name = "reps_not_recorded")
    private Boolean repsNotRecorded;

    // How far a timed set went, and the unit it was entered in (V178): both or neither, only beside a
    // time, and null on every set logged without one. Written only through recordDistance. Pace is
    // worked out from the two (SetMeasures#speed), never stored.
    @Column(precision = 8, scale = 2)
    private BigDecimal distance;

    @Column(name = "distance_unit", length = 2)
    private String distanceUnit;

    // The person marked this set as a warm-up, after logging it (V190). It is still part of the workout and
    // of History, and counts toward nothing else: no set count, reps, volume or record. Null unless marked,
    // and only an edit that says so changes it (EditSetRequest).
    @Column
    private Boolean warmup;

    protected WorkoutSet() {
    }

    public WorkoutSet(WorkoutSession session, Person person, Exercise exercise, BigDecimal weight, int reps, String unit,
                       Integer restSeconds, Instant createdAt, String clientKey) {
        this(session, person, exercise, weight, reps, null, unit, restSeconds, createdAt, clientKey);
    }

    public WorkoutSet(WorkoutSession session, Person person, Exercise exercise, BigDecimal weight, int reps,
                       Integer durationSeconds, String unit, Integer restSeconds, Instant createdAt, String clientKey) {
        this.session = session;
        this.person = person;
        this.exercise = exercise;
        this.weight = weight;
        this.reps = reps;
        this.durationSeconds = durationSeconds;
        this.unit = unit;
        this.restSeconds = restSeconds;
        // May be null -> prePersist falls back to now(). When supplied (the client's real logging
        // time) it's honored so a delayed/offline sync keeps an accurate created_at.
        this.createdAt = createdAt;
        this.clientKey = clientKey;
    }

    @PrePersist
    void prePersist() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public Long getImportBatchId() {
        return importBatchId;
    }

    public void setImportBatchId(Long importBatchId) {
        this.importBatchId = importBatchId;
    }

    public Long getId() {
        return id;
    }

    public WorkoutSession getSession() {
        return session;
    }

    public Person getPerson() {
        return person;
    }

    public Exercise getExercise() {
        return exercise;
    }

    // Its weight is help from the machine, not weight lifted (Exercise.LOAD_TYPE_ASSISTED).
    public boolean isAssisted() {
        return exercise != null && exercise.isAssisted();
    }

    public BigDecimal getWeight() {
        return weight;
    }

    public void setWeight(BigDecimal weight) {
        this.weight = weight;
    }

    public int getReps() {
        return reps;
    }

    public void setReps(int reps) {
        this.reps = reps;
    }

    public Integer getDurationSeconds() {
        return durationSeconds;
    }

    public void setDurationSeconds(Integer durationSeconds) {
        this.durationSeconds = durationSeconds;
    }

    public String getUnit() {
        return unit;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Integer getRestSeconds() {
        return restSeconds;
    }

    public String getClientKey() {
        return clientKey;
    }

    public Long getRoutineRunId() {
        return routineRunId;
    }

    public Long getRoutineStepId() {
        return routineStepId;
    }

    public Integer getElapsedSeconds() {
        return elapsedSeconds;
    }

    public boolean isClockTimed() {
        return Boolean.TRUE.equals(clockTimed);
    }

    public boolean isWeightNotRecorded() {
        return Boolean.TRUE.equals(weightNotRecorded);
    }

    public boolean isRepsNotRecorded() {
        return Boolean.TRUE.equals(repsNotRecorded);
    }

    /**
     * Records how a timed routine's step was done, before insert (phase 5). Normalized so the row can
     * only say what is true of its measure: an elapsed time only on a rep set, clock-timed only on a
     * hold, and "not recorded" only where the weight is 0. Anything else is dropped, never refused.
     */
    public void recordTimedStep(Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded) {
        recordTimedStep(elapsedSeconds, clockTimed, weightNotRecorded, null);
    }

    /** As above, plus "reps not recorded" (V148): only on a rep set whose reps are 0. */
    public void recordTimedStep(Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded,
                                Boolean repsNotRecorded) {
        boolean hold = durationSeconds != null;
        this.elapsedSeconds = !hold && elapsedSeconds != null && elapsedSeconds >= 1 ? elapsedSeconds : null;
        this.clockTimed = hold && Boolean.TRUE.equals(clockTimed) ? Boolean.TRUE : null;
        this.weightNotRecorded = Boolean.TRUE.equals(weightNotRecorded) && weight != null
                && weight.signum() == 0 ? Boolean.TRUE : null;
        this.repsNotRecorded = Boolean.TRUE.equals(repsNotRecorded) && !hold && reps == 0 ? Boolean.TRUE : null;
    }

    public BigDecimal getDistance() {
        return distance;
    }

    public String getDistanceUnit() {
        return distanceUnit;
    }

    /** Null clears it. A set with no time takes no distance. */
    public void recordDistance(SetDistance distance) {
        SetDistance kept = durationSeconds == null ? null : distance;
        this.distance = kept == null ? null : kept.value();
        this.distanceUnit = kept == null ? null : kept.unit();
    }

    public boolean isWarmup() {
        return Boolean.TRUE.equals(warmup);
    }

    public void setWarmup(boolean warmup) {
        this.warmup = warmup ? Boolean.TRUE : null;
    }

    /** An edit gave the set a weight, so it is no longer "not recorded". */
    public void weightRecorded() {
        this.weightNotRecorded = null;
    }

    /** An edit gave the set reps, so they are no longer "not recorded". */
    public void repsRecorded() {
        this.repsNotRecorded = null;
    }

    /** Places this not-yet-saved set in a routine run, at a step, NOT_IN_ROUTINE, or null when unknown. */
    public void placeInRoutineRun(Long runId, Long stepId) {
        this.routineRunId = runId;
        this.routineStepId = runId == null ? null : stepId;
    }
}
