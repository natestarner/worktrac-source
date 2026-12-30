package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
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

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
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
 * Doing a family routine together (phase 2b, "Who's doing this?").
 *
 * <p>Starting a family routine for several people gives each of them their own run, every run
 * carrying the one group key the device minted at Start. Each person's count, report and History stay
 * theirs; the group key is the record of who took part: the report's "Who", and the people the next
 * Start ticks (the list's {@code lastTogether}).
 *
 * <p>A household of Nate (the owner), Sam and Lily, on Plus. The owner's login logs for all three, as
 * it would on one shared phone.
 */
@AutoConfigureMockMvc
class FamilyRoutineRunTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, FamilyRoutineRunTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private AccountAccessService accountAccessService;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String email;
    private String token;
    private long nate;
    private long sam;
    private long lily;
    private long bench;
    private long routineId;
    private List<Long> steps;
    private Instant now;

    @BeforeEach
    void setUpHousehold() throws Exception {
        now = Instant.now();
        email = "together-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        token = register(email, "Nate");
        nate = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(token))))
                .get("people").get(0).get("id").asLong();
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("plan", "PLUS"))
                .andExpect(status().isNoContent());
        sam = addPerson(token, "Sam");
        lily = addPerson(token, "Lily");
        mockMvc.perform(post("/api/auth/test/early-access").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("feature", "family_routines").param("enabled", "true"))
                .andExpect(status().isNoContent());

        JsonNode exercises = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(token))));
        bench = exercises.get(0).get("id").asLong();
        long row = exercises.get(1).get("id").asLong();
        JsonNode routine = createFamilyRoutine(token, nate, "Family Night", bench, row);
        routineId = routine.get("id").asLong();
        steps = new ArrayList<>();
        routine.get("exercises").forEach(step -> steps.add(step.get("id").asLong()));
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private String register(String email, String name) throws Exception {
        return RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, name)
                .get("token").asText();
    }

    private long addPerson(String auth, String name) throws Exception {
        return json(mockMvc.perform(post("/api/people")
                        .header("Authorization", bearer(auth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name))))
                .andExpect(status().isOk()))
                .get("id").asLong();
    }

    private JsonNode createFamilyRoutine(String auth, long personId, String name, long... exerciseIds) throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (long id : exerciseIds) rows.add(Map.of("exerciseId", id));
        return json(mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", bearer(auth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", rows, "family", true))))
                .andExpect(status().isOk()));
    }

    /** One person's run: their own key, and the group's key when started together (null alone). */
    private Map<String, Object> run(String key, String groupKey, long routine, Long stepId) {
        Map<String, Object> m = new HashMap<>();
        m.put("key", key);
        m.put("routineId", routine);
        m.put("routineName", "Family Night");
        m.put("startedAt", now.minusSeconds(600).toString());
        m.put("stepId", stepId);
        if (groupKey != null) m.put("groupKey", groupKey);
        return m;
    }

    private JsonNode logLive(String auth, long personId, long exerciseId, Map<String, Object> routineRun) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("exerciseId", exerciseId);
        body.put("weight", 50);
        body.put("reps", 8);
        body.put("idempotencyKey", UUID.randomUUID().toString());
        body.put("clientLoggedAt", now.minusSeconds(300).toString());
        body.put("routineRun", routineRun);
        return json(mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", bearer(auth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk()));
    }

    private JsonNode logLive(long personId, Map<String, Object> routineRun) throws Exception {
        return logLive(token, personId, bench, routineRun);
    }

    private JsonNode routineAsSeenBy(long personId) throws Exception {
        JsonNode list = json(mockMvc.perform(get("/api/people/" + personId + "/routines")
                        .header("Authorization", bearer(token)))
                .andExpect(status().isOk()));
        for (JsonNode routine : list) {
            if (routine.get("id").asLong() == routineId) return routine;
        }
        throw new AssertionError("Family Night is not on person " + personId + "'s list");
    }

    private static List<Long> ids(JsonNode array) {
        List<Long> out = new ArrayList<>();
        array.forEach(n -> out.add(n.asLong()));
        return out;
    }

    private List<String> who(long personId) throws Exception {
        JsonNode report = json(mockMvc.perform(get("/api/people/" + personId + "/routines/" + routineId + "/report")
                        .header("Authorization", bearer(token)))
                .andExpect(status().isOk()));
        List<String> out = new ArrayList<>();
        report.get("people").forEach(n -> out.add(n.asText()));
        return out;
    }

    private static String key() {
        return UUID.randomUUID().toString();
    }

    // ── cases ───────────────────────────────────────────────────────────────────────────────

    @Test
    void everyonePickedGetsTheirOwnRunTiedByTheGroupKey() throws Exception {
        String group = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));
        logLive(sam, run(key(), group, routineId, steps.get(0)));

        List<Map<String, Object>> runs = jdbc.queryForList(
                "SELECT person_id, group_key FROM routine_runs WHERE group_key = ? ORDER BY person_id", group);
        assertThat(runs).extracting(r -> ((Number) r.get("person_id")).longValue()).containsExactly(nate, sam);

        // Each person's own count, own "Nth time".
        assertThat(routineAsSeenBy(nate).get("timesDone").asInt()).isEqualTo(1);
        assertThat(routineAsSeenBy(sam).get("timesDone").asInt()).isEqualTo(1);
        assertThat(routineAsSeenBy(lily).get("timesDone").asInt()).isZero();
    }

    @Test
    void theListNamesWhoDidTheLatestRunTogether() throws Exception {
        String group = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));
        logLive(sam, run(key(), group, routineId, steps.get(0)));

        assertThat(ids(routineAsSeenBy(nate).get("lastTogether"))).containsExactlyInAnyOrder(nate, sam);
        assertThat(ids(routineAsSeenBy(sam).get("lastTogether"))).containsExactlyInAnyOrder(nate, sam);
        // Lily never did it: nothing to tick for her from her own runs.
        assertThat(routineAsSeenBy(lily).get("lastTogether")).isEmpty();
    }

    @Test
    void somebodyPickedWhoLoggedNothingDidNotTakePart() throws Exception {
        String group = key();
        String lilysKey = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));
        // Lily was picked, and her run ended with nothing logged: the server never opened it.
        mockMvc.perform(put("/api/people/" + lily + "/routine-runs/" + lilysKey + "/end")
                        .header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isNoContent());

        assertThat(ids(routineAsSeenBy(nate).get("lastTogether"))).containsExactly(nate);
        assertThat(who(nate)).containsExactly("Nate");
    }

    @Test
    void theLatestRunDecidesWhoIsTickedNextTime() throws Exception {
        String first = key();
        logLive(nate, run(key(), first, routineId, steps.get(0)));
        logLive(sam, run(key(), first, routineId, steps.get(0)));
        logLive(lily, run(key(), first, routineId, steps.get(0)));

        // A later run: Nate and Lily only, a minute on.
        now = now.plusSeconds(60);
        String second = key();
        logLive(nate, run(key(), second, routineId, steps.get(0)));
        logLive(lily, run(key(), second, routineId, steps.get(0)));

        assertThat(ids(routineAsSeenBy(nate).get("lastTogether"))).containsExactlyInAnyOrder(nate, lily);
        // Sam's latest run is still the first one, with all three.
        assertThat(ids(routineAsSeenBy(sam).get("lastTogether"))).containsExactlyInAnyOrder(nate, sam, lily);
        assertThat(routineAsSeenBy(nate).get("timesDone").asInt()).isEqualTo(2);
        assertThat(routineAsSeenBy(sam).get("timesDone").asInt()).isEqualTo(1);
    }

    // ── History carries the group key (the Family page matches it across people) ──────────────────────

    private JsonNode historyRuns(String auth, long personId) throws Exception {
        JsonNode history = json(mockMvc.perform(get("/api/people/" + personId + "/history")
                        .header("Authorization", bearer(auth)))
                .andExpect(status().isOk()));
        List<JsonNode> runs = new ArrayList<>();
        history.forEach(session -> {
            if (session.has("runs")) session.get("runs").forEach(runs::add);
        });
        return objectMapper.valueToTree(runs);
    }

    @Test
    void historyNamesTheSameGroupForEveryoneWhoStartedTogether() throws Exception {
        String group = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));
        logLive(sam, run(key(), group, routineId, steps.get(0)));

        assertThat(historyRuns(token, nate)).anyMatch(r -> group.equals(r.path("groupKey").asText()));
        assertThat(historyRuns(token, sam)).anyMatch(r -> group.equals(r.path("groupKey").asText()));
        // Lily was not in it: nothing in her History names it.
        assertThat(historyRuns(token, lily)).noneMatch(r -> group.equals(r.path("groupKey").asText()));
    }

    @Test
    void historyLeavesTheGroupOutOfARunStartedAlone() throws Exception {
        long own = ownRoutine("Solo");
        logLive(nate, run(key(), null, own, null));

        JsonNode solo = null;
        for (JsonNode r : historyRuns(token, nate)) if (r.get("routineId").asLong() == own) solo = r;
        assertThat(solo).isNotNull();
        assertThat(solo.has("groupKey")).isFalse();
    }

    @Test
    void aRunStartedAloneTicksNobodyAndNamesOnlyThePerson() throws Exception {
        logLive(nate, run(key(), null, routineId, steps.get(0)));

        assertThat(routineAsSeenBy(nate).get("lastTogether")).isEmpty();
        assertThat(who(nate)).containsExactly("Nate");
    }

    @Test
    void theReportNamesThePersonFirstThenEveryoneTheyDidItWith() throws Exception {
        String first = key();
        logLive(nate, run(key(), first, routineId, steps.get(0)));
        logLive(sam, run(key(), first, routineId, steps.get(0)));
        String second = key();
        logLive(nate, run(key(), second, routineId, steps.get(0)));
        logLive(lily, run(key(), second, routineId, steps.get(0)));

        assertThat(who(nate)).containsExactly("Nate", "Lily", "Sam");
        assertThat(who(sam)).containsExactly("Sam", "Nate");
        assertThat(who(lily)).containsExactly("Lily", "Nate");
    }

    @Test
    void aRunThePersonHasNoSetsInNamesNobody() throws Exception {
        String group = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));
        logLive(sam, run(key(), group, routineId, steps.get(0)));
        logLive(nate, run(key(), null, routineId, steps.get(0)));
        assertThat(who(nate)).containsExactly("Nate", "Sam");

        // Nate's set in the shared run goes, so that run isn't one of Nate's any more.
        jdbc.update("""
                DELETE s FROM workout_sets s JOIN routine_runs r ON r.id = s.routine_run_id
                WHERE r.group_key = ? AND s.person_id = ?""", group, nate);
        assertThat(who(nate)).containsExactly("Nate");
    }

    @Test
    void onFreeOnlyTheRunsInsideTheWindowNameAnybody() throws Exception {
        String old = key();
        logLive(nate, run(key(), old, routineId, steps.get(0)));
        logLive(sam, run(key(), old, routineId, steps.get(0)));
        String recent = key();
        logLive(nate, run(key(), recent, routineId, steps.get(0)));
        logLive(lily, run(key(), recent, routineId, steps.get(0)));
        jdbc.update("UPDATE routine_runs SET started_at = DATEADD(DAY, -200, started_at) WHERE group_key = ?", old);
        assertThat(who(nate)).containsExactly("Nate", "Lily", "Sam");

        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("plan", "FREE"))
                .andExpect(status().isNoContent());
        assertThat(who(nate)).containsExactly("Nate", "Lily");
    }

    @Test
    void aGroupKeyNeverReachesAnotherHousehold() throws Exception {
        String group = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));

        // Another household's run under the same group key (forged or a collision).
        String otherEmail = "elsewhere-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String otherToken = register(otherEmail, "Pat");
        long pat = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(otherToken))))
                .get("people").get(0).get("id").asLong();
        JsonNode theirs = json(mockMvc.perform(post("/api/people/" + pat + "/routines")
                        .header("Authorization", bearer(otherToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Pat's",
                                "exercises", List.of(Map.of("exerciseId", bench))))))
                .andExpect(status().isOk()));
        logLive(otherToken, pat, bench, run(key(), group, theirs.get("id").asLong(), null));

        assertThat(ids(routineAsSeenBy(nate).get("lastTogether"))).containsExactly(nate);
        assertThat(who(nate)).containsExactly("Nate");
    }

    // A Pro practice with private clients: nobody's name reaches anybody else's screen, so nobody is
    // ticked from last time and the report names the person alone, even for runs done together
    // before the practice went private.
    @Test
    void whereMembersCantSeeEachOtherNobodyElseIsNamed() throws Exception {
        String group = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));
        logLive(sam, run(key(), group, routineId, steps.get(0)));
        assertThat(who(nate)).containsExactly("Nate", "Sam");

        long accountId = jdbc.queryForObject("SELECT account_id FROM people WHERE id = ?", Long.class, nate);
        jdbc.update("UPDATE accounts SET members_see_everyone = 0 WHERE id = ?", accountId);
        accountAccessService.invalidateAccount(accountId);

        assertThat(ids(routineAsSeenBy(nate).get("lastTogether"))).isEmpty();
        assertThat(who(nate)).containsExactly("Nate");
    }

    // There, a family routine is not on anybody else's list, so a run naming it records only what the phone
    // sent. The set is kept.
    @Test
    void whereMembersCantSeeEachOtherARunHoldsNothingOfSomebodyElsesRoutine() throws Exception {
        long accountId = jdbc.queryForObject("SELECT account_id FROM people WHERE id = ?", Long.class, nate);
        jdbc.update("UPDATE accounts SET members_see_everyone = 0 WHERE id = ?", accountId);
        accountAccessService.invalidateAccount(accountId);

        String samsKey = key();
        Map<String, Object> ref = run(samsKey, null, routineId, null);
        ref.remove("routineName");
        logLive(sam, ref);
        Map<String, Object> sams = jdbc.queryForMap(
                "SELECT routine_id, plan_id, routine_name FROM routine_runs WHERE client_key = ?", samsKey);
        assertThat(sams.get("routine_id")).isNull();
        assertThat(sams.get("plan_id")).isNull();
        assertThat(sams.get("routine_name")).isEqualTo("Routine");

        // Its own person's runs are recorded as before.
        String natesKey = key();
        logLive(nate, run(natesKey, null, routineId, steps.get(0)));
        assertThat(jdbc.queryForMap("SELECT routine_id, plan_id FROM routine_runs WHERE client_key = ?", natesKey)
                .values()).doesNotContainNull();
    }

    @Test
    void anotherPersonsRunKeyStillKeepsTheSetOutOfTheRun() throws Exception {
        String natesKey = key();
        logLive(nate, run(natesKey, key(), routineId, steps.get(0)));

        // Sam's set naming Nate's run: kept, but in no run (each person has their own).
        JsonNode set = logLive(sam, run(natesKey, null, routineId, steps.get(0)));
        Long runId = jdbc.queryForObject("SELECT routine_run_id FROM workout_sets WHERE id = ?", Long.class,
                set.get("set").get("id").asLong());
        assertThat(runId).isNull();
        assertThat(routineAsSeenBy(sam).get("timesDone").asInt()).isZero();
    }

    @Test
    void removingSomebodyLeavesEveryoneElsesRunsAlone() throws Exception {
        String group = key();
        logLive(nate, run(key(), group, routineId, steps.get(0)));
        logLive(sam, run(key(), group, routineId, steps.get(0)));

        mockMvc.perform(delete("/api/people/" + sam).header("Authorization", bearer(token)))
                .andExpect(status().isNoContent());

        assertThat(routineAsSeenBy(nate).get("timesDone").asInt()).isEqualTo(1);
        assertThat(ids(routineAsSeenBy(nate).get("lastTogether"))).containsExactly(nate);
        assertThat(who(nate)).containsExactly("Nate");
    }

    // ── Who else has done it (Duet's 2.4 round, H3) ──────────────────────────────────────────

    private JsonNode others(String auth, long personId, long routine) throws Exception {
        return json(mockMvc.perform(get("/api/people/" + personId + "/routines/" + routine + "/report")
                        .header("Authorization", bearer(auth)))
                .andExpect(status().isOk())).get("others");
    }

    private JsonNode copyToSam(long routine) throws Exception {
        return json(mockMvc.perform(post("/api/people/" + nate + "/routines/" + routine + "/copy")
                        .header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(sam)))))
                .andExpect(status().isOk())).get(0);
    }

    private long ownRoutine(String name) throws Exception {
        List<Map<String, Object>> rows = List.of(Map.of("exerciseId", bench), Map.of("exerciseId", bench + 1));
        return json(mockMvc.perform(post("/api/people/" + nate + "/routines")
                        .header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", rows))))
                .andExpect(status().isOk())).get("id").asLong();
    }

    @Test
    void theReportListsWhoHasACopyAndWhenTheyDidIt() throws Exception {
        long routine = ownRoutine("Leg Day");
        JsonNode copy = copyToSam(routine);

        JsonNode before = others(token, nate, routine);
        assertThat(before).hasSize(1);
        assertThat(before.get(0).get("name").asText()).isEqualTo("Sam");
        assertThat(before.get(0).get("lastDoneAt").isNull()).isTrue();
        assertThat(before.get(0).get("exercises").asInt()).isEqualTo(2);

        logLive(sam, run(key(), null, copy.get("id").asLong(), copy.get("exercises").get(0).get("id").asLong()));
        JsonNode after = others(token, nate, routine).get(0);
        assertThat(after.get("timesDone").asInt()).isEqualTo(1);
        assertThat(after.get("lastDoneAt").isNull()).isFalse();
        assertThat(after.get("exercisesDone").asInt()).isEqualTo(1);
        assertThat(after.get("exercises").asInt()).isEqualTo(2);
        // The copy is not a shared-link copy: no "From ..." and no updates.
        JsonNode samsCopy = json(mockMvc.perform(get("/api/people/" + sam + "/routines").header("Authorization", bearer(token))))
                .get(0);
        assertThat(samsCopy.path("sourceName").isNull() || samsCopy.path("sourceName").isMissingNode()).isTrue();
    }

    @Test
    void aCopyMadeBeforeItsSourceWasRecordedStillCounts() throws Exception {
        long routine = ownRoutine("Leg Day");
        long copy = copyToSam(routine).get("id").asLong();
        jdbc.update("UPDATE routines SET source_routine_id = NULL WHERE id = ?", copy);
        assertThat(others(token, nate, routine)).hasSize(1);
        // Another routine of the same trainer's doesn't claim it.
        assertThat(others(token, nate, ownRoutine("Arm Day"))).isEmpty();
    }

    @Test
    void aFamilyRoutinesReportListsEverybodyElseWhoeverDidItFirst() throws Exception {
        logLive(lily, run(key(), null, routineId, steps.get(0)));
        assertThat(others(token, nate, routineId)).extracting(o -> o.get("name").asText())
                .containsExactly("Lily", "Sam");
        JsonNode sam = others(token, nate, routineId).get(1);
        assertThat(sam.get("lastDoneAt").isNull()).isTrue();
        assertThat(sam.get("exercises").asInt()).isEqualTo(steps.size());
    }

    @Test
    void aClientWhoCannotSeeTheOthersIsToldNothingAboutThem() throws Exception {
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("plan", "PRO"))
                .andExpect(status().isNoContent());
        String samsEmail = "sam-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                        .param("ownerEmail", email).param("personName", "Sam")
                        .param("memberEmail", samsEmail).param("password", "password123"))
                .andExpect(status().isNoContent());
        String samsToken = json(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", samsEmail, "password", "password123")))))
                .get("token").asText();
        long copy = copyToSam(routineId).get("id").asLong();
        logLive(lily, run(key(), null, routineId, steps.get(0)));
        logLive(lily, run(key(), null, copy, null));

        assertThat(others(samsToken, sam, copy)).isEmpty();
        assertThat(others(token, nate, routineId)).extracting(o -> o.get("name").asText()).contains("Sam", "Lily");
    }
}
