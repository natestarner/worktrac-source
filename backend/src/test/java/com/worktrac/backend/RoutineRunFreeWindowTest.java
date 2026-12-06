package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.billing.BillingPlan;
import com.worktrac.backend.billing.Subscription;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.billing.SubscriptionStatus;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.ExerciseTestSupport;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * A routine's report under the Free-tier window (billing.md). The runs it SHOWS -- their lengths,
 * sets and each step's points -- are the window's, like History; how often and when last the
 * routine was done are the person's whole history, on the report and the Routines list alike,
 * because Routine complete's "1st time" is counted from them (RoutineRunService#report).
 *
 * <p>As in FreeTierHistoryWindowTest, the central case is the round trip: a downgrade and a
 * re-upgrade must return the identical report, with every row still stored.
 */
@AutoConfigureMockMvc
class RoutineRunFreeWindowTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineRunFreeWindowTest.class);
    }

    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private MutableClock clock;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private SubscriptionRepository subscriptionRepository;
    @Autowired private JdbcTemplate jdbcTemplate;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long accountId;
    private long personId;
    private long bench;
    private long routineId;
    private long stepId;

    private static final Instant OLD_RUN = Instant.parse("2026-01-10T10:00:00Z");    // ~156 days before "today"
    private static final Instant RECENT_RUN = Instant.parse("2026-06-01T10:00:00Z"); // ~14 days before
    private static final Instant TODAY = Instant.parse("2026-06-15T12:00:00Z");

    @BeforeEach
    void setUp() throws Exception {
        moveClockTo(OLD_RUN.minus(Duration.ofHours(1)));

        String email = "runs-window-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registered.get("token").asText();
        accountId = registered.get("account").get("id").asLong();
        personId = registered.get("person").get("id").asLong();

        JsonNode exercises = objectMapper.readTree(mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString());
        bench = ExerciseTestSupport.exerciseIdNamed(exercises, ExerciseTestSupport.LOADED_LIFT);

        JsonNode routine = objectMapper.readTree(mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Push",
                                "exercises", List.of(Map.of("exerciseId", bench))))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        routineId = routine.get("id").asLong();
        stepId = routine.get("exercises").get(0).get("id").asLong();
    }

    // ── helpers ──────────────────────────────────────────────────────────────────────────────

    // Absolute, like FreeTierHistoryWindowTest: each live set is logged at the server's own "now",
    // never with a past clientLoggedAt, so no workout is auto-closed behind the test's back.
    private void moveClockTo(Instant at) {
        clock.advance(Duration.between(clock.instant(), at));
    }

    // One run of the routine: two sets at `start` + 5 and + 10 minutes, ended at + 30.
    private void doRun(Instant start, int weight) throws Exception {
        String key = UUID.randomUUID().toString();
        Map<String, Object> run = new HashMap<>();
        run.put("key", key);
        run.put("routineId", routineId);
        run.put("routineName", "Push");
        run.put("startedAt", start.toString());
        run.put("stepId", stepId);
        for (int minutes : new int[] {5, 10}) {
            moveClockTo(start.plus(Duration.ofMinutes(minutes)));
            Map<String, Object> body = new HashMap<>();
            body.put("exerciseId", bench);
            body.put("weight", weight);
            body.put("reps", 5);
            body.put("idempotencyKey", UUID.randomUUID().toString());
            body.put("clientLoggedAt", clock.instant().toString());
            body.put("routineRun", run);
            mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(body)))
                    .andExpect(status().isOk());
        }
        moveClockTo(start.plus(Duration.ofMinutes(30)));
        mockMvc.perform(put("/api/people/" + personId + "/routine-runs/" + key + "/end")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("endedAt", clock.instant().toString()))))
                .andExpect(status().isNoContent());
    }

    // The old run at 225, the recent one at 135, then "today".
    private void seedOldAndRecentRuns() throws Exception {
        doRun(OLD_RUN, 225);
        doRun(RECENT_RUN, 135);
        moveClockTo(TODAY);
    }

    private void setPlus(boolean plus) {
        Subscription subscription = subscriptionRepository.findByAccountId(accountId).orElseThrow();
        subscription.setStatus(plus ? SubscriptionStatus.ACTIVE : SubscriptionStatus.FREE);
        subscription.setPlan(plus ? BillingPlan.PLUS : BillingPlan.FREE);
        subscriptionRepository.save(subscription);
    }

    private JsonNode report() throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/routines/" + routineId + "/report")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private JsonNode listed() throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/routines")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get(0);
    }

    // This person's stored rows: runs, and the sets in them. Counted directly, so a clamp that
    // deleted would fail here even though every report assertion passed.
    private int storedRuns() {
        return jdbcTemplate.queryForObject("SELECT COUNT(*) FROM routine_runs WHERE person_id = ?", Integer.class, personId);
    }

    private int storedRunSets() {
        return jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM workout_sets WHERE person_id = ? AND routine_run_id IS NOT NULL", Integer.class, personId);
    }

    // ── cases ────────────────────────────────────────────────────────────────────────────────

    @Test
    void plusSeesEveryRun() throws Exception {
        seedOldAndRecentRuns();
        setPlus(true);

        JsonNode report = report();
        assertEquals(2, report.get("timesDone").asInt());
        assertEquals(2, report.get("runs").size());
        JsonNode points = report.get("steps").get(0).get("points");
        assertEquals(2, points.size());
        assertEquals(225, points.get(0).get("weight").asInt());
        assertEquals(135, points.get(1).get("weight").asInt());
    }

    @Test
    void freeShowsTheWindowsRunsButCountsTheWholeHistory() throws Exception {
        seedOldAndRecentRuns();
        setPlus(false);

        JsonNode report = report();
        // Shown: the recent run only, its length, its set.
        assertEquals(1, report.get("runs").size());
        assertTrue(report.get("runs").get(0).get("startedAt").asText().startsWith("2026-06-01"));
        assertEquals(30 * 60, report.get("averageSeconds").asLong(), "averaged over the runs shown");
        JsonNode points = report.get("steps").get(0).get("points");
        assertEquals(1, points.size());
        assertEquals(135, points.get(0).get("weight").asInt(), "the January 225 is not shown on Free");

        // Counted: both, so the next run is the 3rd time, not the 2nd.
        assertEquals(2, report.get("timesDone").asInt());
        assertTrue(report.get("lastDoneAt").asText().startsWith("2026-06-01"));
        JsonNode listed = listed();
        assertEquals(2, listed.get("timesDone").asInt());
    }

    @Test
    void aRoutineDoneOnlyBeforeTheWindowStillReadsAsDone() throws Exception {
        seedOldAndRecentRuns();
        setPlus(false);
        moveClockTo(TODAY.plus(Duration.ofDays(120))); // both runs are now outside the window

        JsonNode report = report();
        assertEquals(0, report.get("runs").size());
        assertEquals(0, report.get("steps").get(0).get("points").size());
        assertTrue(report.get("averageSeconds").isNull());
        // Not "Not done yet": it was done twice, and the list says so too.
        assertEquals(2, report.get("timesDone").asInt());
        assertEquals(2, listed().get("timesDone").asInt());
    }

    @Test
    void downgradingAndReUpgradingReturnsTheIdenticalReport() throws Exception {
        seedOldAndRecentRuns();
        int runs = storedRuns();
        int sets = storedRunSets();
        assertEquals(2, runs);
        assertEquals(4, sets);

        setPlus(true);
        JsonNode before = report();

        setPlus(false);
        assertEquals(1, report().get("runs").size());
        // ⚠️ THE ASSERTION THAT MATTERS: the window is a read filter. Nothing was deleted.
        assertEquals(runs, storedRuns());
        assertEquals(sets, storedRunSets());

        setPlus(true);
        assertEquals(before, report(), "Plus again: every run back, unchanged");
        assertEquals(runs, storedRuns());
        assertEquals(sets, storedRunSets());
    }
}
