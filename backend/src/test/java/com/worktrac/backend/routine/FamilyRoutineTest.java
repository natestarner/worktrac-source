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
        void clearingATargetLeavesTheRoutines() throws Exception {
            JsonNode routine = natesFamilyRoutine();
            long routineId = routine.get("id").asLong();
            long step1 = routine.get("exercises").get(0).get("id").asLong();
            saveTargets(ownerToken, ownerPersonId, routineId, List.of()).andExpect(status().isOk());
            JsonNode step = find(list(ownerToken, ownerPersonId), routineId).get("exercises").get(0);
            assertThat(step.get("id").asLong()).isEqualTo(step1);
            // The routine's own sets and reps stay, whoever clears theirs.
            assertThat(step.get("targetReps").asInt()).isEqualTo(10);
            assertThat(step.get("targetWeight").isNull()).isTrue();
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

    // ── a different target each round (V176) ───────────────────────────────────────────────

    @Nested
    @DisplayName("a different target for each round")
    class TargetSets {

        private Map<String, Object> set(Number weight, Integer reps) {
            Map<String, Object> set = target(0, weight, reps);
            set.remove("stepId");
            return set;
        }

        @SafeVarargs
        private Map<String, Object> withSets(Map<String, Object> row, Map<String, Object>... sets) {
            Map<String, Object> copy = new HashMap<>(row);
            copy.put("targetSets", List.of(sets));
            return copy;
        }

        /** Nate's two steps, the first at 95 x 12, 115 x 10, 135 x 8. */
        private JsonNode pyramid(Boolean family) throws Exception {
            earlyAccess(true);
            return json(create(ownerToken, ownerPersonId, body("Pyramid", family, List.of(
                    withSets(row(null, exerciseIds.get(0), 95, 12), set(95, 12), set(115, 10), set(135, 8)),
                    row(null, exerciseIds.get(1), 50, 10))))
                    .andExpect(status().isOk()));
        }

        private JsonNode step(String token, long personId, long routineId, int index) throws Exception {
            return find(list(token, personId), routineId).get("exercises").get(index);
        }

        private String text(JsonNode step) {
            StringBuilder out = new StringBuilder();
            for (JsonNode set : step.get("targetSets")) {
                out.append(set.get("targetWeight").isNull() ? "-" : set.get("targetWeight").decimalValue().intValue())
                        .append('x').append(set.get("targetReps").isNull() ? "-" : set.get("targetReps").asInt())
                        .append(' ');
            }
            return out.toString().trim();
        }

        @Test
        void everyRoundIsKeptAndTheFirstIsTheStepsOwnTarget() throws Exception {
            long id = pyramid(null).get("id").asLong();
            JsonNode first = step(ownerToken, ownerPersonId, id, 0);
            assertThat(text(first)).isEqualTo("95x12 115x10 135x8");
            assertThat(first.get("targetWeight").decimalValue().intValue()).isEqualTo(95);
            assertThat(first.get("targetReps").asInt()).isEqualTo(12);
            assertThat(step(ownerToken, ownerPersonId, id, 1).get("targetSets").isNull()).isTrue();
        }

        @Test
        void roundsAreChangedAddedAndTakenAway() throws Exception {
            JsonNode made = pyramid(null);
            long id = made.get("id").asLong();
            long stepId = made.get("exercises").get(0).get("id").asLong();
            Map<String, Object> row = row(stepId, exerciseIds.get(0), 100, 12);
            save(ownerToken, ownerPersonId, id, body("Pyramid", null,
                    List.of(withSets(row, set(100, 12), set(null, 9), set(null, null), set(140, null)))))
                    .andExpect(status().isOk());
            assertThat(text(step(ownerToken, ownerPersonId, id, 0))).isEqualTo("100x12 -x9 -x- 140x-");

            save(ownerToken, ownerPersonId, id, body("Pyramid", null, List.of(withSets(row, set(100, 12), set(110, 9)))))
                    .andExpect(status().isOk());
            assertThat(text(step(ownerToken, ownerPersonId, id, 0))).isEqualTo("100x12 110x9");

            // An empty list is one target for every round.
            save(ownerToken, ownerPersonId, id, body("Pyramid", null, List.of(withSets(row))))
                    .andExpect(status().isOk());
            assertThat(step(ownerToken, ownerPersonId, id, 0).get("targetSets").isNull()).isTrue();
            assertThat(step(ownerToken, ownerPersonId, id, 0).get("targetWeight").decimalValue().intValue()).isEqualTo(100);
        }

        @Test
        void anOlderAppsSaveKeepsTheRoundsUnlessItChangedThatStepsTarget() throws Exception {
            JsonNode made = pyramid(null);
            long id = made.get("id").asLong();
            long step1 = made.get("exercises").get(0).get("id").asLong();
            long step2 = made.get("exercises").get(1).get("id").asLong();
            save(ownerToken, ownerPersonId, id, body("Renamed", null, List.of(
                    row(step2, exerciseIds.get(1), 55, 10), row(step1, exerciseIds.get(0), 95, 12))))
                    .andExpect(status().isOk());
            assertThat(text(step(ownerToken, ownerPersonId, id, 1))).isEqualTo("95x12 115x10 135x8");

            save(ownerToken, ownerPersonId, id, body("Renamed", null, List.of(row(step1, exerciseIds.get(0), 105, 12))))
                    .andExpect(status().isOk());
            JsonNode changed = step(ownerToken, ownerPersonId, id, 0);
            assertThat(changed.get("targetSets").isNull()).isTrue();
            assertThat(changed.get("targetWeight").decimalValue().intValue()).isEqualTo(105);
        }

        @Test
        void aBlankFirstRoundIsKeptByAnOlderAppToo() throws Exception {
            earlyAccess(true);
            JsonNode made = json(create(ownerToken, ownerPersonId, body("Later", null, List.of(
                    withSets(row(null, exerciseIds.get(0), null, null), set(null, null), set(60, 8))))));
            long id = made.get("id").asLong();
            long stepId = made.get("exercises").get(0).get("id").asLong();
            assertThat(text(step(ownerToken, ownerPersonId, id, 0))).isEqualTo("-x- 60x8");
            save(ownerToken, ownerPersonId, id, body("Later", null, List.of(row(stepId, exerciseIds.get(0), null, null))))
                    .andExpect(status().isOk());
            assertThat(text(step(ownerToken, ownerPersonId, id, 0))).isEqualTo("-x- 60x8");
        }

        @Test
        void eachPersonHasTheirOwnRoundsOnAFamilyRoutine() throws Exception {
            JsonNode made = pyramid(true);
            long id = made.get("id").asLong();
            long stepId = made.get("exercises").get(0).get("id").asLong();
            // Sam has none: Nate's reps as a hint, never Nate's rounds.
            JsonNode before = step(memberToken, memberPersonId, id, 0);
            assertThat(before.get("ownTarget").asBoolean()).isFalse();
            assertThat(before.get("targetSets").isNull()).isTrue();

            saveTargets(memberToken, memberPersonId, id,
                    List.of(withSets(target(stepId, 30, 10), set(30, 10), set(35, 8)))).andExpect(status().isOk());
            assertThat(text(step(memberToken, memberPersonId, id, 0))).isEqualTo("30x10 35x8");
            assertThat(text(step(ownerToken, ownerPersonId, id, 0))).isEqualTo("95x12 115x10 135x8");

            // An older app's targets save, unchanged, keeps them.
            saveTargets(memberToken, memberPersonId, id, List.of(target(stepId, 30, 10))).andExpect(status().isOk());
            assertThat(text(step(memberToken, memberPersonId, id, 0))).isEqualTo("30x10 35x8");
        }

        @Test
        void aCopyCarriesTheRounds() throws Exception {
            long id = pyramid(null).get("id").asLong();
            JsonNode copies = json(mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + id + "/copy")
                            .header("Authorization", bearer(ownerToken))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(memberPersonId)))))
                    .andExpect(status().isOk()));
            long copyId = copies.get(0).get("id").asLong();
            assertThat(text(step(memberToken, memberPersonId, copyId, 0))).isEqualTo("95x12 115x10 135x8");
        }

        private Map<String, Object> withCount(Map<String, Object> row, Integer count) {
            Map<String, Object> copy = new HashMap<>(row);
            copy.put("targetSetCount", count);
            return copy;
        }

        @Test
        void aNumberOfSetsIsKeptOnItsOwnAndByAnOlderApp() throws Exception {
            earlyAccess(true);
            JsonNode made = json(create(ownerToken, ownerPersonId, body("Sets", null, List.of(
                    withCount(row(null, exerciseIds.get(0), 55, 8), 3),
                    withCount(row(null, exerciseIds.get(1), null, null), 4)))));
            long id = made.get("id").asLong();
            long step1 = made.get("exercises").get(0).get("id").asLong();
            long step2 = made.get("exercises").get(1).get("id").asLong();
            assertThat(step(ownerToken, ownerPersonId, id, 0).get("targetSetCount").asInt()).isEqualTo(3);
            assertThat(step(ownerToken, ownerPersonId, id, 1).get("targetSetCount").asInt()).isEqualTo(4);
            assertThat(step(ownerToken, ownerPersonId, id, 1).get("ownTarget").asBoolean()).isTrue();

            // A build that doesn't know the number: a rename keeps it, and so does another weight.
            save(ownerToken, ownerPersonId, id, body("Renamed", null, List.of(
                    row(step1, exerciseIds.get(0), 60, 8), row(step2, exerciseIds.get(1), null, null))))
                    .andExpect(status().isOk());
            assertThat(step(ownerToken, ownerPersonId, id, 0).get("targetSetCount").asInt()).isEqualTo(3);
            assertThat(step(ownerToken, ownerPersonId, id, 1).get("targetSetCount").asInt()).isEqualTo(4);

            // It took the target away: nothing is left behind it.
            save(ownerToken, ownerPersonId, id, body("Renamed", null, List.of(
                    row(step1, exerciseIds.get(0), null, null), withCount(row(step2, exerciseIds.get(1), null, null), 0))))
                    .andExpect(status().isOk());
            assertThat(step(ownerToken, ownerPersonId, id, 0).get("targetSetCount").isNull()).isTrue();
            assertThat(step(ownerToken, ownerPersonId, id, 1).get("targetSetCount").isNull()).isTrue();
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_step_targets WHERE routine_exercise_id IN (?, ?)",
                    Integer.class, step1, step2)).isZero();
        }

        @Test
        void aNumberOfSetsIsNobodyElsesAndGoesWithACopy() throws Exception {
            earlyAccess(true);
            JsonNode made = json(create(ownerToken, ownerPersonId, body("Shared", true, List.of(
                    withCount(row(null, exerciseIds.get(0), 55, 8), 3)))));
            long id = made.get("id").asLong();
            long stepId = made.get("exercises").get(0).get("id").asLong();
            assertThat(step(memberToken, memberPersonId, id, 0).get("targetSetCount").isNull()).isTrue();
            saveTargets(memberToken, memberPersonId, id, List.of(withCount(target(stepId, 20, 12), 2)))
                    .andExpect(status().isOk());
            assertThat(step(memberToken, memberPersonId, id, 0).get("targetSetCount").asInt()).isEqualTo(2);
            assertThat(step(ownerToken, ownerPersonId, id, 0).get("targetSetCount").asInt()).isEqualTo(3);

            long own = json(create(ownerToken, ownerPersonId, body("Mine", null, List.of(
                    withCount(row(null, exerciseIds.get(0), 55, 8), 3))))).get("id").asLong();
            long copyId = json(mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + own + "/copy")
                            .header("Authorization", bearer(ownerToken))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(memberPersonId))))))
                    .get(0).get("id").asLong();
            assertThat(step(memberToken, memberPersonId, copyId, 0).get("targetSetCount").asInt()).isEqualTo(3);
        }

        @Test
        void aRunKeepsTheTargetAsItWasOnTheDay() throws Exception {
            earlyAccess(true);
            JsonNode made = json(create(ownerToken, ownerPersonId, body("Day", null, List.of(
                    withCount(withSets(row(null, exerciseIds.get(0), 45, 12), set(45, 12), set(55, 10)), 2),
                    row(null, exerciseIds.get(1), null, null)))));
            long id = made.get("id").asLong();
            long step1 = made.get("exercises").get(0).get("id").asLong();
            String key = UUID.randomUUID().toString();
            logInRun(id, key, step1);
            mockMvc.perform(put("/api/people/" + ownerPersonId + "/routine-runs/" + key + "/end")
                    .header("Authorization", bearer(ownerToken))).andExpect(status().isNoContent());

            save(ownerToken, ownerPersonId, id, body("Day", null, List.of(
                    withCount(withSets(row(step1, exerciseIds.get(0), 100, 5)), 5)))).andExpect(status().isOk());
            logInRun(id, key, step1);

            List<Map<String, Object>> kept = jdbc.queryForList("SELECT t.routine_step_id, t.position, t.set_count, "
                    + "t.target_weight, t.target_reps, t.target_unit FROM routine_run_targets t "
                    + "JOIN routine_runs r ON r.id = t.routine_run_id WHERE r.client_key = ? ORDER BY t.position", key);
            assertThat(kept).hasSize(2);
            assertThat(kept).allSatisfy(row -> {
                assertThat(((Number) row.get("routine_step_id")).longValue()).isEqualTo(step1);
                assertThat(row.get("set_count")).isEqualTo(2);
                assertThat(row.get("target_unit")).isEqualTo("lb");
            });
            assertThat(kept.stream().map(row -> ((java.math.BigDecimal) row.get("target_weight")).intValue() + "x"
                    + row.get("target_reps")).toList()).containsExactly("45x12", "55x10");
        }

        private void logInRun(long routineId, String key, long stepId) throws Exception {
            mockMvc.perform(post("/api/people/" + ownerPersonId + "/live-sets")
                            .header("Authorization", bearer(ownerToken))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("exerciseId", exerciseIds.get(0), "weight", 45,
                                    "reps", 12, "idempotencyKey", UUID.randomUUID().toString(),
                                    "routineRun", Map.of("key", key, "routineId", routineId, "routineName", "Day", "stepId", stepId)))))
                    .andExpect(status().isOk());
        }

        @Test
        void aNumberNoTargetCanBeIsRefused() throws Exception {
            earlyAccess(true);
            for (Map<String, Object> bad : List.of(set(-5, 10), set(100000, 10), set(50, 0))) {
                create(ownerToken, ownerPersonId, body("Bad", null, List.of(
                        withSets(row(null, exerciseIds.get(0), 50, 10), set(50, 10), bad))))
                        .andExpect(status().isBadRequest());
            }
        }

        @Test
        void removingTheRoutineTakesTheRoundsWithIt() throws Exception {
            long id = pyramid(null).get("id").asLong();
            String count = """
                    SELECT COUNT(*) FROM routine_step_target_sets s
                    JOIN routine_step_targets t ON t.id = s.step_target_id WHERE t.person_id = ?""";
            assertThat(jdbc.queryForObject(count, Integer.class, ownerPersonId)).isEqualTo(2);
            mockMvc.perform(delete("/api/people/" + ownerPersonId + "/routines/" + id)
                    .header("Authorization", bearer(ownerToken))).andExpect(status().is2xxSuccessful());
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_step_target_sets s WHERE NOT EXISTS "
                    + "(SELECT 1 FROM routine_step_targets t WHERE t.id = s.step_target_id)", Integer.class)).isZero();
            assertThat(jdbc.queryForObject(count, Integer.class, ownerPersonId)).isZero();
        }
    }

    // ── it belongs to the account's primary person (V175) ───────────────────────────────────

    @Nested
    @DisplayName("every family routine belongs to the account holder")
    class Ownership {

        private long lily;

        @BeforeEach
        void aKidWithNoLogin() throws Exception {
            earlyAccess(true);
            lily = addPerson("Lily");
        }

        private long addPerson(String name) throws Exception {
            return json(mockMvc.perform(post("/api/people").header("Authorization", bearer(ownerToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of("name", name))))).get("id").asLong();
        }

        private long madeBy(String token, long personId, String name, Boolean family) throws Exception {
            return json(create(token, personId, body(name, family, List.of(
                    row(null, exerciseIds.get(0), 50, 12), row(null, exerciseIds.get(1), null, null))))
                    .andExpect(status().isOk())).get("id").asLong();
        }

        private long ownerOf(long routineId) {
            return jdbc.queryForObject("SELECT person_id FROM routines WHERE id = ?", Long.class, routineId);
        }

        private List<String> names(JsonNode list) {
            List<String> names = new java.util.ArrayList<>();
            list.forEach(r -> names.add(r.get("name").asText()));
            return names;
        }

        private void remove(long personId) throws Exception {
            mockMvc.perform(delete("/api/people/" + personId).header("Authorization", bearer(ownerToken)))
                    .andExpect(status().isNoContent());
        }

        private List<Map<String, Object>> sameSteps(long routineId, Number weight, Integer reps) throws Exception {
            JsonNode steps = find(list(ownerToken, ownerPersonId), routineId).get("exercises");
            return List.of(row(steps.get(0).get("id").asLong(), exerciseIds.get(0), weight, reps),
                    row(steps.get(1).get("id").asLong(), exerciseIds.get(1), null, null));
        }

        @Test
        void removingThePersonItWasMadeForLeavesItWithEveryoneTargetsAndAll() throws Exception {
            long personal = madeBy(ownerToken, lily, "Lily's Own", null);
            long routineId = madeBy(ownerToken, lily, "Family Night", true);
            assertThat(ownerOf(routineId)).isEqualTo(ownerPersonId);
            long step1 = find(list(memberToken, memberPersonId), routineId).get("exercises").get(0).get("id").asLong();
            saveTargets(memberToken, memberPersonId, routineId, List.of(target(step1, 40, 8))).andExpect(status().isOk());

            remove(lily);

            // Sam's own numbers, and for Nate, who set none, the reps it was planned with.
            JsonNode sams = find(list(memberToken, memberPersonId), routineId).get("exercises").get(0);
            assertThat(sams.get("targetWeight").decimalValue().intValue()).isEqualTo(40);
            JsonNode nates = find(list(ownerToken, ownerPersonId), routineId).get("exercises").get(0);
            assertThat(nates.get("targetReps").asInt()).isEqualTo(12);
            assertThat(nates.get("ownTarget").asBoolean()).isFalse();
            // Her own personal routine goes with her.
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routines WHERE id = ?", Integer.class, personal)).isZero();
        }

        @Test
        void oneStillBelongingToTheRemovedPersonMovesFirst() throws Exception {
            // What V175 leaves alone: a household whose members couldn't see each other.
            long routineId = madeBy(ownerToken, lily, "Family Night", true);
            jdbc.update("UPDATE routines SET person_id = ? WHERE id = ?", lily, routineId);
            remove(lily);
            assertThat(ownerOf(routineId)).isEqualTo(ownerPersonId);
            assertThat(find(list(memberToken, memberPersonId), routineId)).isNotNull();
        }

        @Test
        void sharingAnExistingRoutineMovesNobodysList() throws Exception {
            long shared = madeBy(memberToken, memberPersonId, "Sam's Circuit", null);
            madeBy(memberToken, memberPersonId, "Sam's Legs", null);
            madeBy(ownerToken, ownerPersonId, "Nate's Arms", null);

            save(memberToken, memberPersonId, shared, body("Sam's Circuit", true, List.of(
                    row(null, exerciseIds.get(0), 50, 12), row(null, exerciseIds.get(1), null, null))))
                    .andExpect(status().isOk());

            assertThat(ownerOf(shared)).isEqualTo(ownerPersonId);
            assertThat(names(list(memberToken, memberPersonId))).containsExactly("Sam's Legs", "Sam's Circuit");
            assertThat(names(list(ownerToken, ownerPersonId))).containsExactly("Sam's Circuit", "Nate's Arms");
            // Sam made it, so Sam still manages it, and Sam's reps are what others are shown.
            JsonNode sams = find(list(memberToken, memberPersonId), shared);
            assertThat(sams.get("editable").asBoolean()).isTrue();
            assertThat(sams.get("exercises").get(0).get("ownTarget").asBoolean()).isTrue();
            assertThat(find(list(ownerToken, ownerPersonId), shared).get("exercises").get(0).get("targetReps").asInt())
                    .isEqualTo(12);
        }

        @Test
        void turningFamilyOffGivesItToWhoeversListItWasTurnedOffFrom() throws Exception {
            long routineId = madeBy(memberToken, memberPersonId, "Sam's Circuit", true);
            madeBy(memberToken, memberPersonId, "Sam's Legs", null);

            save(memberToken, memberPersonId, routineId, body("Sam's Circuit", false, sameSteps(routineId, 50, 12)))
                    .andExpect(status().isOk());

            assertThat(ownerOf(routineId)).isEqualTo(memberPersonId);
            assertThat(names(list(memberToken, memberPersonId))).containsExactly("Sam's Legs", "Sam's Circuit");
            assertThat(find(list(ownerToken, ownerPersonId), routineId)).isNull();
            assertThat(find(list(memberToken, memberPersonId), routineId).get("editable").asBoolean()).isTrue();
        }

        @Test
        void havingItMadeInYourListDoesntMakeItYoursToChange() throws Exception {
            long routineId = madeBy(ownerToken, memberPersonId, "Family Night", true);
            assertThat(find(list(memberToken, memberPersonId), routineId).get("editable").asBoolean()).isFalse();
            save(memberToken, memberPersonId, routineId, body("Renamed", null, sameSteps(routineId, null, null)))
                    .andExpect(status().isForbidden());
        }

        @Test
        void onlyTheMakersOwnRepsBecomeEveryonesAndAPlannedStepKeepsItsOwn() throws Exception {
            long routineId = madeBy(memberToken, memberPersonId, "Sam's Circuit", true);
            // Nate, who may change it, saves his own number: Lily keeps seeing Sam's.
            save(ownerToken, ownerPersonId, routineId, body("Sam's Circuit", null, sameSteps(routineId, 100, 5)))
                    .andExpect(status().isOk());
            assertThat(find(list(ownerToken, lily), routineId).get("exercises").get(0).get("targetReps").asInt()).isEqualTo(12);
            // Sam changes theirs, and it follows.
            save(memberToken, memberPersonId, routineId, body("Sam's Circuit", null, sameSteps(routineId, 50, 15)))
                    .andExpect(status().isOk());
            assertThat(find(list(ownerToken, lily), routineId).get("exercises").get(0).get("targetReps").asInt()).isEqualTo(15);
            assertThat(find(list(ownerToken, ownerPersonId), routineId).get("exercises").get(0).get("targetReps").asInt()).isEqualTo(5);
        }

        @Test
        void whoeverMadeItIsWhoCanShareItAndWhoseNameTheLinkCarries() throws Exception {
            long routineId = madeBy(memberToken, memberPersonId, "Sam's Circuit", true);
            assertThat(find(list(memberToken, memberPersonId), routineId).get("canShare").asBoolean()).isTrue();
            assertThat(find(list(ownerToken, ownerPersonId), routineId).get("canShare").asBoolean()).isFalse();
            mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + routineId + "/share")
                            .header("Authorization", bearer(ownerToken)))
                    .andExpect(status().isForbidden());
            String code = json(mockMvc.perform(post("/api/people/" + memberPersonId + "/routines/" + routineId + "/share")
                            .header("Authorization", bearer(memberToken)))
                    .andExpect(status().isOk())).get("code").asText();
            JsonNode page = json(mockMvc.perform(get("/api/shared/" + code)).andExpect(status().isOk()));
            assertThat(page.toString()).contains("Sam").doesNotContain("Nate");
            // Sam opening their own link has it already.
            JsonNode added = json(mockMvc.perform(post("/api/shared/" + code + "/add")
                    .header("Authorization", bearer(memberToken)).contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of("personId", memberPersonId))))
                    .andExpect(status().isOk()));
            assertThat(added.get("alreadyHad").asBoolean()).isTrue();
        }

        @Test
        void itsMakerKeepsItWhenTheHouseholdStopsSeeingEachOther() throws Exception {
            long routineId = madeBy(memberToken, memberPersonId, "Sam's Circuit", true);
            long natesOwn = madeBy(ownerToken, ownerPersonId, "Family Night", true);
            jdbc.update("UPDATE accounts SET members_see_everyone = 0 WHERE id = ?", accountId);
            accountAccessService.invalidateAccount(accountId);
            assertThat(names(list(memberToken, memberPersonId))).containsExactly("Sam's Circuit");
            assertThat(find(list(memberToken, memberPersonId), natesOwn)).isNull();
            assertThat(find(list(memberToken, memberPersonId), routineId).get("editable").asBoolean()).isTrue();
        }

        // V175 itself, on routines put back the way they were stored before it: every list, order, target
        // and right to edit has to read the same after it as before, for everyone.
        @Test
        void movingTheExistingOnesChangesNothingAnyoneSees() throws Exception {
            long sams = madeBy(memberToken, memberPersonId, "Sam's Circuit", true);
            long lilys = madeBy(ownerToken, lily, "Lily's Swim", true);
            long unplaced = madeBy(ownerToken, lily, "Lily's Second", true);
            long unplacedToo = madeBy(ownerToken, lily, "Lily's Third", true);
            long nates = madeBy(ownerToken, ownerPersonId, "Family Night", true);
            madeBy(ownerToken, ownerPersonId, "Nate's Arms", null);
            madeBy(memberToken, memberPersonId, "Sam's Legs", null);
            putBack(sams, memberPersonId);
            putBack(lilys, lily);
            putBack(unplaced, lily);
            putBack(unplacedToo, lily);
            jdbc.update("DELETE FROM routine_list_positions WHERE person_id = ? AND routine_id IN (?, ?)",
                    ownerPersonId, unplaced, unplacedToo);
            // Nate's own numbers on Sam's; Lily's cleared on hers, so nobody is shown any there.
            long samStep = find(list(ownerToken, ownerPersonId), sams).get("exercises").get(0).get("id").asLong();
            saveTargets(ownerToken, ownerPersonId, sams, List.of(target(samStep, 90, 6))).andExpect(status().isOk());
            jdbc.update("DELETE FROM routine_step_targets WHERE person_id = ? AND routine_exercise_id IN "
                    + "(SELECT id FROM routine_exercises WHERE routine_id = ?)", lily, lilys);
            // What the old code showed there: nothing. A stale number in the column has to go.
            jdbc.update("UPDATE routine_exercises SET target_reps = NULL WHERE routine_id = ?", lilys);

            Map<Long, List<String>> before = whatEveryoneSees();
            jdbc.update("UPDATE routine_exercises SET target_reps = 99 WHERE routine_id IN (?, ?, ?)", sams, lilys, nates);

            runMigration();

            assertThat(whatEveryoneSees()).isEqualTo(before);
            for (long routineId : List.of(sams, lilys, unplaced, unplacedToo, nates)) {
                assertThat(ownerOf(routineId)).isEqualTo(ownerPersonId);
                assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_list_positions WHERE routine_id = ? "
                        + "AND person_id = ?", Integer.class, routineId, ownerPersonId)).isZero();
            }
        }

        @Test
        void aHouseholdWhoseMembersCantSeeEachOtherIsLeftAsItIs() throws Exception {
            long routineId = madeBy(memberToken, memberPersonId, "Sam's Circuit", true);
            putBack(routineId, memberPersonId);
            jdbc.update("UPDATE accounts SET members_see_everyone = 0 WHERE id = ?", accountId);
            runMigration();
            assertThat(ownerOf(routineId)).isEqualTo(memberPersonId);
        }

        // As a family routine was stored before V175: its person's place on the routine, everyone
        // else's (the primary person's included) in a row.
        private void putBack(long routineId, long personId) {
            int primarysPlace = jdbc.queryForObject("SELECT sort_order FROM routines WHERE id = ?", Integer.class, routineId);
            int place = jdbc.queryForObject("SELECT sort_order FROM routine_list_positions WHERE routine_id = ? AND person_id = ?",
                    Integer.class, routineId, personId);
            jdbc.update("DELETE FROM routine_list_positions WHERE routine_id = ? AND person_id = ?", routineId, personId);
            jdbc.update("INSERT INTO routine_list_positions (person_id, routine_id, sort_order) VALUES (?, ?, ?)",
                    ownerPersonId, routineId, primarysPlace);
            jdbc.update("UPDATE routines SET person_id = ?, sort_order = ? WHERE id = ?", personId, place, routineId);
        }

        private void runMigration() {
            jdbc.execute((java.sql.Connection connection) -> {
                org.springframework.jdbc.datasource.init.ScriptUtils.executeSqlScript(connection,
                        new org.springframework.core.io.ClassPathResource(
                                "db/migration/V175__give_family_routines_to_the_account_holder.sql"));
                return null;
            });
        }

        private Map<Long, List<String>> whatEveryoneSees() throws Exception {
            Map<Long, List<String>> seen = new HashMap<>();
            for (long personId : List.of(ownerPersonId, memberPersonId, lily)) {
                List<String> rows = new java.util.ArrayList<>();
                list(ownerToken, personId).forEach(r -> rows.add(r.get("name").asText() + r.get("exercises")
                        + r.get("managedByName") + r.get("editable")));
                seen.put(personId, rows);
            }
            List<String> samsOwnLogin = new java.util.ArrayList<>();
            list(memberToken, memberPersonId).forEach(r -> samsOwnLogin.add(r.get("name").asText() + r.get("editable")
                    + r.get("canShare")));
            seen.put(-1L, samsOwnLogin);
            return seen;
        }
    }

    @Test
    void aFamilyRoutineWhoseCreatorIsUnknownIsTheOwnersToChange() throws Exception {
        // A null stamp is what a removed login leaves (AccountDeletionService clears it). Nobody is
        // named, and nobody in the household but the owner (and a Trusted login) may change it.
        earlyAccess(true);
        long routineId = json(create(memberToken, memberPersonId, body("Orphan", true,
                List.of(row(null, exerciseIds.get(0), null, null))))).get("id").asLong();
        jdbc.update("UPDATE routines SET created_by_user_id = NULL WHERE id = ?", routineId);

        JsonNode onNates = find(list(ownerToken, ownerPersonId), routineId);
        assertThat(onNates.get("managedByName").isNull()).isTrue();
        assertThat(onNates.get("editable").asBoolean()).isTrue();
        assertThat(find(list(memberToken, memberPersonId), routineId).get("editable").asBoolean()).isFalse();
    }
}
