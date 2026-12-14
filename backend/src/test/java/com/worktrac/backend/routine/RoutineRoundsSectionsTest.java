package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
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
import org.springframework.test.web.servlet.ResultActions;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Rounds, the rest between rounds and Warm-up / Workout / Cool-down sections (V147, the routine
 * builder hand-off): the server keeps sections in order, gates starting to use them on early access,
 * keeps what an older build doesn't send, and copies everything.
 */
@AutoConfigureMockMvc
class RoutineRoundsSectionsTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineRoundsSectionsTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String email;
    private String token;
    private long personId;
    private List<Long> exerciseIds;

    @BeforeEach
    void setUp() throws Exception {
        email = "rounds-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        token = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate")
                .get("token").asText();
        JsonNode me = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer())));
        personId = me.get("people").get(0).get("id").asLong();
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("plan", "PLUS"))
                .andExpect(status().isNoContent());
        JsonNode exercises = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer())));
        exerciseIds = List.of(exercises.get(0).get("id").asLong(), exercises.get(1).get("id").asLong(),
                exercises.get(2).get("id").asLong());
    }

    private String bearer() {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private void earlyAccess(boolean on) throws Exception {
        mockMvc.perform(post("/api/auth/test/early-access").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("feature", "timed_routines")
                        .param("enabled", String.valueOf(on)))
                .andExpect(status().isNoContent());
    }

    private static Map<String, Object> step(Long id, long exerciseId, String section) {
        Map<String, Object> row = new HashMap<>();
        if (id != null) {
            row.put("id", id);
        }
        row.put("exerciseId", exerciseId);
        if (section != null) {
            row.put("section", section);
        }
        return row;
    }

    private static Map<String, Object> body(List<Map<String, Object>> steps, Integer rounds, Integer rest, Boolean untilReady) {
        Map<String, Object> body = new HashMap<>();
        body.put("name", "Circuit");
        body.put("exercises", steps);
        if (rounds != null) {
            body.put("rounds", rounds);
        }
        if (rest != null) {
            body.put("roundRestSeconds", rest);
        }
        if (untilReady != null) {
            body.put("roundRestUntilReady", untilReady);
        }
        return body;
    }

    private ResultActions create(Map<String, Object> body) throws Exception {
        return mockMvc.perform(post("/api/people/" + personId + "/routines").header("Authorization", bearer())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions save(long routineId, Map<String, Object> body) throws Exception {
        return mockMvc.perform(put("/api/people/" + personId + "/routines/" + routineId).header("Authorization", bearer())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body)));
    }

    private static List<String> sections(JsonNode routine) {
        List<String> out = new ArrayList<>();
        routine.get("exercises").forEach(s -> out.add(s.get("section").asText()));
        return out;
    }

    @Test
    void storesRoundsRestAndSectionsInSectionOrder() throws Exception {
        earlyAccess(true);
        // Sent out of order: the server puts warm-up first and cool-down last, keeping order within each.
        JsonNode routine = json(create(body(List.of(
                step(null, exerciseIds.get(0), "main"),
                step(null, exerciseIds.get(1), "cooldown"),
                step(null, exerciseIds.get(2), "warmup")), 3, 60, false)).andExpect(status().isOk()));

        assertThat(routine.get("rounds").asInt()).isEqualTo(3);
        assertThat(routine.get("roundRestSeconds").asInt()).isEqualTo(60);
        assertThat(routine.get("roundRestUntilReady").asBoolean()).isFalse();
        assertThat(sections(routine)).containsExactly("warmup", "main", "cooldown");
        assertThat(routine.get("exercises").get(0).get("exerciseId").asLong()).isEqualTo(exerciseIds.get(2));
    }

    @Test
    void roundsAndSectionsNeedNoSwitchOnceReleasedAndKeepingThemNeverDid() throws Exception {
        // Released in 2.0 (EarlyAccessFeature.TIMED_ROUTINES): every household may start using them.
        create(body(List.of(step(null, exerciseIds.get(0), "main")), 2, null, null)).andExpect(status().isOk());
        create(body(List.of(step(null, exerciseIds.get(0), "warmup")), 1, null, null)).andExpect(status().isOk());
        // A plain routine is unaffected.
        create(body(List.of(step(null, exerciseIds.get(0), "main")), 1, null, null)).andExpect(status().isOk());

        earlyAccess(true);
        JsonNode routine = json(create(body(List.of(step(null, exerciseIds.get(0), "warmup"),
                step(null, exerciseIds.get(1), "main")), 3, null, true)).andExpect(status().isOk()));
        earlyAccess(false);
        long id = routine.get("id").asLong();
        JsonNode saved = json(save(id, body(List.of(
                step(routine.get("exercises").get(0).get("id").asLong(), exerciseIds.get(0), "warmup"),
                step(routine.get("exercises").get(1).get("id").asLong(), exerciseIds.get(1), "main")), 4, null, true))
                .andExpect(status().isOk()));
        assertThat(saved.get("rounds").asInt()).isEqualTo(4);
        assertThat(saved.get("roundRestUntilReady").asBoolean()).isTrue();
    }

    @Test
    void anOlderBuildKeepsRoundsRestAndEachKeptStepsSection() throws Exception {
        earlyAccess(true);
        JsonNode routine = json(create(body(List.of(step(null, exerciseIds.get(0), "warmup"),
                step(null, exerciseIds.get(1), "main")), 3, 45, null)).andExpect(status().isOk()));
        long id = routine.get("id").asLong();

        // No rounds, no rest, no sections: renamed and one step added.
        JsonNode saved = json(save(id, body(List.of(
                step(routine.get("exercises").get(0).get("id").asLong(), exerciseIds.get(0), null),
                step(routine.get("exercises").get(1).get("id").asLong(), exerciseIds.get(1), null),
                step(null, exerciseIds.get(2), null)), null, null, null)).andExpect(status().isOk()));
        assertThat(saved.get("rounds").asInt()).isEqualTo(3);
        assertThat(saved.get("roundRestSeconds").asInt()).isEqualTo(45);
        assertThat(sections(saved)).containsExactly("warmup", "main", "main");
    }

    @Test
    void goingBackToOneRoundKeepsTheRestBetweenRounds() throws Exception {
        earlyAccess(true);
        JsonNode routine = json(create(body(List.of(step(null, exerciseIds.get(0), "main")), 3, 90, false))
                .andExpect(status().isOk()));
        JsonNode saved = json(save(routine.get("id").asLong(), body(List.of(
                step(routine.get("exercises").get(0).get("id").asLong(), exerciseIds.get(0), "main")), 1, 90, false))
                .andExpect(status().isOk()));
        assertThat(saved.get("rounds").asInt()).isEqualTo(1);
        assertThat(saved.get("roundRestSeconds").asInt()).isEqualTo(90);
    }

    @Test
    void aCopyKeepsRoundsRestAndSections() throws Exception {
        earlyAccess(true);
        JsonNode routine = json(create(body(List.of(step(null, exerciseIds.get(0), "warmup"),
                step(null, exerciseIds.get(1), "main"), step(null, exerciseIds.get(2), "cooldown")), 3, 30, false))
                .andExpect(status().isOk()));
        earlyAccess(false);
        JsonNode copies = json(mockMvc.perform(post("/api/people/" + personId + "/routines/" + routine.get("id").asLong() + "/copy")
                        .header("Authorization", bearer()).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(personId)))))
                .andExpect(status().isOk()));
        JsonNode copy = copies.get(0);
        assertThat(copy.get("rounds").asInt()).isEqualTo(3);
        assertThat(copy.get("roundRestSeconds").asInt()).isEqualTo(30);
        assertThat(sections(copy)).containsExactly("warmup", "main", "cooldown");
    }
}
