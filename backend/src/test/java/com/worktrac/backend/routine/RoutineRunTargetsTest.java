package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * What a start keeps of the person's targets (V181), and what keeping it costs: every row as it was
 * planned, once however often the start is sent, and in one trip however many sets are planned
 * ({@link RoutineRunTargetWriter}).
 */
@AutoConfigureMockMvc
class RoutineRunTargetsTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineRunTargetsTest.class);
        // Off by default: without it every count below is 0 and the test passes against anything.
        registry.add("spring.jpa.properties.hibernate.generate_statistics", () -> "true");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long nate;
    private List<Long> exercises;

    @BeforeEach
    void setUp() throws Exception {
        token = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "targets-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Nate").get("token").asText();
        nate = send(get("/api/auth/me"), null).get("people").get(0).get("id").asLong();
        exercises = new ArrayList<>();
        for (JsonNode exercise : send(get("/api/exercises"), null)) {
            exercises.add(exercise.get("id").asLong());
        }
    }

    @Test
    @DisplayName("every kind of target is kept exactly: different sets, one target, reps alone, none")
    void keptAsPlanned() throws Exception {
        JsonNode routine = create(
                step(0, 2, List.of(set("45.5", 12), set("55", 10))),
                step(1, 3, List.of(set("20", 8))),
                step(2, null, List.of(set(null, 15))),
                step(3, null, List.of()));
        String key = UUID.randomUUID().toString();
        start(routine, key);

        assertThat(kept(key)).containsExactly(
                stepId(routine, 0) + " 1 of 2: 45.50 lb x 12",
                stepId(routine, 0) + " 2 of 2: 55.00 lb x 10",
                stepId(routine, 1) + " 1 of 3: 20.00 lb x 8",
                stepId(routine, 2) + " 1 of null: null null x 15");
    }

    @Test
    @DisplayName("a start sent again, also while the first is still being saved, keeps one copy")
    void keptOnceHoweverOftenItIsSent() throws Exception {
        JsonNode routine = create(step(0, 4, sets(4)), step(1, 4, sets(4)));
        String expected = UUID.randomUUID().toString();
        start(routine, expected);

        String key = UUID.randomUUID().toString();
        try (ExecutorService phones = Executors.newFixedThreadPool(4)) {
            Callable<Integer> copy = () -> mockMvc.perform(authorized(startRequest(), runBody(routine, key)))
                    .andReturn().getResponse().getStatus();
            for (Future<Integer> answer : phones.invokeAll(List.of(copy, copy, copy, copy))) {
                // A copy that loses the race may be told to try again, and the outbox does.
                assertThat(answer.get()).isIn(200, 503);
            }
        }
        start(routine, key);

        assertThat(kept(key)).hasSize(8).isEqualTo(kept(expected));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_runs WHERE client_key = ?", Integer.class, key))
                .isEqualTo(1);
    }

    @Test
    @DisplayName("a start costs the same number of statements however many sets are planned")
    void oneTripHoweverManySets() throws Exception {
        JsonNode few = create(step(0, 2, sets(2)), step(1, 2, sets(2)));
        JsonNode many = create(step(0, 10, sets(10)), step(1, 10, sets(10)));
        // The first start also saves the routine's plan (V185).
        start(few, UUID.randomUUID().toString());
        start(many, UUID.randomUUID().toString());

        long forFew = statementsForAStart(few);
        long forMany = statementsForAStart(many);
        assertThat(forFew).isPositive();
        assertThat(forMany).as("statements for 20 planned sets, against 4").isEqualTo(forFew);
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private long statementsForAStart(JsonNode routine) throws Exception {
        String key = UUID.randomUUID().toString();
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        start(routine, key);
        long count = statistics.getPrepareStatementCount();
        assertThat(kept(key)).isNotEmpty();
        return count;
    }

    private MockHttpServletRequestBuilder startRequest() {
        return post("/api/people/" + nate + "/sessions/live/start");
    }

    private void start(JsonNode routine, String key) throws Exception {
        send(startRequest(), runBody(routine, key));
    }

    private static Map<String, Object> runBody(JsonNode routine, String key) {
        return Map.of("routineRun", Map.of("key", key, "routineId", routine.get("id").asLong(), "routineName", "Day"));
    }

    private MockHttpServletRequestBuilder authorized(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + token);
        return body == null ? request
                : request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
    }

    private JsonNode send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        var response = mockMvc.perform(authorized(request, body)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
        return objectMapper.readTree(response.getContentAsString());
    }

    @SafeVarargs
    private JsonNode create(Map<String, Object>... steps) throws Exception {
        return send(post("/api/people/" + nate + "/routines"), Map.of("name", "Day", "routineType", "standard",
                "exercises", List.of(steps)));
    }

    // The first set is the step's own target; `targetSets` says each one where they differ.
    private Map<String, Object> step(int exercise, Integer count, List<Map<String, Object>> sets) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("exerciseId", exercises.get(exercise));
        if (!sets.isEmpty()) {
            row.putAll(sets.get(0));
        }
        row.put("targetSets", sets.size() > 1 ? sets : List.of());
        row.put("targetSetCount", count == null ? 0 : count);
        return row;
    }

    private static List<Map<String, Object>> sets(int count) {
        List<Map<String, Object>> sets = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            sets.add(set(String.valueOf(50 + 5 * i), 20 - i));
        }
        return sets;
    }

    private static Map<String, Object> set(String weight, int reps) {
        Map<String, Object> set = new LinkedHashMap<>();
        set.put("targetWeight", weight == null ? null : new BigDecimal(weight));
        set.put("targetReps", reps);
        set.put("targetUnit", weight == null ? null : "lb");
        return set;
    }

    private static long stepId(JsonNode routine, int index) {
        return routine.get("exercises").get(index).get("id").asLong();
    }

    private List<String> kept(String key) {
        return jdbc.query("SELECT t.* FROM routine_run_targets t JOIN routine_runs r ON r.id = t.routine_run_id "
                + "WHERE r.client_key = ? ORDER BY t.routine_step_id, t.position", (rs, i) ->
                rs.getLong("routine_step_id") + " " + rs.getInt("position") + " of " + rs.getObject("set_count") + ": "
                        + rs.getBigDecimal("target_weight") + " " + rs.getString("target_unit") + " x "
                        + rs.getObject("target_reps"), key);
    }
}
