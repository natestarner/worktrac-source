package com.worktrac.backend.workoutset;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.time.Instant;

// idempotencyKey and clientLoggedAt are optional and only sent by the client's log-set mutation:
//  - idempotencyKey dedupes a retried/offline-replayed write so it can't double-insert.
//  - clientLoggedAt records when the set actually happened, so a delayed/queued sync keeps an
//    honest created_at (and thus an honest rest_seconds gap) rather than measuring the sync moment.
//
// routineRun is sent only while a routine is running (phase 1d): the run the device named when the
// routine started, and the step the set was logged at. Optional, and deliberately NOT @Valid --
// see LogSetRoutineRun for why nothing in it may ever refuse the set.
//
// elapsedSeconds, clockTimed, weightNotRecorded and repsNotRecorded (phase 5, V148) are sent only by a timed routine's
// review: how long a rep step took, that a Countdown set a hold's time, and that the person had no
// weight to use. Optional, with NO bean validation for the same reason as routineRun: WorkoutSet
// #recordTimedStep drops whatever does not fit the set's measure instead of refusing the set.
//
// distance and distanceUnit (V178) are optional, beside a time only, and have NO bean validation either:
// SetDistance drops one that can't be stored and the set keeps its time.
//
// timeZone (V205) is the IANA zone the device was in at the tap, sent on every live set because any of them
// may be the one that starts the workout. No validation: WorkoutTimeZone keeps a name it knows.
//
// warmup is true for a set done at a step in its routine's warm-up, where the app already shows it as one. Absent
// from the Watch and from older apps, which don't know: RoutineRunService#attach then reads it off the step.
//
// unit is lb or kg, what the weight was in where it was typed. The household's own at the time of saving was used
// before, so a set queued before a change from pounds to kilos, or on a device that hadn't heard of it, became that
// many kilos. Absent from older apps, and no validation: anything else reads as the household's.
//
// durationSeconds is sent instead of a rep count for a duration-tracked exercise (a plank, a
// loaded carry). It is NOT @NotNull-paired with reps here on purpose -- which measure a payload is
// allowed to carry depends on the exercise, which bean validation cannot see. WorkoutSetService
// resolves it (see resolveMeasure) and is deliberately lenient about one legacy shape rather than
// rejecting it, because a definitive 4xx is the one thing that permanently discards a durably
// queued offline write.
public record LogSetRequest(
        @NotNull Long exerciseId,
        @NotNull @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal weight,
        @NotNull @Min(value = 0, message = "must be 0 or greater") Integer reps,
        @Min(value = 1, message = "must be 1 or greater") Integer durationSeconds,
        String idempotencyKey,
        Instant clientLoggedAt,
        LogSetRoutineRun routineRun,
        Integer elapsedSeconds,
        Boolean clockTimed,
        Boolean weightNotRecorded,
        Boolean repsNotRecorded,
        BigDecimal distance,
        String distanceUnit,
        String timeZone,
        Boolean warmup,
        String unit
) {

    // The shape before unit, kept so existing callers and tests compile.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, Integer durationSeconds,
                          String idempotencyKey, Instant clientLoggedAt, LogSetRoutineRun routineRun,
                          Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded,
                          Boolean repsNotRecorded, BigDecimal distance, String distanceUnit, String timeZone,
                          Boolean warmup) {
        this(exerciseId, weight, reps, durationSeconds, idempotencyKey, clientLoggedAt, routineRun,
                elapsedSeconds, clockTimed, weightNotRecorded, repsNotRecorded, distance, distanceUnit, timeZone,
                warmup, null);
    }

    // The shape before warmup, kept so existing callers and tests compile.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, Integer durationSeconds,
                          String idempotencyKey, Instant clientLoggedAt, LogSetRoutineRun routineRun,
                          Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded,
                          Boolean repsNotRecorded, BigDecimal distance, String distanceUnit, String timeZone) {
        this(exerciseId, weight, reps, durationSeconds, idempotencyKey, clientLoggedAt, routineRun,
                elapsedSeconds, clockTimed, weightNotRecorded, repsNotRecorded, distance, distanceUnit, timeZone, null);
    }

    // The shape before timeZone (V205), kept so existing callers and tests compile.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, Integer durationSeconds,
                          String idempotencyKey, Instant clientLoggedAt, LogSetRoutineRun routineRun,
                          Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded,
                          Boolean repsNotRecorded, BigDecimal distance, String distanceUnit) {
        this(exerciseId, weight, reps, durationSeconds, idempotencyKey, clientLoggedAt, routineRun,
                elapsedSeconds, clockTimed, weightNotRecorded, repsNotRecorded, distance, distanceUnit, null);
    }

    // The shape before distance (V178), kept so existing callers and tests compile.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, Integer durationSeconds,
                          String idempotencyKey, Instant clientLoggedAt, LogSetRoutineRun routineRun,
                          Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded,
                          Boolean repsNotRecorded) {
        this(exerciseId, weight, reps, durationSeconds, idempotencyKey, clientLoggedAt, routineRun,
                elapsedSeconds, clockTimed, weightNotRecorded, repsNotRecorded, null, null, null);
    }

    // The phase-5 shape before repsNotRecorded (V148), kept so existing callers and tests compile.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, Integer durationSeconds,
                          String idempotencyKey, Instant clientLoggedAt, LogSetRoutineRun routineRun,
                          Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded) {
        this(exerciseId, weight, reps, durationSeconds, idempotencyKey, clientLoggedAt, routineRun,
                elapsedSeconds, clockTimed, weightNotRecorded, null);
    }

    // The pre-phase-5 seven-arg shape (no timed-step fields), kept so existing callers and tests compile.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, Integer durationSeconds,
                          String idempotencyKey, Instant clientLoggedAt, LogSetRoutineRun routineRun) {
        this(exerciseId, weight, reps, durationSeconds, idempotencyKey, clientLoggedAt, routineRun, null, null, null, null);
    }

    // The pre-routine-run six-arg shape, kept so existing callers and tests keep compiling.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, Integer durationSeconds,
                          String idempotencyKey, Instant clientLoggedAt) {
        this(exerciseId, weight, reps, durationSeconds, idempotencyKey, clientLoggedAt, null);
    }

    // Convenience for callers/tests that don't exercise the idempotency/timestamp path.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps) {
        this(exerciseId, weight, reps, null, null, null, null);
    }

    // The pre-duration five-arg shape, kept so existing callers and tests keep compiling.
    public LogSetRequest(Long exerciseId, BigDecimal weight, Integer reps, String idempotencyKey,
                          Instant clientLoggedAt) {
        this(exerciseId, weight, reps, null, idempotencyKey, clientLoggedAt, null);
    }
}
