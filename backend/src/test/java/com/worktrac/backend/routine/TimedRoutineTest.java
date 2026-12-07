package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Timed routines in the builder (phase 3 of the timed and family routines plan): the routine's type,
 * each step's shared settings (Countdown or Until done, time, rest after, step note), the early-access
 * gate, older app builds keeping what they don't send, and copies keeping everything.
 *
 * <p>A household of Nate (the owner) and Sam (a member with their own login), on Plus.
 */
@AutoConfigureMockMvc
class TimedRoutineTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, TimedRoutineTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String ownerEmail;
    private String ownerToken;
    private String memberToken;
    private long ownerPersonId;
    private long memberPersonId;
    private List<Long> exerciseIds;

    @BeforeEach
    void setUpHousehold() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerEmail = "timed-owner-" + suffix + "@example.com";
        String memberEmail = "timed-member-" + suffix + "@example.com";
        ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate")
                .get("token").asText();
        JsonNode me = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(ownerToken))));
        ownerPersonId = me.get("people").get(0).get("id").asLong();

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
        exerciseIds = List.of(exercises.get(0).get("id").asLong(), exercises.get(1).get("id").asLong(),
                exercises.get(2).get("id").asLong());
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private void earlyAccess(String feature, boolean on) throws Exception {
        mockMvc.perform(post("/api/auth/test/early-access").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", ownerEmail).param("feature", feature)
                        .param("enabled", String.valueOf(on)))
                .andExpect(status().isNoContent());
    }

    /** One step as the current app sends it: its settings, and optionally its own targets. */
    private static Map<String, Object> step(Long stepId, long exerciseId, String mode, Integer duration,
                                            Integer rest, String note) {
        Map<String, Object> row = new HashMap<>();
        if (stepId != null) {
            row.put("id", stepId);
        }
        row.put("exerciseId", exerciseId);
        row.put("stepMode", mode);
        row.put("durationSeconds", duration);
        row.put("restAfterSeconds", rest);
        row.put("note", note);
        return row;
    }

    /** One step as an app build from before phase 3 sends it: no settings at all. */
    private static Map<String, Object> legacyStep(Long stepId, long exerciseId) {
        Map<String, Object> row = new HashMap<>();
        if (stepId != null) {
            row.put("id", stepId);
        }
        row.put("exerciseId", exerciseId);
        return row;
    }

    private static Map<String, Object> withTargets(Map<String, Object> row, Number weight, Integer reps) {
        if (weight != null) {
            row.put("targetWeight", weight);
            row.put("targetUnit", "lb");
        }
        if (reps != null) {
            row.put("targetReps", reps);
        }
        return row;
    }

    private static Map<String, Object> body(String name, String routineType, Boolean family, List<Map<String, Object>> rows) {
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("exercises", rows);
        if (routineType != null) {
            body.put("routineType", routineType);
        }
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

    private JsonNode reload(long routineId) throws Exception {
        return find(list(ownerToken, ownerPersonId), routineId);
    }

    /**
     * Nate's timed routine "Intervals": a 5:00 Countdown with 1:00 rest and a note, a 0:30 Countdown,
     * and an Until done step at 100 lb x 10 for Nate.
     */
    private JsonNode intervals() throws Exception {
        earlyAccess("timed_routines", true);
        return json(create(ownerToken, ownerPersonId, body("Intervals", "timed", null, List.of(
                step(null, exerciseIds.get(0), "countdown", 300, 60, "Easy pace"),
                step(null, exerciseIds.get(1), "countdown", 30, null, null),
                withTargets(step(null, exerciseIds.get(2), "until_done", null, 30, null), 100, 10))))
                .andExpect(status().isOk()));
    }

    private static void assertStep(JsonNode step, String mode, Integer duration, Integer rest, String note) {
        assertThat(step.get("stepMode").isNull() ? null : step.get("stepMode").asText()).isEqualTo(mode);
        assertThat(step.get("durationSeconds").isNull() ? null : step.get("durationSeconds").asInt()).isEqualTo(duration);
        assertThat(step.get("restAfterSeconds").isNull() ? null : step.get("restAfterSeconds").asInt()).isEqualTo(rest);
        assertThat(step.get("note").isNull() ? null : step.get("note").asText()).isEqualTo(note);
    }

    // ── early access ────────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("early access")
    class EarlyAccess {

        @Test
        void aHouseholdWithoutItCannotMakeATimedRoutine() throws Exception {
            create(ownerToken, ownerPersonId, body("Intervals", "timed", null,
                    List.of(step(null, exerciseIds.get(0), "countdown", 300, null, null))))
                    .andExpect(status().isConflict());
        }

        @Test
        void aHouseholdWithoutItCannotTurnTimedOnForAnExistingRoutine() throws Exception {
            long routineId = json(create(ownerToken, ownerPersonId, body("Legs", "standard", null,
                    List.of(legacyStep(null, exerciseIds.get(0))))).andExpect(status().isOk())).get("id").asLong();
            save(ownerToken, ownerPersonId, routineId, body("Legs", "timed", null,
                    List.of(step(null, exerciseIds.get(0), "countdown", 30, null, null))))
                    .andExpect(status().isConflict());
            assertThat(reload(routineId).get("routineType").asText()).isEqualTo("standard");
        }

        @Test
        void meListsTimedRoutinesOnceSwitchedOn() throws Exception {
            earlyAccess("timed_routines", true);
            JsonNode me = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(memberToken))));
            assertThat(me.get("account").get("earlyAccess").toString()).contains("timed_routines");
        }

        @Test
        void switchedOffAgainATimedRoutineStaysTimedAndCanStillBeSavedOrTurnedOff() throws Exception {
            long routineId = intervals().get("id").asLong();
            earlyAccess("timed_routines", false);
            // Keeping it timed is not turning it on.
            save(ownerToken, ownerPersonId, routineId, body("Intervals 2", "timed", null, List.of(
                    step(null, exerciseIds.get(0), "countdown", 240, null, null))))
                    .andExpect(status().isOk());
            assertThat(reload(routineId).get("routineType").asText()).isEqualTo("timed");
            save(ownerToken, ownerPersonId, routineId, body("Intervals 2", "standard", null, List.of(
                    step(null, exerciseIds.get(0), "countdown", 240, null, null))))
                    .andExpect(status().isOk());
            assertThat(reload(routineId).get("routineType").asText()).isEqualTo("standard");
        }
    }

    // ── step settings ───────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("step settings")
    class Settings {

        @Test
        void aTimedRoutineReadsBackItsTypeSettingsAndTargets() throws Exception {
            long routineId = intervals().get("id").asLong();
            JsonNode routine = reload(routineId);
            assertThat(routine.get("routineType").asText()).isEqualTo("timed");
            JsonNode steps = routine.get("exercises");
            assertStep(steps.get(0), "countdown", 300, 60, "Easy pace");
            assertStep(steps.get(1), "countdown", 30, null, null);
            assertStep(steps.get(2), "until_done", null, 30, null);
            assertThat(steps.get(2).get("targetWeight").decimalValue()).isEqualByComparingTo("100");
            assertThat(steps.get(2).get("targetReps").asInt()).isEqualTo(10);
        }

        @Test
        void aRoutineFromBeforeTimedRoutinesIsStandardWithNoSettings() throws Exception {
            long routineId = json(create(ownerToken, ownerPersonId, body("Legs", null, null,
                    List.of(legacyStep(null, exerciseIds.get(0))))).andExpect(status().isOk())).get("id").asLong();
            JsonNode routine = reload(routineId);
            assertThat(routine.get("routineType").asText()).isEqualTo("standard");
            assertStep(routine.get("exercises").get(0), null, null, null, null);
        }

        @Test
        void aBlankNoteIsNoNoteAndNoRestIsNull() throws Exception {
            earlyAccess("timed_routines", true);
            long routineId = json(create(ownerToken, ownerPersonId, body("Intervals", "timed", null, List.of(
                    step(null, exerciseIds.get(0), "countdown", 30, 0, "   "))))
                    .andExpect(status().isOk())).get("id").asLong();
            assertStep(reload(routineId).get("exercises").get(0), "countdown", 30, null, null);
        }

        @Test
        void impossibleSettingsAreRefused() throws Exception {
            earlyAccess("timed_routines", true);
            for (Map<String, Object> bad : List.of(
                    step(null, exerciseIds.get(0), "sprint", 30, null, null),
                    step(null, exerciseIds.get(0), "countdown", 0, null, null),
                    step(null, exerciseIds.get(0), "countdown", 3600, null, null),
                    step(null, exerciseIds.get(0), "countdown", 30, -1, null),
                    step(null, exerciseIds.get(0), "countdown", 30, null, "x".repeat(201)))) {
                create(ownerToken, ownerPersonId, body("Bad", "timed", null, List.of(bad)))
                        .andExpect(status().isBadRequest());
            }
            create(ownerToken, ownerPersonId, body("Bad", "interval", null,
                    List.of(step(null, exerciseIds.get(0), "countdown", 30, null, null))))
                    .andExpect(status().isBadRequest());
        }

        @Test
        void turningTimedOffKeepsEverySettingForWhenItGoesBackOn() throws Exception {
            JsonNode created = intervals();
            long routineId = created.get("id").asLong();
            JsonNode steps = created.get("exercises");
            // The app sends the hidden settings back with the type turned off.
            save(ownerToken, ownerPersonId, routineId, body("Intervals", "standard", null, List.of(
                    step(steps.get(0).get("id").asLong(), exerciseIds.get(0), "countdown", 300, 60, "Easy pace"),
                    step(steps.get(1).get("id").asLong(), exerciseIds.get(1), "countdown", 30, null, null),
                    withTargets(step(steps.get(2).get("id").asLong(), exerciseIds.get(2), "until_done", null, 30, null), 100, 10))))
                    .andExpect(status().isOk());
            JsonNode off = reload(routineId);
            assertThat(off.get("routineType").asText()).isEqualTo("standard");
            assertStep(off.get("exercises").get(0), "countdown", 300, 60, "Easy pace");
            assertThat(off.get("exercises").get(2).get("targetReps").asInt()).isEqualTo(10);
        }

        @Test
        void aReorderedStepKeepsItsSettingsWithItsId() throws Exception {
            JsonNode created = intervals();
            long routineId = created.get("id").asLong();
            JsonNode steps = created.get("exercises");
            long first = steps.get(0).get("id").asLong();
            long second = steps.get(1).get("id").asLong();
            save(ownerToken, ownerPersonId, routineId, body("Intervals", "timed", null, List.of(
                    step(second, exerciseIds.get(1), "countdown", 30, null, null),
                    step(first, exerciseIds.get(0), "countdown", 300, 60, "Easy pace"))))
                    .andExpect(status().isOk());
            JsonNode after = reload(routineId).get("exercises");
            assertThat(after.get(0).get("id").asLong()).isEqualTo(second);
            assertStep(after.get(1), "countdown", 300, 60, "Easy pace");
            assertThat(after.get(1).get("id").asLong()).isEqualTo(first);
        }

        @Test
        void aDuplicatedStepIsItsOwnStepWithItsOwnSettings() throws Exception {
            earlyAccess("timed_routines", true);
            long routineId = json(create(ownerToken, ownerPersonId, body("Twice", "timed", null, List.of(
                    step(null, exerciseIds.get(0), "countdown", 60, 30, "Easy"),
                    step(null, exerciseIds.get(0), "countdown", 90, null, "Hard"))))
                    .andExpect(status().isOk())).get("id").asLong();
            JsonNode steps = reload(routineId).get("exercises");
            assertThat(steps.get(0).get("id").asLong()).isNotEqualTo(steps.get(1).get("id").asLong());
            assertStep(steps.get(0), "countdown", 60, 30, "Easy");
            assertStep(steps.get(1), "countdown", 90, null, "Hard");
        }
    }

    // ── older app builds ────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("older app builds")
    class OlderBuilds {

        @Test
        void aSaveWithNoTypeKeepsTheTypeAndEveryKeptStepsSettingsEvenReordered() throws Exception {
            JsonNode created = intervals();
            long routineId = created.get("id").asLong();
            JsonNode steps = created.get("exercises");
            // An older build: renamed, the first two steps swapped, the third gone, a second copy of the
            // first exercise added, and no type and no settings anywhere -- it can't express them. (An
            // id-less row of the REMOVED step's exercise would claim that step, by design: keepSteps.)
            save(ownerToken, ownerPersonId, routineId, body("Intervals renamed", null, null, List.of(
                    legacyStep(steps.get(1).get("id").asLong(), exerciseIds.get(1)),
                    legacyStep(steps.get(0).get("id").asLong(), exerciseIds.get(0)),
                    legacyStep(null, exerciseIds.get(0)))))
                    .andExpect(status().isOk());

            JsonNode after = reload(routineId);
            assertThat(after.get("name").asText()).isEqualTo("Intervals renamed");
            assertThat(after.get("routineType").asText()).isEqualTo("timed");
            assertStep(after.get("exercises").get(0), "countdown", 30, null, null);
            assertStep(after.get("exercises").get(1), "countdown", 300, 60, "Easy pace");
            // The new step has nothing; the app gives it a default.
            assertStep(after.get("exercises").get(2), null, null, null, null);
        }

        @Test
        void aBuildFromBeforeStepIdsKeepsSettingsByExerciseInOrder() throws Exception {
            JsonNode created = intervals();
            long routineId = created.get("id").asLong();
            save(ownerToken, ownerPersonId, routineId, body("Intervals", null, null, List.of(
                    legacyStep(null, exerciseIds.get(0)),
                    legacyStep(null, exerciseIds.get(1)),
                    legacyStep(null, exerciseIds.get(2)))))
                    .andExpect(status().isOk());
            JsonNode after = reload(routineId).get("exercises");
            assertStep(after.get(0), "countdown", 300, 60, "Easy pace");
            assertStep(after.get(1), "countdown", 30, null, null);
            assertStep(after.get(2), "until_done", null, 30, null);
        }
    }

    // ── copies ──────────────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("copies")
    class Copies {

        @Test
        void aCopyToYourselfOrSomeoneElseKeepsTheTypeAndEveryStepSetting() throws Exception {
            long routineId = intervals().get("id").asLong();
            // Copying needs no early access of its own: it turns nothing on the original didn't have.
            earlyAccess("timed_routines", false);
            mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + routineId + "/copy")
                            .header("Authorization", bearer(ownerToken))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(ownerPersonId, memberPersonId)))))
                    .andExpect(status().isOk());
            JsonNode mine = null;
            for (JsonNode r : list(ownerToken, ownerPersonId)) {
                if (r.get("name").asText().equals("Intervals (copy)")) {
                    mine = r;
                }
            }
            assertThat(mine).isNotNull();
            assertThat(mine.get("routineType").asText()).isEqualTo("timed");
            assertStep(mine.get("exercises").get(0), "countdown", 300, 60, "Easy pace");
            assertStep(mine.get("exercises").get(2), "until_done", null, 30, null);

            JsonNode sams = list(memberToken, memberPersonId).get(0);
            assertThat(sams.get("name").asText()).isEqualTo("Intervals");
            assertThat(sams.get("routineType").asText()).isEqualTo("timed");
            assertStep(sams.get("exercises").get(0), "countdown", 300, 60, "Easy pace");
        }
    }

    // ── a timed family routine ──────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("a timed family routine")
    class Family {

        private JsonNode familyIntervals() throws Exception {
            earlyAccess("timed_routines", true);
            earlyAccess("family_routines", true);
            return json(create(ownerToken, ownerPersonId, body("Family HIIT", "timed", true, List.of(
                    withTargets(step(null, exerciseIds.get(0), "countdown", 45, 15, "Go hard"), 25, 12),
                    step(null, exerciseIds.get(1), "until_done", null, null, null))))
                    .andExpect(status().isOk()));
        }

        @Test
        void everyoneSeesTheCreatorsTimesAndOnlyTheCreatorsRepsNeverTheWeight() throws Exception {
            long routineId = familyIntervals().get("id").asLong();
            JsonNode sams = find(list(memberToken, memberPersonId), routineId);
            assertThat(sams.get("routineType").asText()).isEqualTo("timed");
            assertStep(sams.get("exercises").get(0), "countdown", 45, 15, "Go hard");
            assertThat(sams.get("exercises").get(0).get("targetReps").asInt()).isEqualTo(12);
            assertThat(sams.get("exercises").get(0).get("targetWeight").isNull()).isTrue();
            assertThat(sams.get("exercises").get(0).get("ownTarget").asBoolean()).isFalse();
        }

        @Test
        void aMemberSetsOnlyTheirOwnTargetsAndCannotChangeTheTimes() throws Exception {
            JsonNode created = familyIntervals();
            long routineId = created.get("id").asLong();
            long firstStep = created.get("exercises").get(0).get("id").asLong();

            save(memberToken, memberPersonId, routineId, body("Family HIIT", "timed", true, List.of(
                    step(firstStep, exerciseIds.get(0), "countdown", 5, null, null))))
                    .andExpect(status().isForbidden());

            mockMvc.perform(put("/api/people/" + memberPersonId + "/routines/" + routineId + "/targets")
                            .header("Authorization", bearer(memberToken))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("targets", List.of(
                                    Map.of("stepId", firstStep, "targetWeight", 10, "targetUnit", "lb", "targetReps", 8))))))
                    .andExpect(status().isOk());

            JsonNode sams = find(list(memberToken, memberPersonId), routineId).get("exercises").get(0);
            assertThat(sams.get("targetReps").asInt()).isEqualTo(8);
            assertStep(sams, "countdown", 45, 15, "Go hard");
            JsonNode nates = reload(routineId).get("exercises").get(0);
            assertThat(nates.get("targetReps").asInt()).isEqualTo(12);
            assertThat(nates.get("targetWeight").decimalValue()).isEqualByComparingTo("25");
        }
    }
}
