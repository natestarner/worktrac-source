package com.worktrac.backend.routine;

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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * What a routine held when somebody started it (V185 to V187): saved once for every start of an unchanged
 * routine, never rewritten, and never in the way of a set. Through the endpoints a phone uses.
 */
@AutoConfigureMockMvc
class RoutineRunPlanTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineRunPlanTest.class);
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
    private long push;
    private long knee;
    private long squat;
    private long jog;

    @BeforeEach
    void setUp() throws Exception {
        token = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "plan-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Nate").get("token").asText();
        nate = send(get("/api/auth/me"), null).get("people").get(0).get("id").asLong();
        sam = send(post("/api/people"), Map.of("name", "Sam")).get("id").asLong();
        push = exercise("Zorp Push");
        knee = exercise("Zorp Knee");
        squat = exercise("Zorp Squat");
        jog = exercise("Zorp Jog");
    }

    @Test
    @DisplayName("every start of an unchanged routine shares one plan, in the order it plays")
    void oneForAnUnchangedRoutine() throws Exception {
        JsonNode routine = create(false, step(null, push, "main", 40), step(null, squat, "main", null),
                step(null, jog, "warmup", 60));
        String first = startBySet(nate, routine, push);
        String second = startBySet(nate, routine, push);
        String third = startTimed(nate, routine);

        assertThat(planOf(first)).isNotNull().isEqualTo(planOf(second)).isEqualTo(planOf(third));
        // Rounds repeat the workout, not the warm-up; an Until done step has no planned time.
        assertThat(steps(first)).containsExactly("1 jog x1 60s", "2 push x3 40s", "3 squat x3 -");
        assertThat(plans(nate)).isEqualTo(1);
    }

    @Test
    @DisplayName("a changed routine is a new plan, and the runs before it keep theirs")
    void aNewOneWhenItChanges() throws Exception {
        JsonNode routine = create(false, step(null, push, "main", 40), step(null, squat, "main", 30));
        String before = startBySet(nate, routine, push);
        end(before);
        long pushStep = stepId(routine, 0);

        // A new name isn't a new plan: the run keeps its own.
        save(routine, "Renamed", step(pushStep, push, "main", 40), step(stepId(routine, 1), squat, "main", 30));
        String again = startBySet(nate, routine, push);
        assertThat(planOf(again)).isEqualTo(planOf(before));
        end(again);

        save(routine, "Renamed", step(null, jog, "main", 20), step(pushStep, push, "main", 40));
        String after = startBySet(nate, routine, push);
        // A set of the first run that arrives late never moves it.
        log(nate, routine, push, before, null);

        assertThat(planOf(after)).isNotEqualTo(planOf(before));
        assertThat(steps(before)).containsExactly("1 push x3 40s", "2 squat x3 30s");
        assertThat(steps(after)).containsExactly("1 jog x3 20s", "2 push x3 40s");
        assertThat(plans(nate)).isEqualTo(2);
    }

    @Test
    @DisplayName("on a family routine each person has their own, with the exercise they do there")
    void eachPersonsOwn() throws Exception {
        JsonNode routine = create(true, step(null, push, "main", 40), step(null, squat, "main", 40));
        send(put("/api/people/" + sam + "/routines/" + routine.get("id").asLong() + "/steps/" + stepId(routine, 0)
                + "/choice"), Map.of("exerciseId", knee));
        String nates = startTimed(nate, routine);
        String sams = startTimed(sam, routine);

        assertThat(steps(nates)).containsExactly("1 push x3 40s", "2 squat x3 40s");
        assertThat(steps(sams)).containsExactly("1 push x3 40s, does knee", "2 squat x3 40s");

        // Removing Sam takes Sam's record and leaves Nate's.
        send(delete("/api/people/" + sam), null);
        assertThat(plans(sam)).isZero();
        assertThat(plans(nate)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_run_plan_steps s LEFT JOIN routine_run_plans p "
                + "ON p.id = s.plan_id WHERE p.id IS NULL", Integer.class)).isZero();
    }

    @Test
    @DisplayName("a deleted routine keeps its record, and a run of it that arrives later keeps its set")
    void outlivesTheRoutine() throws Exception {
        JsonNode routine = create(false, step(null, push, "main", 40));
        String before = startBySet(nate, routine, push);
        end(before);
        send(delete("/api/people/" + nate + "/routines/" + routine.get("id").asLong()), null);

        assertThat(steps(before)).containsExactly("1 push x3 40s");
        // Done offline, sent after the routine was deleted: unknown, never guessed.
        assertThat(planOf(startBySet(nate, routine, push))).isNull();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private JsonNode send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + token);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        ResultActions done = mockMvc.perform(request).andExpect(status().is2xxSuccessful());
        return objectMapper.readTree(done.andReturn().getResponse().getContentAsString());
    }

    private long exercise(String name) throws Exception {
        return send(post("/api/exercises"), Map.of("name", name, "idempotencyKey", UUID.randomUUID().toString()))
                .get("id").asLong();
    }

    private static Map<String, Object> step(Long id, long exerciseId, String section, Integer seconds) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("exerciseId", exerciseId);
        row.put("section", section);
        row.put("stepMode", seconds == null ? "until_done" : "countdown");
        // Kept on an Until done step, where it is no plan.
        row.put("durationSeconds", seconds == null ? 45 : seconds);
        return row;
    }

    @SafeVarargs
    private JsonNode create(boolean family, Map<String, Object>... steps) throws Exception {
        return send(post("/api/people/" + nate + "/routines"), Map.of("name", "Zorp", "family", family,
                "routineType", "timed", "rounds", 3, "exercises", List.of(steps)));
    }

    @SafeVarargs
    private void save(JsonNode routine, String name, Map<String, Object>... steps) throws Exception {
        send(put("/api/people/" + nate + "/routines/" + routine.get("id").asLong()), Map.of("name", name,
                "routineType", "timed", "rounds", 3, "exercises", List.of(steps)));
    }

    private static long stepId(JsonNode routine, int index) {
        return routine.get("exercises").get(index).get("id").asLong();
    }

    private static Map<String, Object> run(JsonNode routine, String key, Long stepId) {
        Map<String, Object> run = new HashMap<>();
        run.put("key", key);
        run.put("routineId", routine.get("id").asLong());
        run.put("routineName", "Zorp");
        run.put("stepId", stepId);
        return run;
    }

    private void log(long personId, JsonNode routine, long exerciseId, String key, Long stepId) throws Exception {
        send(post("/api/people/" + personId + "/live-sets"), Map.of("exerciseId", exerciseId, "weight", 0, "reps", 10,
                "idempotencyKey", UUID.randomUUID().toString(), "routineRun", run(routine, key, stepId)));
    }

    private String startBySet(long personId, JsonNode routine, long exerciseId) throws Exception {
        String key = UUID.randomUUID().toString();
        log(personId, routine, exerciseId, key, null);
        return key;
    }

    // A routine isn't changed or deleted while somebody is doing it (RoutinesInUse).
    private void end(String key) throws Exception {
        send(put("/api/people/" + nate + "/routine-runs/" + key + "/end"), Map.of());
    }

    private String startTimed(long personId, JsonNode routine) throws Exception {
        String key = UUID.randomUUID().toString();
        send(post("/api/people/" + personId + "/sessions/live/start"), Map.of("routineRun", run(routine, key, null)));
        return key;
    }

    private Long planOf(String key) {
        return jdbc.queryForObject("SELECT plan_id FROM routine_runs WHERE client_key = ?", Long.class, key);
    }

    private int plans(long personId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM routine_run_plans WHERE person_id = ?", Integer.class, personId);
    }

    private List<String> steps(String key) {
        Map<Long, String> names = Map.of(push, "push", knee, "knee", squat, "squat", jog, "jog");
        return jdbc.query("SELECT * FROM routine_run_plan_steps WHERE plan_id = ? ORDER BY position", (rs, i) -> {
            int seconds = rs.getInt("planned_seconds");
            String time = rs.wasNull() ? "-" : seconds + "s";
            long chosen = rs.getLong("chosen_exercise_id");
            String does = rs.wasNull() ? "" : ", does " + names.get(chosen);
            return rs.getInt("position") + " " + names.get(rs.getLong("exercise_id")) + " x" + rs.getInt("rounds")
                    + " " + time + does;
        }, planOf(key));
    }
}
