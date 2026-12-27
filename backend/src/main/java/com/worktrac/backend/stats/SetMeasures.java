package com.worktrac.backend.stats;

import com.worktrac.backend.workoutset.SetDistance;
import com.worktrac.backend.workoutset.WorkoutSet;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;

// THE definitions of the two SET-level record measures on the server: the number a set is ranked by
// for est. 1RM (comparableValue) and its top weight (weightLb). Every server path that ranks,
// records or reports either one -- getSummary, getPrList, getExerciseTrend, getExerciseRecords,
// WorkoutSetService's isPR, SessionVolume's pounds -- calls these rather than re-deriving them.
//
// The client twins are frontend/src/utils/formulas.js#comparableValue (with #epley) and
// #weightLb, which the celebration, History's and the Log screen's badges, the offline summary
// and the PRs board use. The two sides are pinned to each other by
// shared/record-rules/set-measures-cases.json, run by BOTH SetMeasuresTest and formulas.test.js.
// Change a rule on one side only and a build fails.
@Component
public class SetMeasures {

    private final EpleyCalculator epleyCalculator;
    private final UnitConverter unitConverter;

    public SetMeasures(EpleyCalculator epleyCalculator, UnitConverter unitConverter) {
        this.epleyCalculator = epleyCalculator;
        this.unitConverter = unitConverter;
    }

    // Whether a set counts: toward set and rep totals, targets, and as somewhere to start the next one. All
    // but a warm-up (V190), which is done to get ready and says nothing about what somebody can lift. The
    // workout it is in still counts as a workout, and its time as time. Mirrored by formulas.js#isWorkingSet.
    public static boolean isWorkingSet(WorkoutSet set) {
        return !set.isWarmup();
    }

    // Whether a set competes for the records ranked by comparableValue (est. 1RM, Longest time). A
    // warm-up ranks for nothing, and neither does a weight or reps not recorded (its 0 means "unknown", not bodyweight or a failed set). A Countdown's hold
    // DOES rank on its time (Nate, Dec 8: the review lets the time be lowered, so one left as it is
    // was held for the whole countdown). A lift with 0 reps never does: it is a failed attempt, and
    // 1,000 lb x 0 took the PR for top weight and est. 1RM (Duet, 2026-12-25). Mirrored by
    // formulas.js#ranksOnValue and pinned by the shared set-measure cases.
    public static boolean ranksOnValue(WorkoutSet set) {
        return isWorkingSet(set) && !set.isWeightNotRecorded() && !set.isRepsNotRecorded() && didWork(set);
    }

    // A hold carries reps 0, so its time is what says it was done.
    private static boolean didWork(WorkoutSet set) {
        return set.getDurationSeconds() != null || set.getReps() > 0;
    }

    // Whether a set competes for the records ranked by its load (top weight, Heaviest load held,
    // best set volume) and adds to volume. A Countdown's load still counts; an unknown weight, or one
    // never lifted (0 reps), does not. Mirrored by formulas.js#ranksOnWeight.
    public static boolean ranksOnWeight(WorkoutSet set) {
        return isWorkingSet(set) && !set.isWeightNotRecorded() && !set.isRepsNotRecorded() && didWork(set);
    }

    // How far a set went, in whole hundred-thousandths of a meter: every stored distance is hundredths of
    // a unit, and this is the largest measure that holds a hundredth of a mile, a kilometer and a meter
    // exactly. So miles and kilometers rank against each other with no rounding, and the client's figure
    // is the same number. Null when the set has none. Mirrored by formulas.js#distanceMeasure.
    public static Long distance(WorkoutSet set) {
        return set.getDurationSeconds() == null ? null : distance(set.getDistance(), set.getDistanceUnit());
    }

    static Long distance(BigDecimal distance, String unit) {
        if (distance == null || unit == null) {
            return null;
        }
        long perHundredth = switch (unit) {
            case SetDistance.MILES -> 1_609_344L;
            case SetDistance.KILOMETERS -> 1_000_000L;
            case SetDistance.METERS -> 1_000L;
            default -> 0L;
        };
        return perHundredth == 0 ? null : distance.movePointRight(2).longValue() * perHundredth;
    }

    // What Best pace (Best speed on a bike) ranks by: distance over time, higher is better. Null for a
    // set too short to count, which is under 1 mile, 1 kilometer or 500 meters by the unit it was entered
    // in, so a 100 meter sprint doesn't hold the record over every run. Mirrored by formulas.js#speedMeasure.
    public static Double speed(WorkoutSet set) {
        return speed(set.getDistance(), set.getDistanceUnit(), set.getDurationSeconds());
    }

    static Double speed(BigDecimal distance, String unit, Integer durationSeconds) {
        Long measured = distance(distance, unit);
        if (measured == null || durationSeconds == null || durationSeconds < 1) {
            return null;
        }
        long least = switch (unit) {
            case SetDistance.MILES -> 160_934_400L;
            case SetDistance.KILOMETERS -> 100_000_000L;
            default -> 50_000_000L;
        };
        return measured < least ? null : measured.doubleValue() / durationSeconds;
    }

