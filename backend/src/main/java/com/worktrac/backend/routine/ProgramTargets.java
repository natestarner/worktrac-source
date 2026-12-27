package com.worktrac.backend.routine;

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
 * The numbers one workout of a program has of its own ({@code program_workout_targets}, V223), which stand in
 * for the routine's targets there: the one place that reads or writes them. A step with none keeps the
 * routine's ({@link RoutineTargets}).
 *
 * <p>They are a person's, as every target is, and only their own are ever what they aim for: somebody else's
 * numbers never stand in for the targets a person set in the routine. Doing a family program with none of their
 * own at a workout, they are told its sets and reps as first planned, never the weight, to start theirs from.
 *
 * <p>Called inside {@code ProgramService}'s and {@link RoutineRunService}'s transactions, after the person
 * guard has run. Rows go to the database together, for {@link RoutineRunTargetWriter}'s reason.
 */
@Component
public class ProgramTargets {

    /** Every set of every exercise of the longest program anybody will write, and a stop to a mistaken one. */
    static final int ROWS_MAX = 6000;

    private static final String SELECT = """
            SELECT t.id, t.program_workout_id, t.person_id, t.routine_step_id, t.position, t.set_count,
                   t.target_weight, t.target_reps, t.target_reps_max, t.target_unit
            FROM program_workout_targets t
            JOIN program_workouts w ON w.id = t.program_workout_id
            JOIN routine_exercises s ON s.id = t.routine_step_id AND s.routine_id = w.routine_id
            """;
    private static final String ORDER = " ORDER BY t.program_workout_id, t.person_id, s.sort_order, s.id, t.position";

    private final NamedParameterJdbcTemplate jdbc;

    public ProgramTargets(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** @param own whether they are the person's; false for the ones somebody else planned, without weights */
    public record Planned(boolean own, List<ProgramStepTarget> steps) {
    }

    private record Place(Long workoutId, Long stepId, int position) {
    }

    private record Row(Long id, Long workoutId, Long personId, Long stepId, int position, Integer setCount,
                       TargetValues values) {
        Place place() {
            return new Place(workoutId, stepId, position);
        }
    }

    /** By workout, for every workout of these programs that has numbers this person is shown. */
    public Map<Long, Planned> of(Long personId, Collection<Long> programIds) {
        if (programIds.isEmpty()) {
            return Map.of();
        }
        return shownTo(personId, read(SELECT + "WHERE w.program_id IN (:programs)" + ORDER, Map.of("programs", programIds)));
    }

    /**
     * What a run started from this workout aims for, or nothing: an unknown workout, one now holding another
     * routine, a program this person isn't in and numbers that aren't theirs are all simply no numbers.
     */
    List<ProgramStepTarget> forRun(Long personId, Long workoutId, Long routineId) {
        if (workoutId == null) {
            return List.of();
        }
        Planned planned = shownTo(personId, read(SELECT + """
                WHERE t.program_workout_id = :workout AND w.routine_id = :routine
                  AND EXISTS (SELECT 1 FROM program_people p WHERE p.program_id = w.program_id AND p.person_id = :person)
                """ + ORDER, Map.of("workout", workoutId, "routine", routineId, "person", personId))).get(workoutId);
        return planned == null || !planned.own() ? List.of() : planned.steps();
    }

    private Map<Long, Planned> shownTo(Long personId, List<Row> rows) {
        Map<Long, Map<Long, List<Row>>> byWorkout = new LinkedHashMap<>();
        for (Row row : rows) {
            byWorkout.computeIfAbsent(row.workoutId(), id -> new LinkedHashMap<>())
                    .computeIfAbsent(row.personId(), id -> new ArrayList<>()).add(row);
        }
        Map<Long, Planned> out = new HashMap<>();
        byWorkout.forEach((workoutId, byPerson) -> {
            boolean own = byPerson.containsKey(personId);
            // First planned: write() changes rows in place, so whoever planned a workout keeps the lowest ids.
            List<Row> shown = own ? byPerson.get(personId) : byPerson.values().stream()
                    .min((a, b) -> Long.compare(firstId(a), firstId(b))).orElseThrow();
            Map<Long, List<Row>> byStep = new LinkedHashMap<>();
            shown.forEach(row -> byStep.computeIfAbsent(row.stepId(), id -> new ArrayList<>()).add(row));
            out.put(workoutId, new Planned(own, byStep.entrySet().stream()
                    .map(step -> ProgramStepTarget.of(step.getKey(), step.getValue().getFirst().setCount(),
                            step.getValue().stream().map(row -> own ? row.values() : row.values().withoutWeight()).toList()))
                    .toList()));
        });
        return out;
    }

    private static long firstId(List<Row> rows) {
        return rows.stream().mapToLong(Row::id).min().orElseThrow();
    }

    /**
     * This person's numbers at these workouts become exactly {@code sent}, by workout id; a workout it doesn't
     * name keeps what it has. Then whatever is left over anywhere in the program from a step its routine no
     * longer has, or a routine swapped out, goes.
     *
     * @param steps the step ids each workout's routine has; anything else sent is skipped, as for targets
     */
    public void write(Long personId, Long programId, Map<Long, List<ProgramStepTarget>> sent, Map<Long, Set<Long>> steps) {
        jdbc.update("""
                DELETE t FROM program_workout_targets t JOIN program_workouts w ON w.id = t.program_workout_id
                WHERE w.program_id = :program AND NOT EXISTS (
                    SELECT 1 FROM routine_exercises s WHERE s.id = t.routine_step_id AND s.routine_id = w.routine_id)
                """, Map.of("program", programId));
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
