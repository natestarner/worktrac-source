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
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Distance on a cardio set (V177, V178), from the request to every place that reads it back. The rule
// that matters most: a set is never refused, and never loses its distance to an app that doesn't know it
// has one. Both are durable writes, so a 4xx here would throw a real workout away.
@AutoConfigureMockMvc
class SetDistanceFlowTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, SetDistanceFlowTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private SubscriptionRepository subscriptionRepository;
    @Autowired private TestCodeCache testCodeCache;
    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Map<String, JsonNode> catalog = new HashMap<>();
    private String token;
    private long personId;

    @BeforeEach
    void setUp() throws Exception {
        JsonNode registration = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "distance-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Nate");
        token = registration.get("token").asText();
        personId = registration.get("person").get("id").asLong();
        // Importing is a Plus feature, and two of these tests import.
        BillingTestSupport.makePlus(subscriptionRepository, registration.get("account").get("id").asLong());
        read("/api/exercises").forEach(e -> catalog.put(e.get("name").asText(), e));
    }

    @Test
    void theLibrarysCardioSaysHowItsPaceIsRead() {
        assertThat(style("Run")).isEqualTo("pace");
        assertThat(style("Treadmill Walk")).isEqualTo("pace");
        assertThat(style("Bike Ride")).isEqualTo("speed");
        assertThat(style("Rowing Machine")).isEqualTo("split");
        assertThat(catalog.get("Stair Climber").get("distanceStyle").isNull()).isTrue();
        assertThat(catalog.get("Plank").get("distanceStyle").isNull()).isTrue();
        assertThat(catalog.values().stream().filter(e -> !e.get("distanceStyle").isNull())).hasSize(14);
        // What an installed app reads: still a timed exercise.
        assertThat(catalog.get("Run").get("trackingType").asText()).isEqualTo("duration");
    }

    @Test
    void aRunKeepsItsDistanceEverywhereItIsReadBack() throws Exception {
        JsonNode set = log(run(2190, 4.1, "mi")).get("set");
        assertDistance(set, 4.1, "mi");

        JsonNode inHistory = read("/api/people/" + personId + "/history").get(0).get("entries").get(0).get("sets").get(0);
        assertDistance(inHistory, 4.1, "mi");

        JsonNode summary = read("/api/people/" + personId + "/exercises/" + id("Run") + "/summary");
        assertDistance(summary.get("lastSession").get("sets").get(0), 4.1, "mi");
        assertDistance(summary.get("longestDistance"), 4.1, "mi");
        assertThat(summary.get("bestPace").get("durationSeconds").asInt()).isEqualTo(2190);
    }

    // Queued in pounds, sent after the household moved to kilos: 95 lb was saved as 95 kg.
    @Test
    void aSetIsSavedInTheUnitItWasTypedIn() throws Exception {
        String[][] saidAndSaved = {{"kg", "kg"}, {"lb", "lb"}, {null, "lb"}, {"stone", "lb"}};
        for (String[] unit : saidAndSaved) {
            Map<String, Object> lift = new LinkedHashMap<>(Map.of("exerciseId", id("Barbell Bench Press"), "weight", 95, "reps", 5));
            if (unit[0] != null) {
                lift.put("unit", unit[0]);
            }
            JsonNode set = log(lift).get("set");
            assertThat(set.get("unit").asText()).as("said %s", unit[0]).isEqualTo(unit[1]);
            assertThat(set.get("weight").asDouble()).isEqualTo(95);
        }
    }

    @Test
    void theTwoRecordsCompareMilesAndKilometersFairly() throws Exception {
        log(run(1800, 5, "km"));
        log(run(1700, 3.2, "mi"));    // 5.15 km, so the longest, and the fastest
        log(run(70, 0.25, "mi"));     // a sprint: too short to hold Best pace
        JsonNode row = read("/api/people/" + personId + "/prs").get(0);
        assertDistance(row.get("measures").get("longestDistance"), 3.2, "mi");
        assertDistance(row.get("measures").get("bestPace"), 3.2, "mi");
        assertThat(row.get("distanceUnit").asText()).isEqualTo("mi");
        // The record a timed exercise always had is untouched.
        assertThat(row.get("best").get("durationSeconds").asInt()).isEqualTo(1800);
    }

    @Test
    void cardioWithNoDistanceHasNeitherRecord() throws Exception {
        assertThat(log(run(1200, null, null)).get("set").get("distance").isNull()).isTrue();
        JsonNode row = read("/api/people/" + personId + "/prs").get(0);
        assertThat(row.get("measures").get("longestDistance").isNull()).isTrue();
        assertThat(row.get("measures").get("bestPace").isNull()).isTrue();
        assertThat(row.get("distanceUnit").isNull()).isTrue();
    }

    @Test
    void aDistanceThatCannotBeStoredIsDroppedAndTheSetIsKept() throws Exception {
        for (Object[] bad : new Object[][]{{-1, "mi"}, {0, "mi"}, {5, "furlong"}, {5, null}, {1_000_000, "mi"}}) {
            JsonNode set = log(run(600, (Number) bad[0], (String) bad[1])).get("set");
            assertThat(set.get("durationSeconds").asInt()).isEqualTo(600);
            assertThat(set.get("distance").isNull()).as("%s %s", bad[0], bad[1]).isTrue();
        }
        // On a lift it is nothing to do with the set at all.
        Map<String, Object> lift = new LinkedHashMap<>(Map.of("exerciseId", id("Barbell Bench Press"), "weight", 135, "reps", 5,
                "distance", 4, "distanceUnit", "mi"));
        assertThat(log(lift).get("set").get("distance").isNull()).isTrue();
    }

    @Test
    void anEditFromAnAppThatPredatesDistanceKeepsIt() throws Exception {
        long set = log(run(2190, 4.1, "mi")).get("set").get("id").asLong();
        assertDistance(edit(set, Map.of("weight", 0, "reps", 0, "durationSeconds", 2200)), 4.1, "mi");
        // Nor does a distance it can't read clear the one it has.
        assertDistance(edit(set, Map.of("weight", 0, "reps", 0, "durationSeconds", 2200, "distance", 9, "distanceUnit", "leagues")),
                4.1, "mi");
    }

    @Test
    void anEditCanChangeADistanceAndZeroTakesItOff() throws Exception {
        long set = log(run(2190, 4.1, "mi")).get("set").get("id").asLong();
        assertDistance(edit(set, Map.of("weight", 0, "reps", 0, "durationSeconds", 2190, "distance", 6.6, "distanceUnit", "km")),
                6.6, "km");
        JsonNode cleared = edit(set, Map.of("weight", 0, "reps", 0, "durationSeconds", 2190, "distance", 0));
        assertThat(cleared.get("distance").isNull()).isTrue();
        assertThat(cleared.get("distanceUnit").isNull()).isTrue();
    }

    @Test
    void anExportCarriesItAndAnImportBringsItBackOnce() throws Exception {
        log(run(2190, 4.1, "mi"));
        log(run(480, null, null));
        String csv = csv(personId);
        assertThat(csv.split("\n")[0].trim()).endsWith(",Session End,Distance,Distance Unit,Warm-up,Time Zone");
        assertThat(csv.split("\n")[1].trim()).endsWith(",4.10,mi,,");
        assertThat(csv.split("\n")[2].trim()).endsWith(",,,,");

        long other = objectMapper.readTree(send(post("/api/people"), Map.of("name", "Sam"))).get("id").asLong();
        assertThat(importInto(other, csv).get("setCount").asInt()).isEqualTo(2);
        // The workout was still going, so its end is the one cell that differs.
        assertThat(csv(other).split("\n")[1].trim()).endsWith(",4.10,mi,,");

        // A file from before the last four columns names the same sets.
        String older = csv.lines().map(l -> l.trim().replaceAll(",[^,]*,[^,]*,[^,]*,[^,]*$", "")).reduce((a, b) -> a + "\n" + b).orElseThrow();
        assertThat(older.split("\n")[0]).endsWith(",Session End");
        assertThat(importInto(other, older).get("setCount").asInt()).isZero();
        assertDistance(read("/api/people/" + other + "/history").get(0).get("entries").get(0).get("sets").get(0), 4.1, "mi");
    }

    @Test
    void aSpreadsheetsDistanceNeedsNoUnitAndNeverCostsTheRow() throws Exception {
        JsonNode result = importInto(personId, """
                Exercise,Date,Duration (sec),Distance
                Run,2026-01-05,1800,3.1
                Run,2026-01-06,1800,far
                """);
        assertThat(result.get("setCount").asInt()).isEqualTo(2);
        assertThat(result.toString()).contains("distances are read in miles");
        JsonNode history = read("/api/people/" + personId + "/history");
        assertThat(history.get(0).get("entries").get(0).get("sets").get(0).get("distance").isNull()).isTrue();
        assertDistance(history.get(1).get("entries").get(0).get("sets").get(0), 3.1, "mi");
    }

    // ── helpers ────────────────────────────────────────────────────────────────────────────────

    private static void assertDistance(JsonNode node, double distance, String unit) {
        assertThat(node.get("distance").asDouble()).isEqualTo(distance);
        assertThat(node.get("distanceUnit").asText()).isEqualTo(unit);
    }

    private String style(String name) {
        return catalog.get(name).get("distanceStyle").asText();
    }

    private long id(String name) {
        return catalog.get(name).get("id").asLong();
    }

    private Map<String, Object> run(int seconds, Number distance, String unit) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("exerciseId", id("Run"));
        body.put("weight", 0);
        body.put("reps", 0);
        body.put("durationSeconds", seconds);
        body.put("distance", distance);
        body.put("distanceUnit", unit);
        return body;
    }

    private JsonNode log(Map<String, Object> body) throws Exception {
        return objectMapper.readTree(send(post("/api/people/" + personId + "/live-sets"), body));
    }

    private JsonNode edit(long setId, Map<String, Object> body) throws Exception {
        return objectMapper.readTree(send(patch("/api/sets/" + setId), body));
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
