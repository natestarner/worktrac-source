package com.worktrac.backend.aiconnect;

import com.worktrac.backend.exercise.ExerciseDto;
import com.worktrac.backend.stats.SetMeasures;
import com.worktrac.backend.workoutset.WorkoutSet;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * The general stats tool's engine: filter a person's sets, group them, and compute measures --
 * from the SAME set load and the SAME formulas the app's PRs and Trends use (StatsService's
 * whole-person load, {@link SetMeasures}' pounds and Epley), so the AI's numbers match the screen.
 *
 * <p>⚠️ No SQL is built from what the AI asks. It picks options from fixed lists; this class
 * filters and folds in Java over a load whose cost StatsCostTest already guards. That is what makes
 * "the AI can ask anything the options combine to" safe: there is no query language to inject into
 * and no new query plan for the Basic-tier database to get wrong.
 */
final class AiStatsQuery {

    static final List<String> GROUPS = List.of("day", "week", "month", "year", "exercise", "muscle_group", "person");
    static final List<String> MEASURES = List.of("heaviest_weight", "best_e1rm", "volume", "sets", "reps",
            "workouts", "longest_time", "last_trained");
    private static final BigDecimal LB_PER_KG = new BigDecimal("2.20462");

    record Filters(LocalDate from, LocalDate to, Set<Long> exerciseIds, Set<String> muscleGroups,
                   String trackingType) {
    }

    record PersonSets(Long personId, String personName, List<WorkoutSet> sets) {
    }

    private final SetMeasures setMeasures;
    private final Map<Long, ExerciseDto> exercises;
    private final ZoneId zone;
    private final String unit;
    // Exercises that reached a muscle question (grouped or filtered by muscle) with no muscles set.
    // Named back to the AI so "12 sets are unspecified" can become "set the muscles of Zorp Press".
    private final Set<String> withoutMuscles = new TreeSet<>();

    AiStatsQuery(SetMeasures setMeasures, Map<Long, ExerciseDto> exercises, ZoneId zone, String unit) {
        this.setMeasures = setMeasures;
        this.exercises = exercises;
        this.zone = zone;
        this.unit = weightUnit(unit);
    }

    /** One output row: its group values, then each requested measure. */
    List<Map<String, Object>> run(List<PersonSets> people, Filters filters, List<String> groupBy,
                                  List<String> measures) {
        // Ordered by the group values (time groups sort as ISO dates, which sort correctly as text).
        TreeMap<List<String>, Accumulator> groups = new TreeMap<>(AiStatsQuery::compareKeys);
        for (PersonSets person : people) {
            for (WorkoutSet set : person.sets()) {
                ExerciseDto exercise = exercises.get(set.getExercise().getId());
                if (!matches(set, exercise, filters)) continue;
                for (List<String> key : keysFor(set, exercise, person, groupBy)) {
                    groups.computeIfAbsent(key, k -> new Accumulator()).add(set, localDate(set));
                }
            }
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map.Entry<List<String>, Accumulator> entry : groups.entrySet()) {
            Map<String, Object> row = new LinkedHashMap<>();
            for (int i = 0; i < groupBy.size(); i++) {
                row.put(groupBy.get(i), entry.getKey().get(i));
            }
            entry.getValue().write(row, measures);
            rows.add(row);
        }
        return rows;
    }

    /** Names of the exercises that were grouped or filtered by muscle with no muscles set, A-Z. */
    List<String> exercisesWithoutMuscles() {
        return List.copyOf(withoutMuscles);
    }

    private boolean matches(WorkoutSet set, ExerciseDto exercise, Filters filters) {
        LocalDate date = localDate(set);
        if (filters.from() != null && date.isBefore(filters.from())) return false;
        if (filters.to() != null && date.isAfter(filters.to())) return false;
        if (!filters.exerciseIds().isEmpty() && !filters.exerciseIds().contains(set.getExercise().getId())) {
            return false;
        }
        if (filters.trackingType() != null) {
            String kind = trackingKind(set);
            if (!filters.trackingType().equals(kind)) return false;
        }
        // Last, so an exercise is reported as having no muscles only when every other filter took it.
        if (!filters.muscleGroups().isEmpty()) {
            if (hasNoMuscles(exercise)) {
                noteWithoutMuscles(exercise);
                return false;
            }
            boolean any = exercise.primaryMuscles().stream()
                    .anyMatch(m -> filters.muscleGroups().contains(m.toLowerCase()));
            if (!any) return false;
        }
        return true;
    }

    private static boolean hasNoMuscles(ExerciseDto exercise) {
        return exercise == null || exercise.primaryMuscles() == null || exercise.primaryMuscles().isEmpty();
    }

    private void noteWithoutMuscles(ExerciseDto exercise) {
        if (exercise != null) withoutMuscles.add(exercise.name());
    }

    /** "weight", "bodyweight" or "time" -- the three kinds the app logs. */
    static String trackingKind(WorkoutSet set) {
        if (set.getDurationSeconds() != null) return "time";
        return set.getWeight().compareTo(BigDecimal.ZERO) == 0 ? "bodyweight" : "weight";
    }

    private List<List<String>> keysFor(WorkoutSet set, ExerciseDto exercise, PersonSets person, List<String> groupBy) {
        List<List<String>> keys = new ArrayList<>();
        keys.add(new ArrayList<>());
        for (String group : groupBy) {
            List<String> values = valuesFor(group, set, exercise, person);
            List<List<String>> next = new ArrayList<>();
            for (List<String> key : keys) {
                for (String value : values) {
                    List<String> extended = new ArrayList<>(key);
                    extended.add(value);
                    next.add(extended);
                }
            }
            keys = next;
        }
        return keys;
    }

