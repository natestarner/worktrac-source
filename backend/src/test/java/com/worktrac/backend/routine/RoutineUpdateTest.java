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

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * "Nate updated this routine" on a copy made with Add: when it shows, what it lists, Update my copy and
 * Keep mine, through the real endpoints. And what the same link unfurls from (the preview endpoints).
 *
 * <p>Nate (owner) and Sam (member of Nate's household, on Plus) share; Fran, another household, adds.
 */
@AutoConfigureMockMvc
class RoutineUpdateTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineUpdateTest.class);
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

    private String suffix;
    private String ownerEmail;
    private String ownerToken;
    private String memberToken;
    private long ownerPersonId;
    private long memberPersonId;
    private String franEmail;
    private String franToken;
    private long franPersonId;
    private long libraryExerciseId;

    @BeforeEach
    void setUp() throws Exception {
        suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerEmail = "share-owner-" + suffix + "@example.com";
        String memberEmail = "share-member-" + suffix + "@example.com";
        ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate")
                .get("token").asText();
        ownerPersonId = me(ownerToken).get("people").get(0).get("id").asLong();
        memberPersonId = json(mockMvc.perform(post("/api/people")
                .header("Authorization", bearer(ownerToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", "Sam")))))
                .get("id").asLong();
        plan(ownerEmail, "PLUS");
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                        .param("ownerEmail", ownerEmail).param("personName", "Sam")
                        .param("memberEmail", memberEmail).param("password", "password123"))
                .andExpect(status().isNoContent());
        memberToken = json(mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", memberEmail, "password", "password123")))))
                .get("token").asText();

        franEmail = "share-fran-" + suffix + "@example.com";
        franToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, franEmail, "Fran")
                .get("token").asText();
        franPersonId = me(franToken).get("people").get(0).get("id").asLong();

        libraryExerciseId = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(ownerToken))))
                .get(0).get("id").asLong();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private JsonNode me(String token) throws Exception {
        return json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(token))));
    }

    private void plan(String email, String plan) throws Exception {
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("plan", plan))
                .andExpect(status().isNoContent());
    }

    private long exercise(String token, String name) throws Exception {
        return json(mockMvc.perform(post("/api/exercises")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", name, "idempotencyKey", UUID.randomUUID().toString())))))
                .get("id").asLong();
    }

    private JsonNode routine(String token, long personId, String name, long... exerciseIds) throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (long id : exerciseIds) {
            rows.add(Map.of("exerciseId", id, "note", "Knees out"));
        }
        return json(mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", rows,
                                "routineType", "timed"))))
                .andExpect(status().isOk()));
    }

    private ResultActions share(String token, long personId, long routineId) throws Exception {
        return mockMvc.perform(post("/api/people/" + personId + "/routines/" + routineId + "/share")
                .header("Authorization", bearer(token)));
    }

    private String shareCode(String token, long personId, long routineId) throws Exception {
        return json(share(token, personId, routineId).andExpect(status().isOk())).get("code").asText();
    }

    private ResultActions open(String code) throws Exception {
        return mockMvc.perform(get("/api/shared/" + code));
    }

    private ResultActions add(String token, String code, long personId) throws Exception {
        return mockMvc.perform(post("/api/shared/" + code + "/add")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("personId", personId))));
    }

    private List<JsonNode> list(String token, long personId) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        json(mockMvc.perform(get("/api/people/" + personId + "/routines").header("Authorization", bearer(token))))
                .forEach(out::add);
        return out;
    }

    // One step as the builder sends it. `id` keeps an existing step.
    private static Map<String, Object> step(Long id, long exerciseId, Integer seconds, Double weight) {
        Map<String, Object> row = new LinkedHashMap<>();
        if (id != null) {
            row.put("id", id);
        }
        row.put("exerciseId", exerciseId);
        row.put("section", "main");
        row.put("stepMode", seconds == null ? "until_done" : "countdown");
        row.put("durationSeconds", seconds);
        if (weight != null) {
            row.put("targetWeight", weight);
            row.put("targetReps", 8);
            row.put("targetUnit", "lb");
        }
        return row;
    }

    private JsonNode save(String token, long personId, long routineId, String name, int rounds,
                          List<Map<String, Object>> steps) throws Exception {
        return json(mockMvc.perform(put("/api/people/" + personId + "/routines/" + routineId)
                        .header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", steps,
                                "routineType", "timed", "rounds", rounds))))
                .andExpect(status().isOk()));
    }

    private static long stepId(JsonNode routine, int index) {
        return routine.get("exercises").get(index).get("id").asLong();
    }

    private String updatePath(long personId, long routineId) {
        return "/api/people/" + personId + "/routines/" + routineId + "/update";
    }

    private JsonNode changes(long routineId) throws Exception {
        return json(mockMvc.perform(get(updatePath(franPersonId, routineId)).header("Authorization", bearer(franToken)))
                .andExpect(status().isOk()));
    }

    private ResultActions answer(String path, String token, int version) throws Exception {
        return mockMvc.perform(post(path).header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + version + "}"));
    }

    private JsonNode franCopy(long routineId) throws Exception {
        return list(franToken, franPersonId).stream().filter(r -> r.get("id").asLong() == routineId)
                .findFirst().orElseThrow();
    }

    private boolean offered(long routineId) throws Exception {
        return franCopy(routineId).get("updateAvailable").asBoolean();
    }

    private long libraryExercise(int index) throws Exception {
        return json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(ownerToken))))
                .get(index).get("id").asLong();
    }

    private static List<String> kinds(JsonNode changes) {
        List<String> out = new ArrayList<>();
        changes.get("steps").forEach(s -> out.add(s.get("kind").asText() + " " + s.get("exerciseName").asText()));
        return out;
    }

    // ── the update ──────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("an update lists what changed, and taking it keeps each kept step, its weights and its id")
    void updateMyCopy() throws Exception {
        long sled = exercise(ownerToken, "Zorp Sled");
        long rope = exercise(ownerToken, "Zorp Rope");
        long carry = exercise(ownerToken, "Zorp Carry");
        long plank = exercise(ownerToken, "Zorp Plank");
        long nateId = routine(ownerToken, ownerPersonId, "Zorp Day", sled, rope, carry).get("id").asLong();
        JsonNode nate = save(ownerToken, ownerPersonId, nateId, "Zorp Day", 1,
                List.of(step(null, sled, 40, 225.0), step(null, rope, 30, null), step(null, carry, null, null)));
        String code = shareCode(ownerToken, ownerPersonId, nateId);
        JsonNode copy = json(add(franToken, code, franPersonId).andExpect(status().isOk())).get("routine");
        long copyId = copy.get("id").asLong();
        assertThat(offered(copyId)).isFalse();

        // Fran's own weight on the sled: a target, not an edit of the routine.
        JsonNode sledStep = copy.get("exercises").get(0);
        mockMvc.perform(put("/api/people/" + franPersonId + "/routines/" + copyId + "/targets")
                        .header("Authorization", bearer(franToken)).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("targets", List.of(Map.of(
                                "stepId", sledStep.get("id").asLong(), "targetWeight", 95, "targetReps", 6,
                                "targetUnit", "lb"))))))
                .andExpect(status().isOk());

        // Nate: carry to the top, sled 0:45, rope out, plank in, three rounds, a new name.
        save(ownerToken, ownerPersonId, nateId, "Zorp Day 2", 3, List.of(step(stepId(nate, 2), carry, null, null),
                step(stepId(nate, 0), sled, 45, 250.0), step(null, plank, 60, 10.0)));
        assertThat(offered(copyId)).isTrue();
        // Nate's own list never offers one, nor does a write's answer.
        assertThat(list(ownerToken, ownerPersonId).get(0).get("updateAvailable").asBoolean()).isFalse();

        JsonNode changes = changes(copyId);
        assertThat(changes.get("sourceName").asText()).isEqualTo("Nate");
        assertThat(changes.get("edited").asBoolean()).isFalse();
        assertThat(kinds(changes)).containsExactly("moved Zorp Carry", "changed Zorp Sled", "added Zorp Plank",
                "removed Zorp Rope");
        JsonNode sledTime = changes.get("steps").get(1).get("details").get(0);
        assertThat(List.of(sledTime.get("field").asText(), sledTime.get("from").asText(), sledTime.get("to").asText()))
                .isEqualTo(List.of("time", "40", "45"));
        List<String> routineFields = new ArrayList<>();
        changes.get("routine").forEach(d -> routineFields.add(d.get("field").asText() + " " + d.get("to").asText()));
        assertThat(routineFields).containsExactly("name Zorp Day 2", "rounds 3");
        // Nate's weights are Nate's: nowhere in what Fran is shown.
        assertThat(changes.toString()).doesNotContain("250", "225");

        int version = changes.get("version").asInt();
        answer(updatePath(franPersonId, copyId), franToken, version).andExpect(status().isOk());
        JsonNode after = franCopy(copyId);
        assertThat(after.get("updateAvailable").asBoolean()).isFalse();
        assertThat(after.get("name").asText()).isEqualTo("Zorp Day 2");
        assertThat(after.get("rounds").asInt()).isEqualTo(3);
        assertThat(after.get("sourceName").asText()).isEqualTo("Nate");
        JsonNode steps = after.get("exercises");
        assertThat(steps).hasSize(3);
        assertThat(steps.get(0).get("exerciseName").asText()).isEqualTo("Zorp Carry");
        assertThat(steps.get(1).get("id").asLong()).isEqualTo(sledStep.get("id").asLong());
        assertThat(steps.get(1).get("durationSeconds").asInt()).isEqualTo(45);
        assertThat(steps.get(1).get("targetWeight").asDouble()).isEqualTo(95);
        assertThat(steps.get(2).get("exerciseName").asText()).isEqualTo("Zorp Plank");
        assertThat(steps.get(2).get("targetWeight").isNull()).isTrue();
        // Fran's own plank, not Nate's.
        assertThat(steps.get(2).get("exerciseId").asLong()).isNotEqualTo(plank);
        // A double tap is not an error, and what is left to change is nothing.
        answer(updatePath(franPersonId, copyId), franToken, version).andExpect(status().isOk());
        assertThat(changes(copyId).get("steps")).isEmpty();
    }

    @Test
    @DisplayName("Keep mine hides the update until the next change")
    void keepMine() throws Exception {
        long nateId = routine(ownerToken, ownerPersonId, "Zorp Keep", libraryExerciseId).get("id").asLong();
        String code = shareCode(ownerToken, ownerPersonId, nateId);
        long copyId = json(add(franToken, code, franPersonId)).get("routine").get("id").asLong();
        save(ownerToken, ownerPersonId, nateId, "Zorp Keep", 2, List.of(step(null, libraryExerciseId, 30, null)));

        // A number past what exists silences nothing that hasn't happened.
        answer(updatePath(franPersonId, copyId) + "/dismiss", franToken, 999).andExpect(status().isNoContent());
        assertThat(offered(copyId)).isFalse();
        assertThat(franCopy(copyId).get("rounds").asInt()).isEqualTo(1);

        save(ownerToken, ownerPersonId, nateId, "Zorp Keep", 4, List.of(step(null, libraryExerciseId, 30, null)));
        assertThat(offered(copyId)).isTrue();
    }

    @Test
    @DisplayName("an edited copy says so, keeps its name, and an exercise put back by hand keeps its weights")
    void editedCopy() throws Exception {
        long other = libraryExercise(1);
        long extra = libraryExercise(2);
        long nateId = routine(ownerToken, ownerPersonId, "Zorp Edit", libraryExerciseId, other).get("id").asLong();
        String code = shareCode(ownerToken, ownerPersonId, nateId);
        long copyId = json(add(franToken, code, franPersonId)).get("routine").get("id").asLong();
        // Fran renames it, drops `other` and adds it back with a weight, and adds one of their own.
        save(franToken, franPersonId, copyId, "Fran's Zorp", 1, List.of(step(null, libraryExerciseId, 30, null)));
        JsonNode mine = save(franToken, franPersonId, copyId, "Fran's Zorp", 1, List.of(
                step(null, libraryExerciseId, 30, null), step(null, other, 30, 55.0), step(null, extra, 30, null)));

        JsonNode nate = list(ownerToken, ownerPersonId).stream().filter(r -> r.get("id").asLong() == nateId)
                .findFirst().orElseThrow();
        save(ownerToken, ownerPersonId, nateId, "Zorp Edit 2", 1, List.of(
                step(stepId(nate, 0), libraryExerciseId, 30, null), step(stepId(nate, 1), other, 50, null)));

        JsonNode changes = changes(copyId);
        assertThat(changes.get("edited").asBoolean()).isTrue();
        assertThat(kinds(changes)).hasSize(2);
        assertThat(kinds(changes).get(0)).startsWith("changed ");
        assertThat(kinds(changes).get(1)).startsWith("removed ");

        answer(updatePath(franPersonId, copyId), franToken, changes.get("version").asInt()).andExpect(status().isOk());
        JsonNode after = franCopy(copyId);
        assertThat(after.get("name").asText()).isEqualTo("Fran's Zorp");
        assertThat(after.get("exercises")).hasSize(2);
        assertThat(stepId(after, 1)).isEqualTo(stepId(mine, 1));
        assertThat(after.get("exercises").get(1).get("targetWeight").asDouble()).isEqualTo(55);
        assertThat(after.get("exercises").get(1).get("durationSeconds").asInt()).isEqualTo(50);
        // The kept name is still theirs, so the next update won't take it either.
        assertThat(changes(copyId).get("edited").asBoolean()).isTrue();
        assertThat(changes(copyId).get("routine")).isEmpty();
    }

    @Test
    @DisplayName("a change made since the list was read is refused, not taken unseen")
    void changedAgain() throws Exception {
        long nateId = routine(ownerToken, ownerPersonId, "Zorp Race", libraryExerciseId).get("id").asLong();
        String code = shareCode(ownerToken, ownerPersonId, nateId);
        long copyId = json(add(franToken, code, franPersonId)).get("routine").get("id").asLong();
        save(ownerToken, ownerPersonId, nateId, "Zorp Race", 2, List.of(step(null, libraryExerciseId, 30, null)));
        int read = changes(copyId).get("version").asInt();
        save(ownerToken, ownerPersonId, nateId, "Zorp Race", 3, List.of(step(null, libraryExerciseId, 30, null)));

        JsonNode error = json(answer(updatePath(franPersonId, copyId), franToken, read).andExpect(status().isConflict()));
        assertThat(error.get("code").asText()).isEqualTo("ROUTINE_CHANGED_AGAIN");
        assertThat(franCopy(copyId).get("rounds").asInt()).isEqualTo(1);
    }

    @Test
    @DisplayName("nothing is offered while the original's link is off or its sharer is paused, and it comes back")
    void onlyWhileLive() throws Exception {
        long samId = routine(memberToken, memberPersonId, "Zorp Sam", libraryExerciseId).get("id").asLong();
        String code = shareCode(memberToken, memberPersonId, samId);
        long copyId = json(add(franToken, code, franPersonId)).get("routine").get("id").asLong();
        save(memberToken, memberPersonId, samId, "Zorp Sam", 1, List.of(step(null, libraryExerciseId, 77, null)));
        assertThat(offered(copyId)).isTrue();

        plan(ownerEmail, "FREE");
        assertThat(offered(copyId)).isFalse();
        mockMvc.perform(get(updatePath(franPersonId, copyId)).header("Authorization", bearer(franToken)))
                .andExpect(status().isNotFound());
        plan(ownerEmail, "PLUS");
        assertThat(offered(copyId)).isTrue();

        mockMvc.perform(delete("/api/people/" + memberPersonId + "/routines/" + samId + "/share")
                .header("Authorization", bearer(memberToken))).andExpect(status().isNoContent());
        assertThat(offered(copyId)).isFalse();
        answer(updatePath(franPersonId, copyId), franToken, 2).andExpect(status().isNotFound());

        // Someone else's copy is nobody else's to read or change.
        assertThat(mockMvc.perform(get(updatePath(franPersonId, copyId)).header("Authorization", bearer(ownerToken)))
                .andReturn().getResponse().getStatus()).isBetween(400, 499);
    }

    // ── the link's preview ──────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a live link's preview has its words and always a picture; an off or unknown one has neither")
    void preview() throws Exception {
        long own = exercise(ownerToken, "Zorp Undrawn");
        long id = routine(ownerToken, ownerPersonId, "Zorp Preview", own).get("id").asLong();
        String code = shareCode(ownerToken, ownerPersonId, id);
        JsonNode words = json(mockMvc.perform(get("/api/shared/" + code + "/preview")).andExpect(status().isOk()));
        assertThat(words.get("name").asText()).isEqualTo("Zorp Preview");
        assertThat(words.get("sharedBy").asText()).isEqualTo("Nate");
        // Nothing to draw in it: the Huddle mark on its own, with or without the numbers.
        for (String facts : List.of("", "?exercises=1&min=12&rounds=2&v=abc")) {
            mockMvc.perform(get("/api/shared/" + code + "/preview.jpg" + facts)).andExpect(status().isOk())
                    .andExpect(content().contentType("image/jpeg"));
        }

        mockMvc.perform(delete("/api/people/" + ownerPersonId + "/routines/" + id + "/share")
                .header("Authorization", bearer(ownerToken))).andExpect(status().isNoContent());
        for (String gone : List.of(code, "ZZZZZZZZZZ")) {
            mockMvc.perform(get("/api/shared/" + gone + "/preview")).andExpect(status().isNotFound());
            mockMvc.perform(get("/api/shared/" + gone + "/preview.jpg")).andExpect(status().isNotFound());
        }
    }
}
