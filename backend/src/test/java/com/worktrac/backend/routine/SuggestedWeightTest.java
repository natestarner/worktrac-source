package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.membership.AccountAccessService;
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

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Suggested weights (V197): the target a tap on Log moves, and who sees suggestions at all. What is
 * suggested, and when, is worked out on the phone (utils/suggestedTarget.js).
 */
@AutoConfigureMockMvc
class SuggestedWeightTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, SuggestedWeightTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private AccountAccessService accountAccessService;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String ownerEmail;
    private String ownerToken;
    private String memberToken;
    private long nate;
    private long sam;
    private long routineId;
    private long stepId;
    private long exerciseId;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerEmail = "suggest-owner-" + suffix + "@example.com";
        String memberEmail = "suggest-member-" + suffix + "@example.com";
        ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate").get("token").asText();
        nate = people(ownerToken).get(0).get("id").asLong();
        sam = json(send(post("/api/people"), ownerToken, Map.of("name", "Sam"))).get("id").asLong();
        plan("PLUS");
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                .param("ownerEmail", ownerEmail).param("personName", "Sam")
                .param("memberEmail", memberEmail).param("password", "password123")).andExpect(status().isNoContent());
        memberToken = json(send(post("/api/auth/login"), null, Map.of("email", memberEmail, "password", "password123")))
                .get("token").asText();
        exerciseId = json(mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + ownerToken)))
                .get(0).get("id").asLong();
        JsonNode routine = json(send(post(routines(nate)), ownerToken, Map.of("name", "Push", "exercises",
                List.of(Map.of("exerciseId", exerciseId, "targetWeight", 160, "targetReps", 10, "targetUnit", "lb",
                        "targetSetCount", 3)))).andExpect(status().isOk()));
        routineId = routine.get("id").asLong();
        stepId = routine.get("exercises").get(0).get("id").asLong();
    }

    private ResultActions send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,
                               String token, Object body) throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        return mockMvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body)));
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private JsonNode people(String token) throws Exception {
        return json(mockMvc.perform(get("/api/people").header("Authorization", "Bearer " + token)).andExpect(status().isOk()));
    }

    private boolean suggests(String token, long personId) throws Exception {
        for (JsonNode person : people(token)) {
            if (person.get("id").asLong() == personId) {
                return person.get("suggestWeights").asBoolean();
            }
        }
        throw new AssertionError("No person " + personId);
    }

    private void plan(String plan) throws Exception {
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                .param("email", ownerEmail).param("plan", plan)).andExpect(status().isNoContent());
        accountAccessService.invalidateAccount(
                jdbc.queryForObject("SELECT account_id FROM people WHERE id = ?", Long.class, nate));
    }

    private static String routines(long personId) {
        return "/api/people/" + personId + "/routines";
    }

    private static Map<String, Object> target(double weight, int reps) {
        return Map.of("weight", weight, "reps", reps, "unit", "lb");
    }

    private ResultActions raise(String token, long personId, long step, Map<String, Object> from, Map<String, Object> to)
            throws Exception {
        return send(put(routines(personId) + "/" + routineId + "/steps/" + step + "/target"), token,
                Map.of("exerciseId", exerciseId, "from", from, "to", to));
    }

    private JsonNode step(String token, long personId) throws Exception {
        for (JsonNode routine : json(mockMvc.perform(get(routines(personId)).header("Authorization", "Bearer " + token)))) {
            if (routine.get("id").asLong() == routineId) {
                return routine.get("exercises").get(0);
            }
        }
        throw new AssertionError("No routine " + routineId);
    }

    private void assertTarget(double weight, int reps) throws Exception {
        JsonNode step = step(ownerToken, nate);
        assertThat(step.get("targetWeight").asDouble()).isEqualTo(weight);
        assertThat(step.get("targetReps").asInt()).isEqualTo(reps);
        assertThat(step.get("targetSetCount").asInt()).isEqualTo(3);
    }

    @Test
    @DisplayName("the tap moves the target and keeps its sets, a replay changes nothing, and Undo puts it back")
    void raisesAndUndoes() throws Exception {
        raise(ownerToken, nate, stepId, target(160, 10), target(162.5, 10)).andExpect(status().isNoContent());
        assertTarget(162.5, 10);
        raise(ownerToken, nate, stepId, target(160, 10), target(162.5, 10)).andExpect(status().isNoContent());
        assertTarget(162.5, 10);
        raise(ownerToken, nate, stepId, target(162.5, 10), target(160, 10)).andExpect(status().isNoContent());
        assertTarget(160, 10);
        raise(ownerToken, nate, stepId, target(160, 10), target(160, 11)).andExpect(status().isNoContent());
        assertTarget(160, 11);
    }

    @Test
    @DisplayName("a target changed since the tap is left alone, and so is a step that has gone")
    void leavesANewerTargetAlone() throws Exception {
        send(put(routines(nate) + "/" + routineId + "/targets"), ownerToken, Map.of("targets", List.of(Map.of(
                "stepId", stepId, "targetWeight", 140, "targetReps", 10, "targetUnit", "lb")))).andExpect(status().isOk());
        raise(ownerToken, nate, stepId, target(160, 10), target(162.5, 10)).andExpect(status().isNoContent());
        assertTarget(140, 10);
        raise(ownerToken, nate, stepId + 999_999, target(160, 10), target(162.5, 10)).andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("a family member can't move somebody else's target, and gets none of their own from trying")
    void onlyTheirOwn() throws Exception {
        raise(memberToken, nate, stepId, target(160, 10), target(162.5, 10)).andExpect(status().isForbidden());
        assertTarget(160, 10);
        send(put(routines(nate) + "/" + routineId), ownerToken, Map.of("name", "Push", "family", true, "exercises",
                List.of(Map.of("id", stepId, "exerciseId", exerciseId, "targetWeight", 160, "targetReps", 10, "targetUnit", "lb"))))
                .andExpect(status().isOk());
        raise(memberToken, sam, stepId, target(160, 10), target(162.5, 10)).andExpect(status().isNoContent());
        assertThat(step(memberToken, sam).get("ownTarget").asBoolean()).isFalse();
        assertTarget(160, 10);
    }

    @Test
    @DisplayName("a weight that isn't one is refused")
    void refusesNonsense() throws Exception {
        raise(ownerToken, nate, stepId, target(160, 10), target(-5, 10)).andExpect(status().isBadRequest());
        raise(ownerToken, nate, stepId, target(160, 10), target(162.5, 0)).andExpect(status().isBadRequest());
        assertTarget(160, 10);
    }

    private static Map<String, Object> weight(Object... each) {
        return Map.of("weight", each[0], "unit", "lb", "sets",
                Arrays.stream(each).map(w -> Map.of("targetWeight", w, "targetUnit", "lb")).toList());
    }

    private long bareStep() throws Exception {
        JsonNode routine = json(send(post(routines(nate)), ownerToken, Map.of("name", "Follow along", "exercises",
                List.of(Map.of("exerciseId", exerciseId)))).andExpect(status().isOk()));
        routineId = routine.get("id").asLong();
        return routine.get("exercises").get(0).get("id").asLong();
    }

    @Test
    @DisplayName("a weight kept for next time makes a target where there was none, with no reps, and once")
    void keepsAFirstWeight() throws Exception {
        long bare = bareStep();
        raise(ownerToken, nate, bare, Map.of(), Map.of("weight", 25, "unit", "lb")).andExpect(status().isNoContent());
        assertThat(step(ownerToken, nate).get("targetWeight").asDouble()).isEqualTo(25);
        assertThat(step(ownerToken, nate).get("targetReps").isNull()).isTrue();
        raise(ownerToken, nate, bare, Map.of(), Map.of("weight", 30, "unit", "lb")).andExpect(status().isNoContent());
        assertThat(step(ownerToken, nate).get("targetWeight").asDouble()).isEqualTo(25);
    }

    @Test
    @DisplayName("weights that differed are kept for each round, and one weight again replaces them all")
    void keepsAWeightForEachRound() throws Exception {
        long bare = bareStep();
        raise(ownerToken, nate, bare, Map.of(), weight(20, 25, 25)).andExpect(status().isNoContent());
        assertThat(step(ownerToken, nate).get("targetSets").findValuesAsText("targetWeight"))
                .extracting(Double::valueOf).containsExactly(20.0, 25.0, 25.0);
        // Not what it holds any more: left alone.
        raise(ownerToken, nate, bare, weight(20, 25, 30), Map.of("weight", 30, "unit", "lb")).andExpect(status().isNoContent());
        raise(ownerToken, nate, bare, Map.of("weight", 20, "unit", "lb"), Map.of("weight", 30, "unit", "lb"))
                .andExpect(status().isNoContent());
        assertThat(step(ownerToken, nate).get("targetWeight").asDouble()).isEqualTo(20);

        raise(ownerToken, nate, bare, weight(20, 25, 25), Map.of("weight", 20, "unit", "lb")).andExpect(status().isNoContent());
        JsonNode step = step(ownerToken, nate);
        assertThat(step.get("targetWeight").asDouble()).isEqualTo(20);
        assertThat(step.get("targetSets").isNull()).isTrue();
    }

    @Test
    @DisplayName("nothing is kept for an exercise that was only done there once")
    void keepsNothingForAOneOff() throws Exception {
        long other = json(mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + ownerToken)))
                .get(1).get("id").asLong();
        String path = routines(nate) + "/" + routineId + "/steps/" + stepId + "/target";
        Map<String, Object> kept = Map.of("exerciseId", other, "from", Map.of(), "to", Map.of("weight", 25, "unit", "lb"));
        send(put(path), ownerToken, kept).andExpect(status().isNoContent());
        assertThat(step(ownerToken, nate).get("alternativeTargets")).isEmpty();
        assertTarget(160, 10);
    }

    @Test
    @DisplayName("suggestions are on for a household, and each person can turn their own off")
    void onForAHousehold() throws Exception {
        assertThat(suggests(ownerToken, nate)).isTrue();
        assertThat(suggests(ownerToken, sam)).isTrue();
        String path = "/api/people/" + sam + "/suggested-weights";
        assertThat(json(send(put(path), memberToken, Map.of("enabled", false)).andExpect(status().isOk()))
                .get("suggestWeights").asBoolean()).isFalse();
        assertThat(suggests(ownerToken, sam)).isFalse();
        assertThat(suggests(ownerToken, nate)).isTrue();
    }

    @Test
    @DisplayName("a trainer's client sees none until the trainer turns them on")
    void offForClientsUntilTheTrainerSaysSo() throws Exception {
        plan("PRO");
        assertThat(suggests(ownerToken, nate)).isTrue();
        assertThat(suggests(ownerToken, sam)).isFalse();
        String path = "/api/people/" + sam + "/suggested-weights";
        send(put(path), memberToken, Map.of("enabled", true)).andExpect(status().isForbidden());
        assertThat(suggests(memberToken, sam)).isFalse();
        send(put(path), ownerToken, Map.of("enabled", true)).andExpect(status().isOk());
        assertThat(suggests(memberToken, sam)).isTrue();
    }
}
