package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.BillingTestSupport;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Marking a logged set as a warm-up (V195), from the edit to every place that reads the set back. Two rules
// matter most: an app or a Watch that has never heard of warm-ups can still correct a marked set without
// unmarking it, and a warm-up is a workout but never a set, a record or part of a total.
@AutoConfigureMockMvc
class WarmupFlowTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, WarmupFlowTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private SubscriptionRepository subscriptionRepository;
    @Autowired private TestCodeCache testCodeCache;
    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Map<String, Long> catalog = new HashMap<>();
    private String token;
    private long personId;

    @BeforeEach
    void setUp() throws Exception {
        JsonNode registration = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "warmup-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Nate");
        token = registration.get("token").asText();
        personId = registration.get("person").get("id").asLong();
        BillingTestSupport.makePlus(subscriptionRepository, registration.get("account").get("id").asLong());
        read("/api/exercises").forEach(e -> catalog.put(e.get("name").asText(), e.get("id").asLong()));
    }

    @Test
    void aSetIsNotAWarmUpUntilItIsMarkedAndCanBeUnmarked() throws Exception {
        long set = log(BENCH, 95, 10);
        assertThat(warmupInHistory()).isFalse();

        assertThat(edit(set, 95, 10, true).get("warmup").asBoolean()).isTrue();
        assertThat(warmupInHistory()).isTrue();

        assertThat(edit(set, 95, 10, false).get("warmup").asBoolean(false)).isFalse();
        assertThat(warmupInHistory()).isFalse();
    }

    // 2.4 and 2.5 on the phone, and every Watch app so far, send an edit with no `warmup` at all.
    @Test
    void anEditFromAnAppThatPredatesWarmUpsKeepsTheMark() throws Exception {
        long set = log(BENCH, 95, 10);
        edit(set, 95, 10, true);

        JsonNode corrected = edit(set, 100, 8, null);
        assertThat(corrected.get("weight").asInt()).isEqualTo(100);
        assertThat(corrected.get("reps").asInt()).isEqualTo(8);
        assertThat(corrected.get("warmup").asBoolean()).isTrue();
        assertThat(warmupInHistory()).isTrue();
    }

    @Test
    void markingASetTakesItsRecordBackAndUnmarkingReturnsIt() throws Exception {
        long mistake = log(BENCH, 315, 1);
        log(BENCH, 185, 5);
        assertThat(best().get("weight").asInt()).isEqualTo(315);

        edit(mistake, 315, 1, true);
        assertThat(best().get("weight").asInt()).isEqualTo(185);
        JsonNode summary = read("/api/people/" + personId + "/exercises/" + catalog.get(BENCH) + "/summary");
        assertThat(summary.get("lastSession").get("sets")).as("both are still shown").hasSize(2);

        edit(mistake, 315, 1, false);
        assertThat(best().get("weight").asInt()).isEqualTo(315);
    }

    @Test
    void anExerciseThatWasOnlyWarmedUpHoldsNoRecordAndIsStillAWorkout() throws Exception {
        edit(log(BENCH, 45, 10), 45, 10, true);
        assertThat(read("/api/people/" + personId + "/prs")).isEmpty();
        assertThat(read("/api/people/" + personId + "/history")).hasSize(1);
    }

    // The next set logged after a warm-up is judged against the sets that count.
    @Test
    void aWarmUpIsNotTheRecordTheNextSetHasToBeat() throws Exception {
        edit(log(BENCH, 225, 5), 225, 5, true);
        log(BENCH, 185, 5);
        JsonNode next = objectMapper.readTree(send(post("/api/people/" + personId + "/live-sets"), body(BENCH, 190, 5)));
        assertThat(next.get("isPR").asBoolean()).isTrue();
    }

    @Test
    void anExportCarriesTheMarkAndAnImportBringsItBackOnce() throws Exception {
        edit(log(BENCH, 95, 10), 95, 10, true);
        log(BENCH, 185, 5);
        String csv = csv(personId);
        String[] lines = csv.split("\n");
        assertThat(lines[0].trim()).endsWith(",Warm-up,Time Zone");
        assertThat(lines[1].trim()).endsWith(",Yes,");
        assertThat(lines[2].trim()).endsWith(",");

        long other = objectMapper.readTree(send(post("/api/people"), Map.of("name", "Sam"))).get("id").asLong();
        assertThat(importInto(other, csv).get("setCount").asInt()).isEqualTo(2);
        assertThat(csv(other).split("\n")[1].trim()).endsWith(",Yes,");

        // A file from before the last two columns names the same sets, and doesn't unmark them.
        String older = csv.lines().map(l -> l.trim().replaceAll(",[^,]*,[^,]*$", "")).reduce((a, b) -> a + "\n" + b).orElseThrow();
        assertThat(importInto(other, older).get("setCount").asInt()).isZero();
        assertThat(csv(other).split("\n")[1].trim()).endsWith(",Yes,");
    }

    // Nate, 2026-12-28: whatever is logged in a routine's warm-up is a warm-up. The Watch and an app from before
    // this say only which step it was, so the server reads it off that.
    @Test
    void aSetLoggedInARoutinesWarmUpIsAWarmUpAndNoOtherSetIs() throws Exception {
        JsonNode routine = routine();
        long routineId = routine.get("id").asLong();
        long warm = stepId(routine, 0);
        assertThat(isWarmup(logAt(routineId, warm, BENCH, 45, null))).isTrue();
        assertThat(isWarmup(logAt(routineId, stepId(routine, 1), BENCH, 185, null))).isFalse();
        assertThat(isWarmup(logAt(routineId, stepId(routine, 2), ROW, 20, null))).as("the cool-down").isFalse();
        // The step's own numbers stay on the routine's page. What a workout's set count leaves out, it leaves out.
        JsonNode report = read("/api/people/" + personId + "/routines/" + routineId + "/report");
        assertThat(report.get("steps").get(0).get("points").get(0).get("weight").asInt()).isEqualTo(45);
        assertThat(report.get("runs").get(0).get("sets").asInt()).isEqualTo(2);

        // Opened from the exercise list: it may be the real thing.
        assertThat(isWarmup(logAt(routineId, null, BENCH, 190, null))).isFalse();
        assertThat(best().get("weight").asInt()).isEqualTo(190);
    }

    // What the app showed at the tap stands, whatever became of the routine while the set waited to send.
    @Test
    void theAppsOwnWordWinsOverTheStepAndTheMarkStillComesOff() throws Exception {
        JsonNode routine = routine();
        long routineId = routine.get("id").asLong();
        assertThat(isWarmup(logAt(routineId, stepId(routine, 1), BENCH, 45, true))).isTrue();
        assertThat(isWarmup(logAt(routineId, stepId(routine, 0), BENCH, 135, false))).isFalse();

        JsonNode marked = logAt(routineId, stepId(routine, 0), BENCH, 225, null);
        assertThat(edit(marked.get("set").get("id").asLong(), 225, 5, false).get("warmup").asBoolean(false)).isFalse();
        assertThat(best().get("weight").asInt()).isEqualTo(225);
    }

    // ── helpers ────────────────────────────────────────────────────────────────────────────────

    private static final String BENCH = "Barbell Bench Press";
    private static final String ROW = "Barbell Row";

    /** The bench press to warm up with, then for real, and a row to cool down with. */
    private JsonNode routine() throws Exception {
        return objectMapper.readTree(send(post("/api/people/" + personId + "/routines"), Map.of("name", "Push", "exercises", List.of(
                Map.of("exerciseId", catalog.get(BENCH), "section", "warmup"),
                Map.of("exerciseId", catalog.get(BENCH), "section", "main"),
                Map.of("exerciseId", catalog.get(ROW), "section", "cooldown")))));
    }

    private static long stepId(JsonNode routine, int index) {
        return routine.get("exercises").get(index).get("id").asLong();
    }

    private JsonNode logAt(long routineId, Long stepId, String exercise, int weight, Boolean warmup) throws Exception {
        Map<String, Object> run = new HashMap<>(Map.of("key", "run-" + personId, "routineId", routineId, "routineName", "Push"));
        if (stepId != null) run.put("stepId", stepId);
        Map<String, Object> body = new HashMap<>(body(exercise, weight, 5));
        body.put("routineRun", run);
        if (warmup != null) body.put("warmup", warmup);
        return objectMapper.readTree(send(post("/api/people/" + personId + "/live-sets"), body));
    }

    private static boolean isWarmup(JsonNode logged) {
        return logged.get("set").get("warmup").asBoolean(false);
    }

    private Map<String, Object> body(String exercise, int weight, int reps) {
        return Map.of("exerciseId", catalog.get(exercise), "weight", weight, "reps", reps);
    }

    private long log(String exercise, int weight, int reps) throws Exception {
        return objectMapper.readTree(send(post("/api/people/" + personId + "/live-sets"), body(exercise, weight, reps)))
                .get("set").get("id").asLong();
    }

    private JsonNode edit(long setId, int weight, int reps, Boolean warmup) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("weight", weight, "reps", reps));
        if (warmup != null) body.put("warmup", warmup);
        return objectMapper.readTree(send(patch("/api/sets/" + setId), body));
    }

    private JsonNode best() throws Exception {
        return read("/api/people/" + personId + "/prs").get(0).get("best");
    }

    // History names a set by its place, so these read the one set logged.
    private boolean warmupInHistory() throws Exception {
        JsonNode sets = read("/api/people/" + personId + "/history").get(0).get("entries").get(0).get("sets");
        assertThat(sets).hasSize(1);
        return sets.get(0).get("warmup").asBoolean(false);
    }

    private JsonNode importInto(long person, String csv) throws Exception {
        return objectMapper.readTree(send(post("/api/people/" + person + "/import"), Map.of("filename", "f.csv", "csv", csv)));
    }

    private String csv(long person) throws Exception {
        return mockMvc.perform(get("/api/people/" + person + "/export.csv").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private JsonNode read(String path) throws Exception {
        return objectMapper.readTree(mockMvc.perform(get(path).header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private String send(MockHttpServletRequestBuilder request, Map<String, Object> body) throws Exception {
        return mockMvc.perform(request.header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().is2xxSuccessful()).andReturn().getResponse().getContentAsString();
    }
}