    // Whether a set has a number to show as "Last time": its time, its reps, or a load. One saved from a
    // timed routine with none of them has none, and a load of 0 is only "bodyweight", so without reps it
    // says nothing either. Nor does a warm-up: "Last time" is there to be beaten. Mirrored by formulas.js#setHasNumbers and pinned by the shared set-measure
    // cases.
    public static boolean hasNumbers(WorkoutSet set) {
        return isWorkingSet(set) && (set.getDurationSeconds() != null || !set.isRepsNotRecorded()
                || (!set.isWeightNotRecorded() && set.getWeight().signum() != 0));
    }

    // A set's active time (Trends' Time, the consistency grid's minutes): a hold's seconds, or the time
    // a timed routine's rep step took (phase 5, elapsedSeconds). Never rest, never how long a workout
    // was open. Mirrored by formulas.js#activeSeconds.
    public static int activeSeconds(WorkoutSet set) {
        if (set.getDurationSeconds() != null) {
            return set.getDurationSeconds();
        }
        return set.getElapsedSeconds() == null ? 0 : set.getElapsedSeconds();
    }

    // An assisted machine's number is HELP: the counterweight lifts that much of the person. So less of it
    // is the better set, however many reps the easier one had, then more reps at the same help. A set with
    // no help is the best of them. Nothing says how strong that makes anyone (it needs their body weight),
    // so there is no estimate and no top weight, and help is in no volume (SessionVolume).

    // Top weight: the load on the bar, in pounds so a kg set and an lb set rank together. Weight 0
    // is a bodyweight set, which is why the top-weight record never fires for one (0 is not a
    // record). Also the load half of every weight x reps figure (SessionVolume#loadVolumeLb).
    public BigDecimal weightLb(BigDecimal weight, String unit) {
        return unitConverter.toLb(weight, unit);
    }

    public BigDecimal weightLb(WorkoutSet set) {
        return weightLb(set.getWeight(), set.getUnit());
    }

    // The single number a set is ranked by for the est.-1RM record. Every comparison this feeds is
    // within ONE exercise, and an exercise has exactly one measure, so seconds are never weighed
    // against pounds.
    //
    // For a hold the value is the duration, and added load deliberately does NOT enter it: a
    // load-adjusted hold would need the person's bodyweight, which this app doesn't store, and
    // inventing a formula produces a number larger than anything they actually did. Load is
    // surfaced as its own record ("Heaviest load held") instead -- the same shape as heaviestWeight
    // sitting beside bestEst1rm rather than being fused into it.
    public BigDecimal comparableValue(BigDecimal weight, int reps, Integer durationSeconds, String unit) {
        if (durationSeconds != null) {
            return BigDecimal.valueOf(durationSeconds);
        }
        return comparableLb(weight, reps, unit);
    }

    public BigDecimal comparableValue(WorkoutSet set) {
        if (set.isAssisted()) {
            return weightLb(set).negate();
        }
        return comparableValue(set.getWeight(), set.getReps(), set.getDurationSeconds(), set.getUnit());
    }

    // What decides between two sets of equal value: the heavier load, or on an assisted machine more reps.
    private BigDecimal tiebreak(WorkoutSet set) {
        return set.isAssisted() ? BigDecimal.valueOf(set.getReps()) : weightLb(set);
    }

    // Reps with nothing added: ranked by a rep count, where a loaded lift is ranked by pounds. Not on an
    // assisted machine, where 0 is the least help of all.
    public static boolean isBodyweightReps(WorkoutSet set) {
        return !set.isAssisted() && set.getDurationSeconds() == null && set.getWeight().signum() == 0;
    }

    // Whether `set` is a better set of an exercise than `best`: the one ranking of whole sets. A set with
    // weight on it is above any set of reps without, however many (Nate, Dec 26, 2026: 35 pull-ups held the
    // PRs board over 25 lb x 8, a rep count beating pounds). Then the higher value, then the tiebreak; a
    // full tie is not better. Mirrored by formulas.js#outranks and pinned by the shared "outranks" cases.
    public boolean outranks(WorkoutSet set, WorkoutSet best) {
        boolean repsOnly = isBodyweightReps(set);
        if (repsOnly != isBodyweightReps(best)) {
            return !repsOnly;
        }
        int byValue = comparableValue(set).compareTo(comparableValue(best));
        return byValue > 0 || (byValue == 0 && tiebreak(set).compareTo(tiebreak(best)) > 0);
    }

    // Epley's formula multiplies weight by a reps-based factor, so at weight == 0 (a bodyweight set
    // logged with no added load) it collapses to 0 no matter how many reps were done -- every
    // bodyweight set would then tie forever, hiding genuine rep-count improvement. Reps are the
    // only real signal of performance at zero added weight, so the rep count IS the comparable
    // value there. (Not capped: the 12-rep cap is Epley's, and a cap here would tie every pull-up
    // set above 12.)
    public BigDecimal comparableLb(BigDecimal weight, int reps, String unit) {
        if (weight.compareTo(BigDecimal.ZERO) == 0) {
            return BigDecimal.valueOf(reps);
        }
        return unitConverter.toLb(epleyCalculator.estimate1RM(weight, reps), unit);
    }
}
