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
import org.junit.jupiter.api.Nested;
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
 * Family routines and everyone's own targets (phase 2a of the timed and family routines plan).
 *
 * <p>A household of Nate (the owner) and Sam (a member with their own login), on Plus so Sam's login
 * works. Each case says what a person sees or may do, through the real endpoints.
 */
@AutoConfigureMockMvc
class FamilyRoutineTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, FamilyRoutineTest.class);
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

    private String ownerEmail;
    private String ownerToken;
    private String memberToken;
    private long ownerPersonId;
    private long memberPersonId;
    private long accountId;
    private List<Long> exerciseIds;

    @BeforeEach
    void setUpHousehold() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerEmail = "family-owner-" + suffix + "@example.com";
        String memberEmail = "family-member-" + suffix + "@example.com";
        ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate")
                .get("token").asText();
        JsonNode me = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(ownerToken))));
        ownerPersonId = me.get("people").get(0).get("id").asLong();
        accountId = me.get("account").get("id").asLong();

        memberPersonId = json(mockMvc.perform(post("/api/people")
                .header("Authorization", bearer(ownerToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", "Sam")))))
                .get("id").asLong();
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", ownerEmail).param("plan", "PLUS"))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                        .param("ownerEmail", ownerEmail).param("personName", "Sam")
                        .param("memberEmail", memberEmail).param("password", "password123"))
                .andExpect(status().isNoContent());
        memberToken = json(mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", memberEmail, "password", "password123")))))
                .get("token").asText();

        JsonNode exercises = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(ownerToken))));
        exerciseIds = List.of(exercises.get(0).get("id").asLong(), exercises.get(1).get("id").asLong());
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private void earlyAccess(boolean on) throws Exception {
        mockMvc.perform(post("/api/auth/test/early-access").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", ownerEmail).param("feature", "family_routines")
                        .param("enabled", String.valueOf(on)))
                .andExpect(status().isNoContent());
    }

    private static Map<String, Object> row(Long stepId, long exerciseId, Number weight, Integer reps) {
        Map<String, Object> row = new HashMap<>();
        if (stepId != null) {
            row.put("id", stepId);
        }
        row.put("exerciseId", exerciseId);
        if (weight != null) {
            row.put("targetWeight", weight);
            row.put("targetUnit", "lb");
        }
        if (reps != null) {
            row.put("targetReps", reps);
        }
        return row;
    }

    private Map<String, Object> body(String name, Boolean family, List<Map<String, Object>> rows) {
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("exercises", rows);
        if (family != null) {
            body.put("family", family);
        }
        return body;
    }

    private ResultActions create(String token, long personId, Map<String, Object> body) throws Exception {
        return mockMvc.perform(post("/api/people/" + personId + "/routines")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions save(String token, long personId, long routineId, Map<String, Object> body) throws Exception {
        return mockMvc.perform(put("/api/people/" + personId + "/routines/" + routineId)
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions saveTargets(String token, long personId, long routineId, List<Map<String, Object>> targets)
            throws Exception {
        return mockMvc.perform(put("/api/people/" + personId + "/routines/" + routineId + "/targets")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("targets", targets))));
    }

    private JsonNode list(String token, long personId) throws Exception {
        return json(mockMvc.perform(get("/api/people/" + personId + "/routines").header("Authorization", bearer(token)))
                .andExpect(status().isOk()));
    }

    private JsonNode find(JsonNode list, long routineId) {
        for (JsonNode routine : list) {
            if (routine.get("id").asLong() == routineId) {
                return routine;
            }
        }
        return null;
    }

    /** Nate's family routine "Family Night": step 1 at 100 lb x 10 for Nate, step 2 with no target. */
    private JsonNode natesFamilyRoutine() throws Exception {
        earlyAccess(true);
        return json(create(ownerToken, ownerPersonId, body("Family Night", true, List.of(
                row(null, exerciseIds.get(0), 100, 10),
                row(null, exerciseIds.get(1), null, null))))
                .andExpect(status().isOk()));
    }

    private static Map<String, Object> target(long stepId, Number weight, Integer reps) {
        Map<String, Object> t = new HashMap<>();
        t.put("stepId", stepId);
        if (weight != null) {
            t.put("targetWeight", weight);
            t.put("targetUnit", "lb");
        }
        if (reps != null) {
            t.put("targetReps", reps);
        }
        return t;
    }

    // ── early access ────────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("early access")
    class EarlyAccess {

        // Released in 2.0 (EarlyAccessFeature): every household has it, with no switch of its own.
        @Test
        void releasedEveryHouseholdCanTurnFamilyOnWithoutASwitch() throws Exception {
            create(ownerToken, ownerPersonId, body("Family Night", true, List.of(row(null, exerciseIds.get(0), null, null))))
                    .andExpect(status().isOk());
        }

        @Test
        void meSaysWhichFeaturesAreOn() throws Exception {
            JsonNode me = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(memberToken))));
            assertThat(me.get("account").get("earlyAccess").get(0).asText()).isEqualTo("family_routines");
            assertThat(me.get("account").get("earlyAccess").toString()).contains("timed_routines");
        }

        @Test
        void switchedOffAgainExistingFamilyRoutinesStayAndCanBeTurnedOff() throws Exception {
            long routineId = natesFamilyRoutine().get("id").asLong();
            earlyAccess(false);
            assertThat(find(list(memberToken, memberPersonId), routineId)).isNotNull();
            save(ownerToken, ownerPersonId, routineId, body("Family Night", false,
                    List.of(row(null, exerciseIds.get(0), null, null))))
                    .andExpect(status().isOk());
            assertThat(find(list(memberToken, memberPersonId), routineId)).isNull();
        }
    }

    // ── sharing and who edits ───────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("sharing")
    class Sharing {

        @Test
        void aFamilyRoutineIsOnEveryonesListOnTopWhenShared() throws Exception {
            // Sam has a routine of their own, made first. The family routine is new to Sam's list, so it
            // goes on top like a routine Sam had just made.
            create(memberToken, memberPersonId, body("Sam's Legs", null, List.of(row(null, exerciseIds.get(0), null, null))))
                    .andExpect(status().isOk());
            long routineId = natesFamilyRoutine().get("id").asLong();

            JsonNode sams = list(memberToken, memberPersonId);
            assertThat(sams.get(0).get("id").asLong()).isEqualTo(routineId);
            assertThat(sams.get(0).get("family").asBoolean()).isTrue();
            assertThat(sams.get(0).get("managedByName").asText()).isEqualTo("Nate");
            // Sam's login didn't make it, so Sam's card says "Managed by Nate" (loop 1, Dec 20).
            assertThat(sams.get(0).get("managedByYou").asBoolean()).isFalse();
            assertThat(sams.get(1).get("name").asText()).isEqualTo("Sam's Legs");
            assertThat(sams.get(1).get("managedByYou").asBoolean()).isFalse();
            // Nate's login made it, so Nate's card names nobody.
            assertThat(find(list(ownerToken, ownerPersonId), routineId).get("managedByYou").asBoolean()).isTrue();
            assertThat(sams.get(1).get("family").asBoolean()).isFalse();
            // A routine that isn't Family is still only its own person's.
            assertThat(list(ownerToken, ownerPersonId)).hasSize(1);
        }

        @Test
        void onlyWhoeverManagesItMayChangeOrDeleteIt() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();

            assertThat(find(list(memberToken, memberPersonId), routineId).get("editable").asBoolean()).isFalse();
            assertThat(find(list(ownerToken, ownerPersonId), routineId).get("editable").asBoolean()).isTrue();
            // The owner, opening it from Sam's list, still manages it.
            assertThat(find(list(ownerToken, memberPersonId), routineId).get("editable").asBoolean()).isTrue();

            save(memberToken, memberPersonId, routineId, body("Renamed", null,
                    List.of(row(step1, exerciseIds.get(0), null, null))))
                    .andExpect(status().isForbidden());
            mockMvc.perform(delete("/api/people/" + memberPersonId + "/routines/" + routineId)
                            .header("Authorization", bearer(memberToken)))
                    .andExpect(status().isForbidden());
            assertThat(find(list(ownerToken, ownerPersonId), routineId).get("name").asText()).isEqualTo("Family Night");
        }

        @Test
        void aMembersOwnFamilyRoutineIsTheirsToChange() throws Exception {
            earlyAccess(true);
            long routineId = json(create(memberToken, memberPersonId, body("Sam's Circuit", true,
                    List.of(row(null, exerciseIds.get(0), null, null))))
                    .andExpect(status().isOk())).get("id").asLong();
            assertThat(find(list(memberToken, memberPersonId), routineId).get("editable").asBoolean()).isTrue();
            save(memberToken, memberPersonId, routineId, body("Sam's Circuit 2", null,
                    List.of(row(null, exerciseIds.get(1), null, null))))
                    .andExpect(status().isOk());
            // Nate sees it in the family group, and as the owner may change it too.
            JsonNode onNates = find(list(ownerToken, ownerPersonId), routineId);
            assertThat(onNates.get("name").asText()).isEqualTo("Sam's Circuit 2");
            assertThat(onNates.get("managedByName").asText()).isEqualTo("Sam");
            assertThat(onNates.get("editable").asBoolean()).isTrue();
            // "Managed by" is who MADE it, not who may change it: Nate may, and is still told it is Sam's.
            assertThat(onNates.get("managedByYou").asBoolean()).isFalse();
            assertThat(find(list(memberToken, memberPersonId), routineId).get("managedByYou").asBoolean()).isTrue();
        }

        @Test
        void anOlderBuildSavingItLeavesFamilyOn() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            // No `family` in the body: what every build before family routines sends.
            save(ownerToken, ownerPersonId, routineId, body("Family Night", null, List.of(
                    row(routine.get("exercises").get(0).get("id").asLong(), exerciseIds.get(0), 100, 10))))
                    .andExpect(status().isOk());
            assertThat(find(list(memberToken, memberPersonId), routineId).get("family").asBoolean()).isTrue();
        }

        @Test
        void whereMembersCantSeeEachOtherNothingIsShared() throws Exception {
            long routineId = natesFamilyRoutine().get("id").asLong();
            jdbc.update("UPDATE accounts SET members_see_everyone = 0 WHERE id = ?", accountId);
            accountAccessService.invalidateAccount(accountId);

            assertThat(find(list(memberToken, memberPersonId), routineId)).isNull();
            mockMvc.perform(get("/api/people/" + memberPersonId + "/routines/" + routineId + "/report")
                            .header("Authorization", bearer(memberToken)))
                    .andExpect(status().isNotFound());
            create(ownerToken, ownerPersonId, body("Another", true, List.of(row(null, exerciseIds.get(0), null, null))))
                    .andExpect(status().isConflict());
        }

        @Test
        void theReportIsTheOpenersOwnRuns() throws Exception {
            long routineId = natesFamilyRoutine().get("id").asLong();
            JsonNode report = json(mockMvc.perform(get("/api/people/" + memberPersonId + "/routines/" + routineId + "/report")
                            .header("Authorization", bearer(memberToken)))
                    .andExpect(status().isOk()));
            assertThat(report.get("timesDone").asInt()).isZero();
        }
    }

    // ── one list, each person's own order (V140) ────────────────────────────────────────────

    @Nested
    @DisplayName("one list, each person's own order")
    class ListOrder {

        private long routineFor(String token, long personId, String name) throws Exception {
            return json(create(token, personId, body(name, null, List.of(row(null, exerciseIds.get(0), null, null))))
                    .andExpect(status().isOk())).get("id").asLong();
        }

        private ResultActions reorder(String token, long personId, List<Long> ids) throws Exception {
            return mockMvc.perform(put("/api/people/" + personId + "/routines/order")
                    .header("Authorization", bearer(token))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of("routineIds", ids))));
        }

        private List<Long> ids(JsonNode list) {
            List<Long> ids = new java.util.ArrayList<>();
            list.forEach(r -> ids.add(r.get("id").asLong()));
            return ids;
        }

        private int positionRows(String where, long id) {
            return jdbc.queryForObject("SELECT COUNT(*) FROM routine_list_positions WHERE " + where + " = ?",
                    Integer.class, id);
        }

        @Test
        void eachPersonPutsAFamilyRoutineWhereTheyWantItWithoutMovingItForAnyoneElse() throws Exception {
            long samsOwn = routineFor(memberToken, memberPersonId, "Sam's Legs");
            long family = natesFamilyRoutine().get("id").asLong();
            long natesOwn = routineFor(ownerToken, ownerPersonId, "Nate's Arms");
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(family, samsOwn);
            assertThat(ids(list(ownerToken, ownerPersonId))).containsExactly(natesOwn, family);

            // Sam moves the family routine to the bottom; Nate's list is untouched.
            reorder(memberToken, memberPersonId, List.of(samsOwn, family)).andExpect(status().isOk());
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(samsOwn, family);
            assertThat(ids(list(ownerToken, ownerPersonId))).containsExactly(natesOwn, family);

            // Nate moves it to the top of his; Sam's stays where Sam put it.
            reorder(ownerToken, ownerPersonId, List.of(family, natesOwn)).andExpect(status().isOk());
            assertThat(ids(list(ownerToken, ownerPersonId))).containsExactly(family, natesOwn);
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(samsOwn, family);
        }

        @Test
        void aNewRoutineGoesAboveTheFamilyRoutinesYouPlaced() throws Exception {
            long samsOwn = routineFor(memberToken, memberPersonId, "Sam's Legs");
            long family = natesFamilyRoutine().get("id").asLong();
            reorder(memberToken, memberPersonId, List.of(samsOwn, family)).andExpect(status().isOk());
            reorder(memberToken, memberPersonId, List.of(family, samsOwn)).andExpect(status().isOk());

            long newest = routineFor(memberToken, memberPersonId, "Sam's Core");
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(newest, family, samsOwn);
        }

        @Test
        void aNewFamilyRoutineGoesAboveEverythingInEveryoneElsesList() throws Exception {
            long samsOwn = routineFor(memberToken, memberPersonId, "Sam's Legs");
            long first = natesFamilyRoutine().get("id").asLong();
            reorder(memberToken, memberPersonId, List.of(samsOwn, first)).andExpect(status().isOk());

            long second = json(create(ownerToken, ownerPersonId, body("Weekend", true,
                    List.of(row(null, exerciseIds.get(0), null, null))))).get("id").asLong();
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(second, samsOwn, first);
        }

        @Test
        void theWholeListMustBeSentFamilyRoutinesIncluded() throws Exception {
            long samsOwn = routineFor(memberToken, memberPersonId, "Sam's Legs");
            long family = natesFamilyRoutine().get("id").asLong();
            reorder(memberToken, memberPersonId, List.of(samsOwn)).andExpect(status().isBadRequest());
            reorder(memberToken, memberPersonId, List.of(samsOwn, family, family)).andExpect(status().isBadRequest());
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(family, samsOwn);
        }

        @Test
        void anOlderBuildArrangingTheListItWasSentStillSaves() throws Exception {
            // Every build before family routines shows the server's list and sends all of it back.
            long family = natesFamilyRoutine().get("id").asLong();
            long a = routineFor(memberToken, memberPersonId, "A");
            long b = routineFor(memberToken, memberPersonId, "B");
            reorder(memberToken, memberPersonId, List.of(a, family, b)).andExpect(status().isOk());
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(a, family, b);
        }

        @Test
        void turningFamilyOffForgetsEveryonesPlaceAndSharingAgainPutsItOnTop() throws Exception {
            long samsOwn = routineFor(memberToken, memberPersonId, "Sam's Legs");
            JsonNode routine = natesFamilyRoutine();
            long family = routine.get("id").asLong();
            reorder(memberToken, memberPersonId, List.of(samsOwn, family)).andExpect(status().isOk());

            List<Map<String, Object>> steps = List.of(
                    row(routine.get("exercises").get(0).get("id").asLong(), exerciseIds.get(0), 100, 10));
            save(ownerToken, ownerPersonId, family, body("Family Night", false, steps)).andExpect(status().isOk());
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(samsOwn);
            assertThat(positionRows("routine_id", family)).isZero();

            save(ownerToken, ownerPersonId, family, body("Family Night", true, steps)).andExpect(status().isOk());
            assertThat(ids(list(memberToken, memberPersonId))).containsExactly(family, samsOwn);
        }

        @Test
        void someoneAddedAfterItWasSharedSeesItOnTopUntilTheyArrangeTheirList() throws Exception {
            long family = natesFamilyRoutine().get("id").asLong();
            long kid = json(mockMvc.perform(post("/api/people").header("Authorization", bearer(ownerToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of("name", "Lily"))))).get("id").asLong();
            long kidsOwn = routineFor(ownerToken, kid, "Lily's Swim");
            assertThat(positionRows("person_id", kid)).isZero();
            assertThat(ids(list(ownerToken, kid))).containsExactly(family, kidsOwn);

            reorder(ownerToken, kid, List.of(kidsOwn, family)).andExpect(status().isOk());
            assertThat(ids(list(ownerToken, kid))).containsExactly(kidsOwn, family);
        }

        @Test
        void deletingTheRoutineOrRemovingThePersonClearsTheirPlaces() throws Exception {
            long kid = json(mockMvc.perform(post("/api/people").header("Authorization", bearer(ownerToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of("name", "Lily"))))).get("id").asLong();
            long first = natesFamilyRoutine().get("id").asLong();
            long second = json(create(ownerToken, ownerPersonId, body("Weekend", true,
                    List.of(row(null, exerciseIds.get(0), null, null))))).get("id").asLong();
            // Sam and Lily each got a place for both when they were shared.
            assertThat(positionRows("routine_id", first)).isEqualTo(2);
            assertThat(positionRows("person_id", kid)).isEqualTo(2);

            mockMvc.perform(delete("/api/people/" + ownerPersonId + "/routines/" + first)
                            .header("Authorization", bearer(ownerToken)))
                    .andExpect(status().isNoContent());
            assertThat(positionRows("routine_id", first)).isZero();

            mockMvc.perform(delete("/api/people/" + kid).header("Authorization", bearer(ownerToken)))
                    .andExpect(status().isNoContent());
            assertThat(positionRows("person_id", kid)).isZero();
            assertThat(positionRows("routine_id", second)).isEqualTo(1); // Sam's
        }
    }

    // ── everyone's own targets ──────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("everyone's own targets")
    class Targets {

        @Test
        void someoneWhoHasntSetATargetGetsTheCreatorsRepsButNeverTheWeight() throws Exception {
            long routineId = natesFamilyRoutine().get("id").asLong();
            JsonNode step = find(list(memberToken, memberPersonId), routineId).get("exercises").get(0);
            assertThat(step.get("targetReps").asInt()).isEqualTo(10);
            assertThat(step.get("targetWeight").isNull()).isTrue();
            assertThat(step.get("ownTarget").asBoolean()).isFalse();

            JsonNode nates = find(list(ownerToken, ownerPersonId), routineId).get("exercises").get(0);
            assertThat(nates.get("targetWeight").decimalValue().intValue()).isEqualTo(100);
            assertThat(nates.get("ownTarget").asBoolean()).isTrue();
        }

        @Test
        void yourTargetsAreYoursAloneAndLeaveTheRoutineAlone() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            long step2 = routine.get("exercises").get(1).get("id").asLong();

            saveTargets(memberToken, memberPersonId, routineId, List.of(target(step1, 40, 8), target(step2, null, 12)))
                    .andExpect(status().isOk());

            JsonNode sams = find(list(memberToken, memberPersonId), routineId).get("exercises");
            assertThat(sams.get(0).get("targetWeight").decimalValue().intValue()).isEqualTo(40);
            assertThat(sams.get(0).get("targetReps").asInt()).isEqualTo(8);
            assertThat(sams.get(0).get("ownTarget").asBoolean()).isTrue();
            assertThat(sams.get(1).get("targetReps").asInt()).isEqualTo(12);

            JsonNode nates = find(list(ownerToken, ownerPersonId), routineId).get("exercises");
            assertThat(nates.get(0).get("targetWeight").decimalValue().intValue()).isEqualTo(100);
            assertThat(nates.get(0).get("targetReps").asInt()).isEqualTo(10);
            assertThat(nates.get(1).get("targetReps").isNull()).isTrue();
        }

        @Test
        void savingTheRoutineWritesOnlyTheSaversTargets() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            long step2 = routine.get("exercises").get(1).get("id").asLong();
            saveTargets(memberToken, memberPersonId, routineId, List.of(target(step1, 40, 8))).andExpect(status().isOk());

            // Nate reorders and changes his own numbers; Sam's stay with their step.
            save(ownerToken, ownerPersonId, routineId, body("Family Night", null, List.of(
                    row(step2, exerciseIds.get(1), null, null),
                    row(step1, exerciseIds.get(0), 105, 9))))
                    .andExpect(status().isOk());

            JsonNode sams = find(list(memberToken, memberPersonId), routineId).get("exercises");
            assertThat(sams.get(1).get("id").asLong()).isEqualTo(step1);
            assertThat(sams.get(1).get("targetWeight").decimalValue().intValue()).isEqualTo(40);
            JsonNode nates = find(list(ownerToken, ownerPersonId), routineId).get("exercises");
            assertThat(nates.get(1).get("targetWeight").decimalValue().intValue()).isEqualTo(105);
        }

        @Test
        void clearingATargetLeavesNone() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            saveTargets(ownerToken, ownerPersonId, routineId, List.of()).andExpect(status().isOk());
            JsonNode step = find(list(ownerToken, ownerPersonId), routineId).get("exercises").get(0);
            assertThat(step.get("id").asLong()).isEqualTo(step1);
            assertThat(step.get("targetReps").isNull()).isTrue();
            assertThat(step.get("ownTarget").asBoolean()).isFalse();
        }

        @Test
        void aStepIdThatIsntTheRoutinesIsSkippedNotRefused() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            saveTargets(memberToken, memberPersonId, routineId, List.of(target(step1, null, 6), target(999_999_999L, null, 5)))
                    .andExpect(status().isOk());
            assertThat(find(list(memberToken, memberPersonId), routineId).get("exercises").get(0).get("targetReps").asInt())
                    .isEqualTo(6);
        }

        @Test
        void aMemberCannotSetSomeoneElsesTargets() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            saveTargets(memberToken, ownerPersonId, routineId, List.of(target(step1, 1, 1)))
                    .andExpect(status().isForbidden());
        }

        @Test
        void copyingAFamilyRoutineGivesAnOrdinaryRoutineWithYourOwnNumbers() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            saveTargets(memberToken, memberPersonId, routineId, List.of(target(step1, 40, 8))).andExpect(status().isOk());

            JsonNode copies = json(mockMvc.perform(post("/api/people/" + memberPersonId + "/routines/" + routineId + "/copy")
                            .header("Authorization", bearer(memberToken))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(memberPersonId)))))
                    .andExpect(status().isOk()));
            JsonNode copy = copies.get(0);
            assertThat(copy.get("family").asBoolean()).isFalse();
            assertThat(copy.get("name").asText()).isEqualTo("Family Night (copy)");
            assertThat(copy.get("exercises").get(0).get("targetWeight").decimalValue().intValue()).isEqualTo(40);
            // Never the creator's weight on the step Sam had no target for.
            assertThat(copy.get("exercises").get(1).get("targetWeight").isNull()).isTrue();
            assertThat(find(list(ownerToken, ownerPersonId), copy.get("id").asLong())).isNull();
        }

        @Test
        void aTrainersAssignedProgramCarriesItsTargetsToTheClient() throws Exception {
            long template = json(create(ownerToken, ownerPersonId, body("Program", null,
                    List.of(row(null, exerciseIds.get(0), 135, 5))))).get("id").asLong();
            JsonNode copies = json(mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + template + "/copy")
                            .header("Authorization", bearer(ownerToken))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(memberPersonId)))))
                    .andExpect(status().isOk()));
            JsonNode step = find(list(memberToken, memberPersonId), copies.get(0).get("id").asLong()).get("exercises").get(0);
            assertThat(step.get("targetWeight").decimalValue().intValue()).isEqualTo(135);
            assertThat(step.get("targetReps").asInt()).isEqualTo(5);
            assertThat(step.get("ownTarget").asBoolean()).isTrue();
        }

        @Test
        void removingAPersonTakesTheirTargetsOnOtherPeoplesRoutines() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            // A third person with no login, whose targets Nate sets.
            long kid = json(mockMvc.perform(post("/api/people").header("Authorization", bearer(ownerToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of("name", "Lily"))))).get("id").asLong();
            saveTargets(ownerToken, kid, routineId, List.of(target(step1, null, 5))).andExpect(status().isOk());
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_step_targets WHERE person_id = ?", Integer.class, kid))
                    .isEqualTo(1);

            mockMvc.perform(delete("/api/people/" + kid).header("Authorization", bearer(ownerToken)))
                    .andExpect(status().isNoContent());
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_step_targets WHERE person_id = ?", Integer.class, kid))
                    .isZero();
        }
    }

    @Test
    void aFamilyRoutineWhoseCreatorIsUnknownStaysWithItsOwnPersonAndTheOwner() throws Exception {
        // A null stamp is what a removed login leaves (AccountDeletionService clears it). Nobody is
        // named, and the routine is still changeable by its own person and the owner.
        earlyAccess(true);
        long routineId = json(create(memberToken, memberPersonId, body("Orphan", true,
                List.of(row(null, exerciseIds.get(0), null, null))))).get("id").asLong();
        jdbc.update("UPDATE routines SET created_by_user_id = NULL WHERE id = ?", routineId);

        JsonNode onNates = find(list(ownerToken, ownerPersonId), routineId);
        assertThat(onNates.get("managedByName").isNull()).isTrue();
        assertThat(onNates.get("editable").asBoolean()).isTrue();
        assertThat(find(list(memberToken, memberPersonId), routineId).get("editable").asBoolean()).isTrue();
    }
}