    private List<String> valuesFor(String group, WorkoutSet set, ExerciseDto exercise, PersonSets person) {
        LocalDate date = localDate(set);
        return switch (group) {
            case "day" -> List.of(date.toString());
            // Weeks start on Monday, like Trends.
            case "week" -> List.of(date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).toString());
            case "month" -> List.of(date.toString().substring(0, 7));
            case "year" -> List.of(String.valueOf(date.getYear()));
            case "exercise" -> List.of(exercise == null ? "Unknown exercise" : exercise.name());
            // A set counts once for each PRIMARY muscle of its exercise. Undescribed exercises are
            // grouped as "unspecified" rather than dropped, so totals still add up.
            case "muscle_group" -> {
                if (!hasNoMuscles(exercise)) yield exercise.primaryMuscles();
                noteWithoutMuscles(exercise);
                yield List.of("unspecified");
            }
            case "person" -> List.of(person.personName());
            default -> List.of("");
        };
    }

    private LocalDate localDate(WorkoutSet set) {
        return LocalDate.ofInstant(set.getSession().getStartedAt(), zone);
    }

    private static int compareKeys(List<String> a, List<String> b) {
        for (int i = 0; i < Math.min(a.size(), b.size()); i++) {
            int c = a.get(i).compareTo(b.get(i));
            if (c != 0) return c;
        }
        return Integer.compare(a.size(), b.size());
    }

    private BigDecimal inUnit(BigDecimal pounds) {
        return inUnit(pounds, unit);
    }

    /**
     * A weight held in pounds, in the household's unit ("kg", else pounds), to one decimal. The one
     * conversion every AI tool answers with, so a kg household never reads a pound value as kg.
     */
    static BigDecimal inUnit(BigDecimal pounds, String unit) {
        if (pounds == null) return null;
        BigDecimal value = "kg".equals(unit) ? pounds.divide(LB_PER_KG, 4, RoundingMode.HALF_UP) : pounds;
        return value.setScale(1, RoundingMode.HALF_UP);
    }

    /** The household's unit as the tools label it: "kg", or "lb" for anything else. */
    static String weightUnit(String householdUnit) {
        return "kg".equals(householdUnit) ? "kg" : "lb";
    }

    private final class Accumulator {
        BigDecimal heaviestLb;
        LocalDate heaviestOn;
        BigDecimal bestE1rmLb;
        LocalDate bestE1rmOn;
        BigDecimal volumeLb = BigDecimal.ZERO;
        int sets;
        long reps;
        final Set<Long> workouts = new HashSet<>();
        Integer longestSeconds;
        LocalDate longestOn;
        LocalDate lastTrained;

        void add(WorkoutSet set, LocalDate date) {
            workouts.add(set.getSession().getId());
            if (lastTrained == null || date.isAfter(lastTrained)) lastTrained = date;
            // A warm-up makes it a workout and nothing more, as in the app's own totals.
            if (!SetMeasures.isWorkingSet(set)) return;
            sets++;
            reps += set.getReps();
            if (set.getDurationSeconds() != null) {
                if (longestSeconds == null || set.getDurationSeconds() > longestSeconds) {
                    longestSeconds = set.getDurationSeconds();
                    longestOn = date;
                }
                return;
            }
            if (set.getWeight().compareTo(BigDecimal.ZERO) > 0) {
                BigDecimal weightLb = setMeasures.weightLb(set);
                if (heaviestLb == null || weightLb.compareTo(heaviestLb) > 0) {
                    heaviestLb = weightLb;
                    heaviestOn = date;
                }
                // Epley, capped at 12 reps -- the app's own est. 1RM (SetMeasures.comparableLb).
                BigDecimal e1rm = setMeasures.comparableLb(set.getWeight(), set.getReps(), set.getUnit());
                if (bestE1rmLb == null || e1rm.compareTo(bestE1rmLb) > 0) {
                    bestE1rmLb = e1rm;
                    bestE1rmOn = date;
                }
                volumeLb = volumeLb.add(weightLb.multiply(BigDecimal.valueOf(set.getReps())));
            }
        }

        void write(Map<String, Object> row, List<String> measures) {
            for (String measure : measures) {
                switch (measure) {
                    case "heaviest_weight" -> {
                        row.put("heaviest_weight", inUnit(heaviestLb));
                        row.put("heaviest_weight_date", heaviestOn == null ? null : heaviestOn.toString());
                    }
                    case "best_e1rm" -> {
                        row.put("best_e1rm", inUnit(bestE1rmLb));
                        row.put("best_e1rm_date", bestE1rmOn == null ? null : bestE1rmOn.toString());
                    }
                    case "volume" -> row.put("volume", inUnit(volumeLb));
                    case "sets" -> row.put("sets", sets);
                    case "reps" -> row.put("reps", reps);
                    case "workouts" -> row.put("workouts", workouts.size());
                    case "longest_time" -> {
                        row.put("longest_time_seconds", longestSeconds);
                        row.put("longest_time_date", longestOn == null ? null : longestOn.toString());
                    }
                    case "last_trained" -> row.put("last_trained", lastTrained == null ? null : lastTrained.toString());
                    default -> {
                    }
                }
            }
        }
    }

    static Instant startOf(LocalDate date, ZoneId zone) {
        return date.atStartOfDay(zone).toInstant();
    }
}
