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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Alternatives in a routine (V182 to V184): the exercises that can stand in for a step's own, which of
 * them each person does, and their target for it. Through the real endpoints, for everyone a routine
 * reaches: its maker, a household member, whoever adds it from a link, and a build from before them.
 */
@AutoConfigureMockMvc
class RoutineAlternativesTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineAlternativesTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AccountAccessService accountAccessService;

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
        ownerEmail = "alt-owner-" + suffix + "@example.com";
        String memberEmail = "alt-member-" + suffix + "@example.com";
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

        franEmail = "alt-fran-" + suffix + "@example.com";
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

    private static List<String> kinds(JsonNode changes) {
        List<String> out = new ArrayList<>();
        changes.get("steps").forEach(s -> out.add(s.get("kind").asText() + " " + s.get("exerciseName").asText()));
        return out;
    }

    private static Map<String, Object> alternative(long exerciseId, String note) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("exerciseId", exerciseId);
        row.put("note", note);
        return row;
    }

    private static Map<String, Object> with(Map<String, Object> step, String field, Object value) {
        step.put(field, value);
        return step;
    }

    private static Map<String, Object> target(long exerciseId, Double weight, Integer reps) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("exerciseId", exerciseId);
        row.put("targetWeight", weight);
        row.put("targetReps", reps);
        row.put("targetUnit", weight == null ? null : "lb");
        return row;
    }

    private ResultActions choose(String token, long personId, long routineId, long stepId, long exerciseId) throws Exception {
        return mockMvc.perform(put("/api/people/" + personId + "/routines/" + routineId + "/steps/" + stepId + "/choice")
                .header("Authorization", bearer(token)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"exerciseId\":" + exerciseId + "}"));
    }

    private JsonNode routineOf(String token, long personId, long routineId) throws Exception {
        return list(token, personId).stream().filter(r -> r.get("id").asLong() == routineId).findFirst().orElseThrow();
    }

    private ResultActions log(String token, long personId, long exerciseId, int reps, String runKey, long routineId,
                              Long stepId) throws Exception {
        Map<String, Object> run = new LinkedHashMap<>();
        run.put("key", runKey);
        run.put("routineId", routineId);
        run.put("routineName", "Zorp");
        run.put("stepId", stepId);
        return mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                .header("Authorization", bearer(token)).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", 0, "reps", reps,
                        "idempotencyKey", UUID.randomUUID().toString(), "routineRun", run))));
    }

    private static List<String> alternatives(JsonNode step) {
        List<String> out = new ArrayList<>();
        step.get("alternatives").forEach(a -> out.add(a.get("exerciseName").asText() + ": "
                + (a.get("note").isNull() ? "-" : a.get("note").asText())));
        return out;
    }

    // Push-up with Knee and Incline as alternatives, and a squat after it. Nate's.
    private long push;
    private long knee;
    private long incline;
    private long squat;

    private JsonNode pushRoutine() throws Exception {
        push = exercise(ownerToken, "Zorp Push");
        knee = exercise(ownerToken, "Zorp Knee");
        incline = exercise(ownerToken, "Zorp Incline");
        squat = exercise(ownerToken, "Zorp Squat");
        long id = routine(ownerToken, ownerPersonId, "Zorp", push, squat).get("id").asLong();
        return save(ownerToken, ownerPersonId, id, "Zorp", 1, List.of(
                with(step(null, push, null, null), "alternatives",
                        List.of(alternative(knee, "No bar needed"), alternative(incline, " "))),
                step(null, squat, null, null)));
    }

    @Test
    @DisplayName("alternatives keep their order and notes, drop repeats and the step's own, and can be emptied")
    void savesAlternatives() throws Exception {
        JsonNode saved = pushRoutine();
        assertThat(alternatives(saved.get("exercises").get(0))).containsExactly("Zorp Knee: No bar needed", "Zorp Incline: -");
        assertThat(saved.get("exercises").get(1).get("alternatives")).isEmpty();
        long id = saved.get("id").asLong();

        JsonNode reordered = save(ownerToken, ownerPersonId, id, "Zorp", 1, List.of(
                with(step(stepId(saved, 0), push, null, null), "alternatives", List.of(alternative(incline, "Easier"),
                        alternative(push, null), alternative(knee, "No bar needed"), alternative(incline, "Twice"))),
                step(stepId(saved, 1), squat, null, null)));
        assertThat(alternatives(reordered.get("exercises").get(0)))
                .containsExactly("Zorp Incline: Easier", "Zorp Knee: No bar needed");

        JsonNode emptied = save(ownerToken, ownerPersonId, id, "Zorp", 1, List.of(
                with(step(stepId(saved, 0), push, null, null), "alternatives", List.of()),
                step(stepId(saved, 1), squat, null, null)));
        assertThat(emptied.get("exercises").get(0).get("alternatives")).isEmpty();
    }

    @Test
    @DisplayName("an app from before alternatives saves the routine and loses nobody's alternatives, choice or target")
    void olderAppKeepsEverything() throws Exception {
        JsonNode saved = pushRoutine();
        long id = saved.get("id").asLong();
        choose(ownerToken, ownerPersonId, id, stepId(saved, 0), knee).andExpect(status().isNoContent());
        save(ownerToken, ownerPersonId, id, "Zorp", 1, List.of(
                with(step(stepId(saved, 0), push, null, 40.0), "alternativeTargets", List.of(target(knee, 15.0, 12))),
                step(stepId(saved, 1), squat, null, null)));

        JsonNode after = save(ownerToken, ownerPersonId, id, "Zorp renamed", 1, List.of(
                step(stepId(saved, 0), push, null, 45.0), step(stepId(saved, 1), squat, null, null)));
        JsonNode step = after.get("exercises").get(0);
        assertThat(step.get("exerciseId").asLong()).isEqualTo(push);
        assertThat(step.get("targetWeight").asDouble()).isEqualTo(45);
        assertThat(alternatives(step)).containsExactly("Zorp Knee: No bar needed", "Zorp Incline: -");
        assertThat(step.get("chosen").get("exerciseName").asText()).isEqualTo("Zorp Knee");
        assertThat(step.get("alternativeTargets")).hasSize(1);
        assertThat(step.get("alternativeTargets").get(0).get("targetWeight").asDouble()).isEqualTo(15);
    }

    @Test
    @DisplayName("each person chooses their own, the routine's exercise takes it back, and a choice survives its removal")
    void choicesArePersonal() throws Exception {
        JsonNode saved = pushRoutine();
        long id = saved.get("id").asLong();
        mockMvc.perform(put("/api/people/" + ownerPersonId + "/routines/" + id)
                .header("Authorization", bearer(ownerToken)).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", "Zorp", "routineType", "timed", "rounds", 1,
                        "family", true, "exercises", List.of(step(stepId(saved, 0), push, null, null),
                                step(stepId(saved, 1), squat, null, null)))))).andExpect(status().isOk());

        // Sam can't change Nate's routine, but which exercise Sam does is Sam's to say.
        choose(memberToken, memberPersonId, id, stepId(saved, 0), knee).andExpect(status().isNoContent());
        choose(memberToken, memberPersonId, id, stepId(saved, 0), knee).andExpect(status().isNoContent());
        assertThat(routineOf(memberToken, memberPersonId, id).get("exercises").get(0).get("chosen").get("exerciseId").asLong())
                .isEqualTo(knee);
        assertThat(routineOf(ownerToken, ownerPersonId, id).get("exercises").get(0).get("chosen").isNull()).isTrue();

        // Taken off the routine, it stays with Sam, who does it.
        save(ownerToken, ownerPersonId, id, "Zorp", 1, List.of(
                with(step(stepId(saved, 0), push, null, null), "alternatives", List.of(alternative(incline, null))),
                step(stepId(saved, 1), squat, null, null)));
        JsonNode sams = routineOf(memberToken, memberPersonId, id).get("exercises").get(0);
        assertThat(alternatives(sams)).containsExactly("Zorp Incline: -");
        assertThat(sams.get("chosen").get("exerciseId").asLong()).isEqualTo(knee);

        choose(memberToken, memberPersonId, id, stepId(saved, 0), push).andExpect(status().isNoContent());
        assertThat(routineOf(memberToken, memberPersonId, id).get("exercises").get(0).get("chosen").isNull()).isTrue();
        // A step since taken out of the routine is nothing to choose for; another household can't at all.
        choose(memberToken, memberPersonId, id, 999_999_999L, knee).andExpect(status().isNoContent());
        choose(franToken, memberPersonId, id, stepId(saved, 0), knee).andExpect(status().isNotFound());
        choose(franToken, franPersonId, id, stepId(saved, 0), knee).andExpect(status().isNotFound());

        // Somebody removed from the household leaves no choice behind.
        long lily = json(mockMvc.perform(post("/api/people").header("Authorization", bearer(ownerToken))
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Lily\"}"))).get("id").asLong();
        choose(ownerToken, lily, id, stepId(saved, 0), incline).andExpect(status().isNoContent());
        mockMvc.perform(delete("/api/people/" + lily).header("Authorization", bearer(ownerToken)))
                .andExpect(status().is2xxSuccessful());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_step_choices WHERE person_id = ?", Integer.class,
                lily)).isZero();
    }

    @Test
    @DisplayName("a set of an alternative counts for its step, and the report never mixes two exercises in one line")
    void setsAndReport() throws Exception {
        JsonNode saved = pushRoutine();
        long id = saved.get("id").asLong();
        String first = UUID.randomUUID().toString();
        String second = UUID.randomUUID().toString();
        log(ownerToken, ownerPersonId, push, 40, first, id, stepId(saved, 0)).andExpect(status().isOk());
        // With no step named (a Watch): the step it stands in for.
        log(ownerToken, ownerPersonId, knee, 12, second, id, null).andExpect(status().isOk());

        JsonNode report = json(mockMvc.perform(get("/api/people/" + ownerPersonId + "/routines/" + id + "/report")
                .header("Authorization", bearer(ownerToken))).andExpect(status().isOk()));
        List<String> lines = new ArrayList<>();
        report.get("steps").forEach(s -> lines.add(s.get("exerciseName").asText() + " " + s.get("points").size()
                + (s.get("insteadOf").isNull() ? "" : " instead of " + s.get("insteadOf").asText())));
        assertThat(lines).containsExactly("Zorp Push 1", "Zorp Knee 1 instead of Zorp Push", "Zorp Squat 0");
        assertThat(report.get("steps").get(1).get("stepId").asLong()).isEqualTo(stepId(saved, 0));
    }

    @Test
    @DisplayName("a shared link shows the alternatives, adding brings them and never the sharer's own choice")
    void sharedAndUpdated() throws Exception {
        JsonNode saved = pushRoutine();
        long id = saved.get("id").asLong();
        choose(ownerToken, ownerPersonId, id, stepId(saved, 0), knee).andExpect(status().isNoContent());
        String code = shareCode(ownerToken, ownerPersonId, id);
        JsonNode shared = json(open(code).andExpect(status().isOk())).get("exercises").get(0);
        assertThat(shared.get("exerciseName").asText()).isEqualTo("Zorp Push");
        assertThat(alternatives(shared)).containsExactly("Zorp Knee: No bar needed", "Zorp Incline: -");

        JsonNode copy = json(add(franToken, code, franPersonId).andExpect(status().isOk())).get("routine");
        long copyId = copy.get("id").asLong();
        JsonNode step = copy.get("exercises").get(0);
        assertThat(alternatives(step)).containsExactly("Zorp Knee: No bar needed", "Zorp Incline: -");
        assertThat(step.get("chosen").isNull()).isTrue();
        long fransKnee = step.get("alternatives").get(0).get("exerciseId").asLong();
        assertThat(fransKnee).isNotEqualTo(knee);
        choose(franToken, franPersonId, copyId, step.get("id").asLong(), fransKnee).andExpect(status().isNoContent());

        // Knee comes off, Wall goes on, Incline gets a note.
        long wall = exercise(ownerToken, "Zorp Wall");
        save(ownerToken, ownerPersonId, id, "Zorp", 1, List.of(
                with(step(stepId(saved, 0), push, null, null), "alternatives",
                        List.of(alternative(incline, "Use a bench"), alternative(wall, null))),
                step(stepId(saved, 1), squat, null, null)));
        JsonNode changes = changes(copyId);
        assertThat(changes.get("edited").asBoolean()).as("choosing isn't editing the copy").isFalse();
        List<String> details = new ArrayList<>();
        changes.get("steps").get(0).get("details").forEach(d -> details.add(d.get("field").asText() + " "
                + d.get("from").asText() + ">" + d.get("to").asText()));
        assertThat(details).containsExactly("alternativeNote Zorp Incline>Use a bench", "alternative null>Zorp Wall",
                "alternativeKept Zorp Knee>null");

        answer(updatePath(franPersonId, copyId), franToken, changes.get("version").asInt()).andExpect(status().isOk());
        JsonNode after = franCopy(copyId).get("exercises").get(0);
        assertThat(alternatives(after)).containsExactly("Zorp Incline: Use a bench", "Zorp Wall: -");
        assertThat(after.get("chosen").get("exerciseId").asLong()).isEqualTo(fransKnee);
        assertThat(changes(copyId).get("steps")).isEmpty();
    }

    @Test
    @DisplayName("a client whose exercises are private can do and log the alternatives of a routine they were given")
    void privateClient() throws Exception {
        JsonNode saved = pushRoutine();
        JsonNode copy = json(mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + saved.get("id").asLong() + "/copy")
                .header("Authorization", bearer(ownerToken)).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(memberPersonId)))))
                .andExpect(status().isOk())).get(0);
        long copyId = copy.get("id").asLong();
        long accountId = jdbc.queryForObject("SELECT account_id FROM people WHERE id = ?", Long.class, memberPersonId);
        jdbc.update("UPDATE accounts SET members_see_everyone = 0 WHERE id = ?", accountId);
        accountAccessService.invalidateAccount(accountId);

        JsonNode step = routineOf(memberToken, memberPersonId, copyId).get("exercises").get(0);
        assertThat(alternatives(step)).containsExactly("Zorp Knee: No bar needed", "Zorp Incline: -");
        choose(memberToken, memberPersonId, copyId, step.get("id").asLong(), knee).andExpect(status().isNoContent());
        log(memberToken, memberPersonId, knee, 12, UUID.randomUUID().toString(), copyId, step.get("id").asLong())
                .andExpect(status().isOk());
        // One the trainer has taken off since: they still do it, so a set of it still saves.
        jdbc.update("DELETE FROM routine_step_alternatives WHERE exercise_id = ?", knee);
        log(memberToken, memberPersonId, knee, 12, UUID.randomUUID().toString(), copyId, step.get("id").asLong())
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("each exercise has its own target, and one the person can't be doing there is not kept")
    void targetsPerExercise() throws Exception {
        JsonNode saved = pushRoutine();
        long id = saved.get("id").asLong();
        Map<String, Object> request = new LinkedHashMap<>();
        request.put("stepId", stepId(saved, 0));
        request.put("targetWeight", 50);
        request.put("targetReps", 10);
        request.put("targetUnit", "lb");
        request.put("chosenExerciseId", knee);
        request.put("alternativeTargets", List.of(target(knee, 20.0, 15), target(squat, 99.0, 1)));
        JsonNode after = json(mockMvc.perform(put("/api/people/" + ownerPersonId + "/routines/" + id + "/targets")
                .header("Authorization", bearer(ownerToken)).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("targets", List.of(request))))).andExpect(status().isOk()));
        JsonNode step = after.get("exercises").get(0);
        assertThat(step.get("targetWeight").asDouble()).isEqualTo(50);
        assertThat(step.get("chosen").get("exerciseId").asLong()).isEqualTo(knee);
        assertThat(step.get("alternativeTargets")).hasSize(1);
        assertThat(step.get("alternativeTargets").get(0).get("targetReps").asInt()).isEqualTo(15);

        // The targets as they were on the day are those of the exercise they do.
        log(ownerToken, ownerPersonId, knee, 15, UUID.randomUUID().toString(), id, stepId(saved, 0)).andExpect(status().isOk());
        assertThat(jdbc.queryForList("SELECT t.target_weight FROM routine_run_targets t JOIN routine_runs r "
                + "ON r.id = t.routine_run_id WHERE r.routine_id = ?", Double.class, id)).containsExactly(20.0);

        // A copy brings the maker's targets as today, and its person's own choice only.
        JsonNode mine = json(mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + id + "/copy")
                .header("Authorization", bearer(ownerToken)).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(ownerPersonId, memberPersonId)))))
                .andExpect(status().isOk()));
        assertThat(mine).hasSize(2);
        for (int i = 0; i < 2; i++) {
            JsonNode copy = mine.get(i);
            boolean own = i == 0;
            JsonNode chosen = copy.get("exercises").get(0).get("chosen");
            assertThat(chosen.isNull()).isEqualTo(!own);
            assertThat(alternatives(copy.get("exercises").get(0))).hasSize(2);
        }
    }
}
