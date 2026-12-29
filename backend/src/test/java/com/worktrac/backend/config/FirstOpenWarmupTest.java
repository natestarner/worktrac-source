package com.worktrac.backend.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.health.contributor.Status;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// What a new version does before it takes traffic, against a real database: it leaves the app's opening
// nothing to plan, and it writes nothing. When it fails or runs out of time: FirstOpenWarmupLimitTest.
@AutoConfigureMockMvc
class FirstOpenWarmupTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, FirstOpenWarmupTest.class);
        registry.add("app.first-open-warmup.limit", () -> "PT60S");
        // These two run every few seconds, and would be read here as something the warm-up missed or wrote.
        registry.add("app.access.invalidation-poll-interval", () -> "PT1H");
        registry.add("app.outbox.poll-interval", () -> "PT1H");
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private FirstOpenWarmup warmup;

    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long nate;
    private long sam;

    @BeforeEach
    void aFamilyThatTrains() throws Exception {
        waitUntilUp(); // the one this context started, against an empty database
        String email = "warmup-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registered.get("token").asText();
        nate = registered.get("person").get("id").asLong();
        jdbc.update("UPDATE a SET early_access = 'programs' FROM accounts a JOIN people p ON p.account_id = a.id WHERE p.id = ?", nate);
        sam = send(post("/api/people"), Map.of("name", "Sam")).get("id").asLong();
        long exercise = send(get("/api/exercises"), null).get(0).get("id").asLong();
        for (long person : List.of(nate, sam)) {
            send(put("/api/people/" + person + "/body-weight-tracking"), Map.of("enabled", true, "adult", true));
            long routine = send(post("/api/people/" + person + "/routines"), Map.of("name", "Push", "exercises",
                    List.of(Map.of("exerciseId", exercise)))).get("id").asLong();
            long program = send(post("/api/people/" + person + "/programs"), Map.of("name", "Strong Start", "timesAround", 1,
                    "workouts", List.of(Map.of("routineId", routine, "week", 1)))).get("id").asLong();
            send(post("/api/people/" + person + "/programs/" + program + "/start"), Map.of("trainingDays", 0));
            send(post("/api/people/" + person + "/live-sets"), Map.of("exerciseId", exercise, "weight", 100, "reps", 5,
                    "unit", "lb", "idempotencyKey", UUID.randomUUID().toString()));
        }
    }

    // Opens the app the way it opens itself: offlineCacheWarm.js's list, with each History sync the app
    // can send. Whatever the database still has to plan for it, the first family after a release waits for.
    @Test
    void leavesNothingToPlanWhenTheAppOpens() throws Exception {
        jdbc.execute("ALTER DATABASE SCOPED CONFIGURATION CLEAR PROCEDURE_CACHE");
        assertTrue(!plannedWhenTheAppOpens().isEmpty(), "this test can see a statement being planned");

        jdbc.execute("ALTER DATABASE SCOPED CONFIGURATION CLEAR PROCEDURE_CACHE");
        warmup.start();
        waitUntilUp();

        assertEquals(List.of(), plannedWhenTheAppOpens(), "add these reads to FirstOpenWarmup");
    }

    // A forgotten workout is here because closing one is the only thing on this path that could write.
    @Test
    void writesNothing() {
        long before = writes();
        jdbc.update("UPDATE workout_sessions SET last_activity_at = DATEADD(DAY, -2, last_activity_at), "
                + "started_at = DATEADD(DAY, -2, started_at) WHERE person_id = ?", nate);
        long afterOne = writes();
        assertTrue(afterOne > before, "this test can see a write");

        warmup.start();
        waitUntilUp();

        assertEquals(afterOne, writes(), "something was written");
        assertNull(jdbc.queryForObject("SELECT ended_at FROM workout_sessions WHERE person_id = ?", Instant.class, nate),
                "the forgotten workout was closed");
    }

    private List<String> plannedWhenTheAppOpens() throws Exception {
        String from = jdbc.queryForObject("SELECT CONVERT(VARCHAR(33), SYSDATETIME(), 126)", String.class);
        send(get("/api/auth/me"), null);
        for (String path : List.of("people", "exercises", "tags", "gallery", "account/roster")) send(get("/api/" + path), null);
        for (long person : List.of(nate, sam)) {
            for (String path : List.of("sessions/live", "exercises", "routines", "programs", "history-window", "body-weights")) {
                send(get("/api/people/" + person + "/" + path), null);
            }
            JsonNode all = sync(person, Map.of("have", Map.of()));
            Map<String, String> held = new HashMap<>();
            all.get("changed").properties().forEach(month -> held.put(month.getKey(), month.getValue().get("fp").asText()));
            sync(person, Map.of("have", held, "audit", List.of(all.get("months").get(0).asText())));
            held.replaceAll((month, fingerprint) -> "from before the release");
            sync(person, Map.of("have", held));
        }
        return jdbc.queryForList("""
                SELECT DISTINCT LEFT(t.text, 300) FROM sys.dm_exec_query_stats s
                CROSS APPLY sys.dm_exec_sql_text(s.sql_handle) t CROSS APPLY sys.dm_exec_query_plan(s.plan_handle) p
                WHERE p.dbid = DB_ID() AND s.creation_time >= CAST(? AS DATETIME2) AND t.text NOT LIKE '%dm[_]exec%'
                  AND t.text NOT LIKE '%SYSDATETIME%'""", String.class, from);
    }

    private JsonNode sync(long person, Map<String, Object> body) throws Exception {
        return send(post("/api/people/" + person + "/history/sync"), body);
    }

    private JsonNode send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + token);
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        return objectMapper.readTree(mockMvc.perform(request).andExpect(status().is2xxSuccessful())
                .andReturn().getResponse().getContentAsString());
    }

    // Statements that wrote to any table of the app, also those rolled back afterwards.
    private long writes() {
        return jdbc.queryForObject("""
                SELECT ISNULL(SUM(u.user_updates), 0) FROM sys.dm_db_index_usage_stats u
                JOIN sys.tables t ON t.object_id = u.object_id WHERE u.database_id = DB_ID()""", Long.class);
    }

    private void waitUntilUp() {
        long giveUp = System.nanoTime() + 70_000_000_000L;
        while (!Status.UP.equals(warmup.health().getStatus())) {
            assertTrue(System.nanoTime() < giveUp, "the warm-up never let the server take traffic");
            Thread.onSpinWait();
        }
    }
}
