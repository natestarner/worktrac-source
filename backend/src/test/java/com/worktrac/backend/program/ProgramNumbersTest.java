package com.worktrac.backend.program;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

/**
 * What a program's weeks say beside their routines (V221 to V223): a name and a note, and a person's own numbers
 * for one workout, with rep ranges. And that a save from an app that knows none of them loses none.
 *
 * <p>Nate has a routine of two exercises, and Sam in the same household.
 */
@AutoConfigureMockMvc
class ProgramNumbersTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ProgramNumbersTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long nate;
    private long sam;
    private List<Long> exercises;
    private long upper;
    private long bench;
    private long row;

    @BeforeEach
    void setUp() throws Exception {
        String email = "numbers-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registered.get("token").asText();
        nate = registered.get("person").get("id").asLong();
        sam = send(HttpMethod.POST, "/api/people", Map.of("name", "Sam")).get("id").asLong();
        testSupport("/api/auth/test/billing-plan", "email", email, "plan", "PLUS");
        exercises = new ArrayList<>();
        send(HttpMethod.GET, "/api/exercises", null).forEach(e -> exercises.add(e.get("id").asLong()));
        JsonNode made = send(HttpMethod.POST, routines(nate), upper(target("135", 8, null, 3), target("95", 10, null, 3)));
        upper = made.get("id").asLong();
        bench = made.get("exercises").get(0).get("id").asLong();
        row = made.get("exercises").get(1).get("id").asLong();
    }

    // ── Rep ranges ──────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a rep range is kept, survives an app that doesn't know it, and goes when the reps under it change")
    void repRange() throws Exception {
        JsonNode saved = save(target("135", 6, 8, 4), target("95", 10, null, 3));
        assertThat(range(saved, 0)).isEqualTo("6-8");
        assertThat(range(saved, 1)).isEqualTo("10-null");

        // An app from before ranges says nothing of the top: a rename keeps it, and so does a new weight.
        assertThat(range(save(old("135", 6, 4), old("95", 10, 3)), 0)).isEqualTo("6-8");
        assertThat(range(save(old("140", 6, 4), old("95", 10, 3)), 0)).isEqualTo("6-8");
        // New reps typed there are the target.
        assertThat(range(save(old("140", 5, 4), old("95", 10, 3)), 0)).isEqualTo("5-null");

        // A weight moved by itself (a suggestion taken, or a review's) keeps it, for one and for each round.
        save(target("140", 6, 8, 4), target("95", 10, null, 3));
        send(HttpMethod.PUT, routines(nate) + "/" + upper + "/steps/" + bench + "/target", Map.of("exerciseId", exercises.get(0),
                "from", Map.of("weight", 140, "reps", 6, "unit", "lb"), "to", Map.of("weight", 145, "reps", 6, "unit", "lb")));
        JsonNode raised = send(HttpMethod.GET, routines(nate), null).get(0);
        assertThat(raised.get("exercises").get(0).get("targetWeight").asInt()).isEqualTo(145);
        assertThat(range(raised, 0)).isEqualTo("6-8");

        // A range that isn't one is one number.
        assertThat(range(save(target("140", 8, 8, 4), target("95", 10, 0, 3)), 0)).isEqualTo("8-null");
    }

    @Test
    @DisplayName("each set can have a range of its own, and a run keeps the ranges it aimed for")
    void repRangePerSet() throws Exception {
        Map<String, Object> first = target("135", 6, 8, 2);
        first.put("targetSets", List.of(target("135", 6, 8, null), target("115", 10, 12, null)));
        JsonNode saved = save(first, target(null, 10, null, 3));
        assertThat(texts(saved.get("exercises").get(0).get("targetSets"), "targetRepsMax")).containsExactly("8", "12");

        assertThat(aimedFor(run(null), bench)).containsExactly("135.00 x 6-8", "115.00 x 10-12");
    }

    // ── Week names ──────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a week's name and note are kept, follow it when a week before it goes, and survive an older app")
    void weekNames() throws Exception {
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(workout(1, null), workout(2, null), workout(3, null)),
                List.of(week(1, "Build", null), week(3, " Easy week ", "Leave two reps in the tank."), week(9, "Nowhere", null))));
        assertThat(weeks(made)).containsExactly("1 Build null", "3 Easy week Leave two reps in the tank.");
        assertThat(made.get("version").asInt()).isEqualTo(1);

        // Week 2 taken out: the app sends the weeks as they stand on its screen.
        JsonNode shorter = send(HttpMethod.PUT, program(nate, made), program(List.of(workout(1, null), workout(3, null)),
                List.of(week(1, "Build", null), week(3, "Easy week", null))));
        assertThat(weeks(shorter)).containsExactly("1 Build null", "2 Easy week null");
        assertThat(shorter.get("version").asInt()).isEqualTo(2);

        // An app that doesn't know names says nothing of them.
        assertThat(weeks(send(HttpMethod.PUT, program(nate, made), program(List.of(workout(1, null), workout(2, null)), null))))
                .containsExactly("1 Build null", "2 Easy week null");
        assertThat(weeks(send(HttpMethod.PUT, program(nate, made), program(List.of(workout(1, null)), List.of())))).isEmpty();

        send(HttpMethod.DELETE, program(nate, made), null);
        assertThat(count("SELECT COUNT(*) FROM program_weeks WHERE program_id = ?", made)).isZero();
    }

    // ── Numbers for one week ────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("the same routine has its own numbers in one week and the routine's in another")
    void ownNumbers() throws Exception {
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(workout(1, null),
                workout(2, List.of(at(bench, target("145", 4, 6, 5)), at(row, target("95", 10, null, 3)))),
                // Not a step of this routine, and nothing planned: neither is kept.
                workout(3, List.of(at(999_999L, target("50", 5, null, 5)), at(row, target(null, null, null, 0))))), null));

        JsonNode listed = send(HttpMethod.GET, routines(nate), null).get(0);
        inside(made);
        assertThat(made.get("workouts").get(0).get("targets").isNull()).isTrue();
        assertThat(made.get("workouts").get(2).get("targets").isNull()).isTrue();
        assertThat(numbers(made, 1)).containsExactly("5 sets 145.0 x 4-6", "3 sets 95.0 x 10-null");
        // The routine itself is as it was, and the one on the Routines list as well.
        assertThat(own(made).get("exercises").get(0).get("targetWeight").asInt()).isEqualTo(135);
        assertThat(listed.get("exercises").get(0).get("targetWeight").asInt()).isEqualTo(135);

        // Said nothing of, they stay, and go with their workout to another week; said empty, they go.
        long second = made.get("workouts").get(1).get("id").asLong();
        Map<String, Object> moved = workout(1, null);
        moved.put("id", second);
        assertThat(numbers(send(HttpMethod.PUT, program(nate, made), program(List.of(moved), null)), 0)).hasSize(2);
        Map<String, Object> cleared = workout(1, List.of());
        cleared.put("id", second);
        assertThat(send(HttpMethod.PUT, program(nate, made), program(List.of(cleared), null))
                .get("workouts").get(0).get("targets").isNull()).isTrue();
        assertThat(plannedRows(made)).isEmpty();
    }

    @Test
    @DisplayName("each set can differ, and a changed number changes its row in place")
    void differentSets() throws Exception {
        Map<String, Object> ladder = target("135", 8, null, 2);
        ladder.put("targetSets", List.of(target("135", 8, null, null), target("155", 6, null, null)));
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(workout(1, List.of(at(bench, ladder)))), null));
        assertThat(texts(made.get("workouts").get(0).get("targets").get(0).get("targetSets"), "targetReps")).containsExactly("8", "6");
        inside(made);
        List<Long> ids = plannedRows(made);

        Map<String, Object> same = workout(1, List.of(at(bench, target("140", 8, null, 3))));
        same.put("id", made.get("workouts").get(0).get("id").asLong());
        assertThat(numbers(send(HttpMethod.PUT, program(nate, made), program(List.of(same), null)), 0)).containsExactly("3 sets 140.0 x 8-null");
        assertThat(plannedRows(made)).containsExactly(ids.getFirst());
    }

    @Test
    @DisplayName("somebody else doing it is shown the plan's sets and reps, never the weight, and has their own apart")
    void anotherPerson() throws Exception {
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(workout(1, List.of(at(bench, target("145", 4, 6, 5))))), null));
        inside(made);
        send(HttpMethod.POST, program(nate, made) + "/start", Map.of("personIds", List.of(nate, sam)));

        JsonNode theirs = send(HttpMethod.GET, programs(sam), null).get(0);
        assertThat(theirs.get("workouts").get(0).get("targets").isNull()).isTrue();
        assertThat(theirs.get("workouts").get(0).get("plan").toString())
                .isEqualTo("[{\"stepId\":" + bench + ",\"setCount\":5,\"sets\":[{\"reps\":4,\"repsMax\":6}]}]");
        // The plan's, never what they aimed for: Sam's own target in the routine stands.
        long workout = made.get("workouts").get(0).get("id").asLong();
        send(HttpMethod.PUT, "/api/people/" + sam + "/routines/" + upper + "/targets", Map.of("targets", List.of(at(bench, target("45", 12, null, 2)))));
        assertThat(aimedFor(run(sam, workout), bench)).containsExactly("45.00 x 12-null");

        Map<String, Object> own = workout(1, List.of(at(bench, target("65", 8, null, 3))));
        own.put("id", theirs.get("workouts").get(0).get("id").asLong());
        assertThat(numbers(send(HttpMethod.PUT, program(sam, made), program(List.of(own), null)), 0)).containsExactly("3 sets 65.0 x 8-null");
        JsonNode natesNow = send(HttpMethod.GET, programs(nate), null).get(0);
        assertThat(numbers(natesNow, 0)).containsExactly("5 sets 145.0 x 4-6");
        // Sam isn't the one planning it.
        assertThat(natesNow.get("workouts").get(0).get("plan").get(0).get("setCount").asInt()).isEqualTo(5);

        send(HttpMethod.DELETE, "/api/people/" + sam, null);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM program_workout_targets WHERE person_id = ?", Integer.class, sam)).isZero();
    }

    @Test
    @DisplayName("the program's copy has what each person aims for in the routine, and the listed one can change without it")
    void everybodysNumbers() throws Exception {
        Map<String, Object> family = new LinkedHashMap<>(upper(target("135", 8, null, 3), target("95", 10, null, 3)));
        family.put("family", true);
        send(HttpMethod.PUT, routines(nate) + "/" + upper, family);
        send(HttpMethod.PUT, "/api/people/" + sam + "/routines/" + upper + "/targets",
                Map.of("targets", List.of(at(bench, target("45", 12, null, 2)))));
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(workout(1, null)), null));
        send(HttpMethod.PUT, "/api/people/" + sam + "/routines/" + upper + "/targets",
                Map.of("targets", List.of(at(bench, target("50", 12, null, 2)))));
        inside(made);
        send(HttpMethod.POST, program(nate, made) + "/start", Map.of("personIds", List.of(nate, sam)));

        long workout = made.get("workouts").get(0).get("id").asLong();
        assertThat(aimedFor(run(sam, workout), bench)).containsExactly("45.00 x 12-null");
        assertThat(aimedFor(run(nate, workout), bench)).containsExactly("135.00 x 8-null");
    }

    @Test
    @DisplayName("a run started from the week keeps the week's numbers, and one started on its own the routine's")
    void keptForTheRun() throws Exception {
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(workout(1, List.of(at(bench, target("145", 4, 6, 5))))), null));
        inside(made);
        long workout = made.get("workouts").get(0).get("id").asLong();
        send(HttpMethod.POST, program(nate, made) + "/start", Map.of("personIds", List.of(nate)));

        String fromProgram = run(workout);
        assertThat(aimedFor(fromProgram, bench)).containsExactly("145.00 x 4-6");
        assertThat(aimedFor(fromProgram, row)).containsExactly("95.00 x 10-null"); // the week says nothing of it
        assertThat(aimedFor(run(null), bench)).containsExactly("135.00 x 8-null");
        assertThat(aimedFor(run(999_999L), bench)).containsExactly("135.00 x 8-null");
    }

    @Test
    @DisplayName("an exercise put in another's place keeps each week's sets and reps, for everyone doing it, and no weight")
    void replaced() throws Exception {
        Map<String, Object> ladder = target("135", 8, 10, 2);
        ladder.put("targetSets", List.of(target("135", 8, 10, null), target("155", 6, null, null)));
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(
                workout(1, List.of(at(bench, ladder), at(row, target("95", 8, null, 3)))),
                workout(2, List.of(at(bench, target("95", 5, null, 2)))),
                workout(3, List.of(at(bench, target("150", null, null, null))))), null));
        inside(made);
        send(HttpMethod.POST, program(nate, made) + "/start", Map.of("personIds", List.of(nate, sam)));

        long incline = replace(bench, another("="));
        JsonNode now = send(HttpMethod.GET, programs(nate), null).get(0);
        assertThat(numbers(now, 0)).containsExactly("2 sets null x 8-10", "3 sets 95.0 x 8-null");
        assertThat(texts(now.get("workouts").get(0).get("targets").get(0).get("targetSets"), "targetReps")).containsExactly("8", "6");
        assertThat(numbers(now, 1)).containsExactly("2 sets null x 5-null");
        assertThat(now.get("workouts").get(1).get("targets").get(0).get("stepId").asLong()).isEqualTo(incline);
        // Only a weight, for the exercise that is gone.
        assertThat(now.get("workouts").get(2).get("targets").isNull()).isTrue();
        // The easy week is still the easy week for Sam.
        assertThat(send(HttpMethod.GET, programs(sam), null).get(0).get("workouts").get(1).get("plan").toString())
                .isEqualTo("[{\"stepId\":" + incline + ",\"setCount\":2,\"sets\":[{\"reps\":5,\"repsMax\":null}]}]");

        // Counted in something else, reps or seconds: how many sets is what's left.
        replace(incline, another("<>"));
        JsonNode held = send(HttpMethod.GET, programs(nate), null).get(0);
        assertThat(numbers(held, 0)).containsExactly("2 sets null x null-null", "3 sets 95.0 x 8-null");
        assertThat(numbers(held, 1)).containsExactly("2 sets null x null-null");
    }

    /** One of Huddle's exercises that counts as the routine's first does ("="), or doesn't ("<>"). */
    private long another(String sameKind) {
        return jdbc.queryForObject("SELECT TOP (1) o.id FROM exercises o JOIN exercises e ON e.id = ? AND o.tracking_type " + sameKind
                + " e.tracking_type WHERE o.account_id IS NULL AND o.id NOT IN (e.id, ?) ORDER BY o.id",
                Long.class, exercises.get(0), exercises.get(1));
    }

    /** The builder's Replace on the first exercise. Answers the new step's id. */
    private long replace(long stepId, long exerciseId) throws Exception {
        Map<String, Object> first = target(null, 8, null, 3);
        first.put("exerciseId", exerciseId);
        first.put("replacesStepId", stepId);
        Map<String, Object> second = target("95", 10, null, 3);
        second.put("exerciseId", exercises.get(1));
        second.put("id", row);
        return send(HttpMethod.PUT, routines(nate) + "/" + upper,
                Map.of("name", "Upper", "routineType", "standard", "exercises", List.of(first, second)))
                .get("exercises").get(0).get("id").asLong();
    }

    @Test
    @DisplayName("numbers for a routine swapped out, or a step taken out of it, are gone")
    void leftOver() throws Exception {
        JsonNode made = send(HttpMethod.POST, programs(nate), program(List.of(
                workout(1, List.of(at(bench, target("145", 4, 6, 5)), at(row, target("95", 8, null, 3))))), null));
        JsonNode other = send(HttpMethod.POST, routines(nate), upper(target("100", 5, null, 3), target("50", 5, null, 3)));

        Map<String, Object> swapped = workout(1, null);
        swapped.put("id", made.get("workouts").get(0).get("id").asLong());
        swapped.put("routineId", other.get("id").asLong());
        assertThat(send(HttpMethod.PUT, program(nate, made), program(List.of(swapped), null))
                .get("workouts").get(0).get("targets").isNull()).isTrue();
        assertThat(plannedRows(made)).isEmpty();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    /** The program's own copy of the routine its first workout is. */
    private JsonNode own(JsonNode made) throws Exception {
        JsonNode id = made.get("workouts").get(0).get("routineId");
        return StreamSupport.stream(send(HttpMethod.GET, routines(nate) + "?programs=true", null).spliterator(), false)
                .filter(routine -> routine.get("id").equals(id)).findFirst().orElseThrow();
    }

    /** From here on the routine and its steps are the program's own copy, as an app sees them after the save. */
    private void inside(JsonNode made) throws Exception {
        JsonNode copy = own(made);
        upper = copy.get("id").asLong();
        bench = copy.get("exercises").get(0).get("id").asLong();
        row = copy.get("exercises").get(1).get("id").asLong();
    }

    private int count(String sql, JsonNode program) {
        return jdbc.queryForObject(sql, Integer.class, program.get("id").asLong());
    }

    private List<Long> plannedRows(JsonNode program) {
        return jdbc.queryForList("SELECT t.id FROM program_workout_targets t JOIN program_workouts w "
                + "ON w.id = t.program_workout_id WHERE w.program_id = ? ORDER BY t.id", Long.class, program.get("id").asLong());
    }

    private static String routines(long personId) {
        return "/api/people/" + personId + "/routines";
    }

    private static String programs(long personId) {
        return "/api/people/" + personId + "/programs";
    }

    private static String program(long personId, JsonNode made) {
        return programs(personId) + "/" + made.get("id").asLong();
    }

    private static Map<String, Object> program(List<Map<String, Object>> workouts, List<Map<String, Object>> weeks) {
        Map<String, Object> request = new LinkedHashMap<>(Map.of("name", "Plan", "timesAround", 1, "workouts", workouts));
        request.put("weeks", weeks);
        return request;
    }

    private Map<String, Object> workout(int week, List<Map<String, Object>> targets) {
        Map<String, Object> workout = new LinkedHashMap<>(Map.of("week", week, "routineId", upper));
        workout.put("targets", targets);
        return workout;
    }

    private static Map<String, Object> week(int week, String name, String note) {
        Map<String, Object> text = new LinkedHashMap<>(Map.of("week", week, "name", name));
        text.put("note", note);
        return text;
    }

    private static Map<String, Object> at(long stepId, Map<String, Object> target) {
        target.put("stepId", stepId);
        return target;
    }

    /** What this build sends: the top of a range is always said, 0 for none. */
    private static Map<String, Object> target(String weight, Integer reps, Integer repsMax, Integer sets) {
        Map<String, Object> target = old(weight, reps, sets);
        target.put("targetRepsMax", repsMax == null ? 0 : repsMax);
        return target;
    }

    private static Map<String, Object> old(String weight, Integer reps, Integer sets) {
        Map<String, Object> target = new LinkedHashMap<>();
        target.put("targetWeight", weight == null ? null : Double.valueOf(weight));
        target.put("targetReps", reps);
        target.put("targetUnit", weight == null ? null : "lb");
        if (sets != null) {
            target.put("targetSetCount", sets);
        }
        return target;
    }

    @SafeVarargs
    private Map<String, Object> upper(Map<String, Object>... targets) {
        List<Map<String, Object>> steps = new ArrayList<>();
        for (int i = 0; i < targets.length; i++) {
            Map<String, Object> step = new LinkedHashMap<>(targets[i]);
            step.put("exerciseId", exercises.get(i));
            steps.add(step);
        }
        return Map.of("name", "Upper", "routineType", "standard", "exercises", steps);
    }

    @SafeVarargs
    private JsonNode save(Map<String, Object>... targets) throws Exception {
        return send(HttpMethod.PUT, routines(nate) + "/" + upper, upper(targets));
    }

    private String run(Long programWorkoutId) throws Exception {
        return run(nate, programWorkoutId);
    }

    private String run(long person, Long programWorkoutId) throws Exception {
        String key = UUID.randomUUID().toString();
        Map<String, Object> run = new LinkedHashMap<>(Map.of("key", key, "routineId", upper, "routineName", "Upper"));
        run.put("programWorkoutId", programWorkoutId);
        send(HttpMethod.POST, "/api/people/" + person + "/sessions/live/start", Map.of("routineRun", run));
        return key;
    }

    private List<String> aimedFor(String key, long stepId) {
        return jdbc.query("SELECT t.* FROM routine_run_targets t JOIN routine_runs r ON r.id = t.routine_run_id "
                + "WHERE r.client_key = ? AND t.routine_step_id = ? ORDER BY t.position", (rs, i) ->
                rs.getBigDecimal("target_weight") + " x " + rs.getObject("target_reps") + "-" + rs.getObject("target_reps_max"),
                key, stepId);
    }

    private static String range(JsonNode routine, int step) {
        JsonNode target = routine.get("exercises").get(step);
        return target.get("targetReps").asText() + "-" + target.get("targetRepsMax").asText();
    }

    private static List<String> numbers(JsonNode program, int workout) {
        List<String> out = new ArrayList<>();
        program.get("workouts").get(workout).get("targets").forEach(t -> out.add(t.get("targetSetCount").asText() + " sets "
                + (t.get("targetWeight").isNull() ? "null" : t.get("targetWeight").asDouble()) + " x "
                + t.get("targetReps").asText() + "-" + t.get("targetRepsMax").asText()));
        return out;
    }

    private static List<String> weeks(JsonNode program) {
        List<String> out = new ArrayList<>();
        program.get("weeks").forEach(w -> out.add(w.get("week").asText() + " " + w.get("name").asText() + " " + w.get("note").asText()));
        return out;
    }

    private static List<String> texts(JsonNode array, String field) {
        List<String> out = new ArrayList<>();
        array.forEach(n -> out.add(n.get(field).asText()));
        return out;
    }

    private void testSupport(String path, String... params) throws Exception {
        MockHttpServletRequestBuilder call = post(path).header("X-E2E-Test-Key", TEST_KEY);
        for (int i = 0; i < params.length; i += 2) {
            call.param(params[i], params[i + 1]);
        }
        assertThat(mockMvc.perform(call).andReturn().getResponse().getStatus()).as(path + Arrays.toString(params)).isEqualTo(204);
    }

    private JsonNode send(HttpMethod method, String path, Object body) throws Exception {
        MockHttpServletRequestBuilder call = request(method, path).header("Authorization", "Bearer " + token);
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        var response = mockMvc.perform(call).andReturn().getResponse();
        assertThat(response.getStatus()).as(method + " " + path + ": " + response.getContentAsString()).isBetween(200, 204);
        return response.getContentAsString().isEmpty() ? null : objectMapper.readTree(response.getContentAsString());
    }
}
