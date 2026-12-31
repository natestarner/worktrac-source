package com.worktrac.backend.routine;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.SqlParameterValue;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Types;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * The numbers one workout of a program has of its own, which stand in for the routine's there: the one place that
 * reads or writes them. A step with none keeps the routine's ({@link RoutineTargets}).
 *
 * <p>Two sorts, kept apart as a routine's are. A person's own ({@code program_workout_targets}, V223), weight
 * included, are theirs alone. The plan's ({@code program_workout_plan}, V227), sets and reps only, are for everyone
 * doing it, and go with its link.
 *
 * <p>Called inside {@code ProgramService}'s and {@link RoutineRunService}'s transactions, after the person
 * guard has run. Rows go to the database together, for {@link RoutineRunTargetWriter}'s reason.
 */
@Component
public class ProgramTargets {

    /** Every set of every exercise of the longest program anybody will write, and a stop to a mistaken one. */
    static final int ROWS_MAX = 6000;

    // The hints: RoutineRepository.LOOP_JOIN. Left to choose, SQL Server read every program's workouts whole.
    private static final String SELECT = """
            SELECT t.id, t.program_workout_id, t.person_id, t.routine_step_id, t.position, t.set_count,
                   t.target_weight, t.target_reps, t.target_reps_max, t.target_unit
            FROM program_workouts w WITH (FORCESEEK)
            JOIN program_workout_targets t WITH (FORCESEEK) ON t.program_workout_id = w.id
            JOIN routine_exercises s ON s.id = t.routine_step_id AND s.routine_id = w.routine_id
            """;
    private static final String ORDER = " ORDER BY t.program_workout_id, t.person_id, s.sort_order, s.id, t.position OPTION (LOOP JOIN)";

    private final NamedParameterJdbcTemplate jdbc;

    public ProgramTargets(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** What the plan asks for at one step of a workout. On the way in, with a workout that is a copy of another. */
    public record PlanStep(@NotNull Long stepId,
                           @Min(value = 1, message = "must be 1 or more")
                           @Max(value = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) Integer setCount,
                           @Size(max = TargetSet.MAX, message = TargetSet.MAX_MESSAGE)
                           List<PlanTarget.@NotNull @Valid Reps> sets) {

        static PlanStep of(Long stepId, PlanTarget plan) {
            return new PlanStep(stepId, plan.setCount(), plan.sets());
        }

        public PlanTarget plan() {
            return PlanTarget.of(setCount, sets == null ? List.of()
                    : sets.stream().map(set -> new TargetValues(null, set.reps(), set.repsMax(), null).over(null)).toList());
        }
    }

    private record Place(Long workoutId, Long stepId, int position) {
    }

    private record Row(Long id, Long workoutId, Long personId, Long stepId, int position, Integer setCount,
                       TargetValues values) {
        Place place() {
            return new Place(workoutId, stepId, position);
        }
    }

    /** This person's own, by workout, for every workout of these programs where they have any. */
    public Map<Long, List<ProgramStepTarget>> of(Long personId, Collection<Long> programIds) {
        if (programIds.isEmpty()) {
            return Map.of();
        }
        return byWorkout(read(SELECT + "WHERE w.program_id IN (:programs) AND t.person_id = :person" + ORDER,
                Map.of("programs", programIds, "person", personId)));
    }

    /** Their sets and reps by workout and step: what {@link PlanTarget#after} compares. */
    public Map<Long, Map<Long, PlanTarget>> setsAndReps(Long personId, Long programId) {
        Map<Long, Map<Long, PlanTarget>> out = new HashMap<>();
        of(personId, List.of(programId)).forEach((workoutId, steps) -> steps.forEach(step -> {
            PlanTarget theirs = PlanTarget.of(step.setCount(), step.everySet());
            if (theirs != null) {
                out.computeIfAbsent(workoutId, id -> new HashMap<>()).put(step.stepId(), theirs);
            }
        }));
        return out;
    }

    /** The plan's own sets and reps, by workout and then step, in the routines' order. */
    public Map<Long, Map<Long, PlanTarget>> plansOf(Collection<Long> programIds) {
        Map<Long, Map<Long, PlanTarget>> out = new LinkedHashMap<>();
        if (programIds.isEmpty()) {
            return out;
        }
        Map<Long, Map<Long, Integer>> counts = new HashMap<>();
        Map<Long, Map<Long, List<TargetValues>>> sets = new LinkedHashMap<>();
        jdbc.query("""
                SELECT t.program_workout_id, t.routine_step_id, t.position, t.set_count, t.target_reps, t.target_reps_max
                FROM program_workouts w WITH (FORCESEEK)
                JOIN program_workout_plan t WITH (FORCESEEK) ON t.program_workout_id = w.id
                JOIN routine_exercises s ON s.id = t.routine_step_id AND s.routine_id = w.routine_id
                WHERE w.program_id IN (:programs)
                ORDER BY t.program_workout_id, s.sort_order, s.id, t.position
                OPTION (LOOP JOIN)
                """, Map.of("programs", programIds), rs -> {
            Long workoutId = rs.getLong("program_workout_id");
            Long stepId = rs.getLong("routine_step_id");
            if (rs.getInt("position") == 1) {
                counts.computeIfAbsent(workoutId, id -> new HashMap<>()).put(stepId, rs.getObject("set_count", Integer.class));
            }
            sets.computeIfAbsent(workoutId, id -> new LinkedHashMap<>()).computeIfAbsent(stepId, id -> new ArrayList<>())
                    .add(new TargetValues(null, rs.getObject("target_reps", Integer.class), rs.getObject("target_reps_max", Integer.class), null));
        });
        sets.forEach((workoutId, steps) -> steps.forEach((stepId, values) -> out
                .computeIfAbsent(workoutId, id -> new LinkedHashMap<>())
                .put(stepId, PlanTarget.of(counts.getOrDefault(workoutId, Map.of()).get(stepId), values))));
        return out;
    }

    public static List<PlanStep> asSteps(Map<Long, PlanTarget> plan) {
        return plan == null || plan.isEmpty() ? null
                : plan.entrySet().stream().map(step -> PlanStep.of(step.getKey(), step.getValue())).toList();
    }

    /** The plan's numbers at these workouts become exactly these; a workout it doesn't name keeps what it has. */
    public void writePlan(Long programId, Map<Long, Map<Long, PlanTarget>> wanted) {
        Map<Long, Map<Long, PlanTarget>> held = plansOf(List.of(programId));
        List<Map<String, Object>> rows = new ArrayList<>();
        List<Long> changed = new ArrayList<>();
        wanted.forEach((workoutId, steps) -> {
            if (steps.equals(held.getOrDefault(workoutId, Map.of()))) {
                return;
            }
            changed.add(workoutId);
            steps.forEach((stepId, plan) -> {
                List<PlanTarget.Reps> sets = plan.sets().isEmpty() ? List.of(new PlanTarget.Reps(null, null)) : plan.sets();
                for (int i = 0; i < sets.size(); i++) {
                    Map<String, Object> row = new HashMap<>();
                    row.put("workout", workoutId);
                    row.put("step", stepId);
                    row.put("position", i + 1);
                    row.put("setCount", new SqlParameterValue(Types.INTEGER, i == 0 ? plan.setCount() : null));
                    row.put("reps", new SqlParameterValue(Types.INTEGER, sets.get(i).reps()));
                    row.put("repsMax", new SqlParameterValue(Types.INTEGER, sets.get(i).repsMax()));
                    rows.add(row);
                }
            });
        });
        if (rows.size() > ROWS_MAX) {
            throw new IllegalArgumentException("That's more sets than one program can hold.");
        }
        if (!changed.isEmpty()) {
            jdbc.update("DELETE FROM program_workout_plan WHERE program_workout_id IN (:workouts)", Map.of("workouts", changed));
        }
        if (!rows.isEmpty()) {
            insertPlan(rows);
        }
    }

    @SuppressWarnings("unchecked")
    private void insertPlan(List<Map<String, Object>> rows) {
        jdbc.batchUpdate("""
                INSERT INTO program_workout_plan (program_workout_id, routine_step_id, position, set_count, target_reps, target_reps_max)
                VALUES (:workout, :step, :position, :setCount, :reps, :repsMax)
                """, rows.toArray(Map[]::new));
    }

    /**
     * What a run started from this workout aims for, or nothing: an unknown workout, one now holding another
     * routine, a program this person isn't in and numbers that aren't theirs are all simply no numbers.
     */
    List<ProgramStepTarget> forRun(Long personId, Long workoutId, Long routineId) {
        if (workoutId == null) {
            return List.of();
        }
        return byWorkout(read(SELECT + """
                WHERE t.program_workout_id = :workout AND w.routine_id = :routine AND t.person_id = :person
                  AND EXISTS (SELECT 1 FROM program_people p WHERE p.program_id = w.program_id AND p.person_id = :person)
                """ + ORDER, Map.of("workout", workoutId, "routine", routineId, "person", personId))).getOrDefault(workoutId, List.of());
    }

    private static Map<Long, List<ProgramStepTarget>> byWorkout(List<Row> rows) {
        Map<Long, Map<Long, List<Row>>> steps = new LinkedHashMap<>();
        for (Row row : rows) {
            steps.computeIfAbsent(row.workoutId(), id -> new LinkedHashMap<>())
                    .computeIfAbsent(row.stepId(), id -> new ArrayList<>()).add(row);
        }
        Map<Long, List<ProgramStepTarget>> out = new HashMap<>();
        steps.forEach((workoutId, byStep) -> out.put(workoutId, byStep.entrySet().stream()
                .map(step -> ProgramStepTarget.of(step.getKey(), step.getValue().getFirst().setCount(),
                        step.getValue().stream().map(Row::values).toList()))
                .toList()));
        return out;
    }

    /**
     * This person's numbers at these workouts become exactly {@code sent}, by workout id; a workout it doesn't
     * name keeps what it has. Then whatever is left over anywhere in the program from a step its routine no
     * longer has, or a routine swapped out, goes.
     *
     * @param steps the step ids each workout's routine has; anything else sent is skipped, as for targets
     */
    public void write(Long personId, Long programId, Map<Long, List<ProgramStepTarget>> sent, Map<Long, Set<Long>> steps) {
        for (String table : List.of("program_workout_targets", "program_workout_plan")) {
            jdbc.update("""
                    DELETE t FROM %s t JOIN program_workouts w ON w.id = t.program_workout_id
                    WHERE w.program_id = :program AND NOT EXISTS (
                        SELECT 1 FROM routine_exercises s WHERE s.id = t.routine_step_id AND s.routine_id = w.routine_id)
                    """.formatted(table), Map.of("program", programId));
        }
        if (sent.isEmpty()) {
            return;
        }
        Map<Place, Row> held = new HashMap<>();
        for (Row row : read(SELECT + "WHERE w.program_id = :program AND t.person_id = :person" + ORDER,
                Map.of("program", programId, "person", personId))) {
            if (sent.containsKey(row.workoutId())) {
                held.put(row.place(), row);
            }
        }
        Map<Place, Row> wanted = wanted(personId, sent, steps);
        if (wanted.size() > ROWS_MAX) {
            throw new IllegalArgumentException("That's more sets than one program can hold.");
        }
        List<Row> changed = new ArrayList<>();
        List<Row> added = new ArrayList<>();
        wanted.forEach((place, row) -> {
            Row was = held.remove(place);
            if (was == null) {
                added.add(row);
            } else if (!was.values().equals(row.values()) || !Objects.equals(was.setCount(), row.setCount())) {
                changed.add(new Row(was.id(), row.workoutId(), personId, row.stepId(), row.position(), row.setCount(), row.values()));
            }
        });
        batch("DELETE FROM program_workout_targets WHERE id = :id", List.copyOf(held.values()));
        batch("""
                UPDATE program_workout_targets SET set_count = :setCount, target_weight = :weight, target_reps = :reps,
                    target_reps_max = :repsMax, target_unit = :unit WHERE id = :id
                """, changed);
        batch("""
                INSERT INTO program_workout_targets (program_workout_id, person_id, routine_step_id, position, set_count,
                    target_weight, target_reps, target_reps_max, target_unit)
                VALUES (:workout, :person, :step, :position, :setCount, :weight, :reps, :repsMax, :unit)
                """, added);
    }

    private static Map<Place, Row> wanted(Long personId, Map<Long, List<ProgramStepTarget>> sent, Map<Long, Set<Long>> steps) {
        Map<Place, Row> wanted = new LinkedHashMap<>();
        sent.forEach((workoutId, targets) -> {
            for (ProgramStepTarget target : targets) {
                List<TargetValues> sets = target.everySet();
                boolean empty = target.setCount() == null && sets.stream().allMatch(TargetValues::isEmpty);
                if (empty || !steps.getOrDefault(workoutId, Set.of()).contains(target.stepId())) {
                    continue;
                }
                for (int i = 0; i < sets.size(); i++) {
                    Row row = new Row(null, workoutId, personId, target.stepId(), i + 1, i == 0 ? target.setCount() : null, sets.get(i));
                    wanted.putIfAbsent(row.place(), row);
                }
            }
        });
        return wanted;
    }

    /** One step's numbers become another's, weight left out: {@link RoutineTargets#carryToReplacements}. */
    void carry(Long personId, Long routineId, Long fromStep, Long toStep, boolean repsCarry) {
        Map<String, Object> at = Map.of("person", personId, "routine", routineId, "from", fromStep, "to", toStep);
        for (String table : List.of("program_workout_targets", "program_workout_plan")) {
            boolean own = table.equals("program_workout_targets");
            String theirs = own ? " AND t.person_id = :person" : "";
            if (!repsCarry) {
                // What is left is how many sets, which the first row holds.
                jdbc.update("DELETE t" + stepRows(table, ":from") + theirs + " AND t.position > 1", at);
            }
            jdbc.update("UPDATE t SET routine_step_id = :to" + (own ? ", target_weight = NULL, target_unit = NULL" : "")
                    + (repsCarry ? "" : ", target_reps = NULL, target_reps_max = NULL") + stepRows(table, ":from") + theirs, at);
            jdbc.update("DELETE t" + stepRows(table, ":to") + theirs + """
                     AND NOT EXISTS (SELECT 1 FROM %s o WHERE o.program_workout_id = t.program_workout_id
                        AND o.routine_step_id = t.routine_step_id %s
                        AND (o.set_count IS NOT NULL OR o.target_reps IS NOT NULL OR o.target_reps_max IS NOT NULL))
                    """.formatted(table, own ? "AND o.person_id = t.person_id" : ""), at);
        }
    }

    /**
     * A program's workouts hold its own copy of a routine now, so what everybody aims for in each of them, and what
     * the plan asks for, belong to the copy's steps. Before the next save writes them: it drops what names no step.
     */
    void moveSteps(Long programId, Map<Long, Long> steps) {
        for (String table : List.of("program_workout_targets", "program_workout_plan")) {
            steps.forEach((from, to) -> jdbc.update("UPDATE t SET routine_step_id = :to FROM program_workouts w JOIN " + table
                    + " t ON t.program_workout_id = w.id WHERE w.program_id = :program AND t.routine_step_id = :from",
                    Map.of("program", programId, "from", from, "to", to)));
        }
    }

    /**
     * Whoever added this program has copies made from the routines that were in it. They are now copies of the
     * program's own: nothing has changed for them, and the next change is still offered.
     */
    void moveCopies(Long programId, Routine from, Routine to, Map<Long, Long> steps) {
        String theirs = " FROM programs p JOIN routines r ON r.program_id = p.id";
        for (Map.Entry<Long, Long> step : steps.entrySet()) {
            jdbc.update("UPDATE s SET source_step_id = :to" + theirs + " JOIN routine_exercises s ON s.routine_id = r.id"
                            + " WHERE p.source_program_id = :program AND r.source_routine_id = :routine AND s.source_step_id = :from",
                    Map.of("program", programId, "routine", from.getId(), "from", step.getKey(), "to", step.getValue()));
        }
        jdbc.update("UPDATE r SET source_routine_id = :to, update_dismissed_version = NULL,"
                        + " source_version = CASE WHEN r.source_version >= :version THEN :now ELSE :now - 1 END" + theirs
                        + " WHERE p.source_program_id = :program AND r.source_routine_id = :routine AND r.source_version IS NOT NULL",
                Map.of("program", programId, "routine", from.getId(), "to", to.getId(), "version", from.getVersion(), "now", to.getVersion()));
    }

    private static String stepRows(String table, String step) {
        return " FROM program_workouts w JOIN " + table + " t ON t.program_workout_id = w.id"
                + " WHERE w.routine_id = :routine AND t.routine_step_id = " + step;
    }

    /** Before a person goes: nothing else would delete theirs (V223). */
    public void deleteFor(Long personId) {
        jdbc.update("DELETE FROM program_workout_targets WHERE person_id = :person", Map.of("person", personId));
    }

    private List<Row> read(String sql, Map<String, ?> params) {
        return jdbc.query(sql, params, (rs, i) -> new Row(rs.getLong("id"), rs.getLong("program_workout_id"),
                rs.getLong("person_id"), rs.getLong("routine_step_id"), rs.getInt("position"),
                rs.getObject("set_count", Integer.class),
                new TargetValues(rs.getBigDecimal("target_weight"), rs.getObject("target_reps", Integer.class),
                        rs.getObject("target_reps_max", Integer.class), rs.getString("target_unit"))));
    }

    // Typed, because a null without a type makes the driver ask the server what the column is.
    @SuppressWarnings("unchecked")
    private void batch(String sql, List<Row> rows) {
        if (rows.isEmpty()) {
            return;
        }
        jdbc.batchUpdate(sql, rows.stream().map(row -> {
            Map<String, Object> values = new HashMap<>();
            values.put("id", row.id());
            values.put("workout", row.workoutId());
            values.put("person", row.personId());
            values.put("step", row.stepId());
            values.put("position", row.position());
            values.put("setCount", new SqlParameterValue(Types.INTEGER, row.setCount()));
            values.put("weight", new SqlParameterValue(Types.DECIMAL, 2, row.values().weight()));
            values.put("reps", new SqlParameterValue(Types.INTEGER, row.values().reps()));
            values.put("repsMax", new SqlParameterValue(Types.INTEGER, row.values().repsMax()));
            values.put("unit", new SqlParameterValue(Types.NVARCHAR, row.values().unit()));
            return values;
        }).toArray(Map[]::new));
    }
}
