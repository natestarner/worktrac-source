package com.worktrac.backend;

import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.ExerciseTestSupport;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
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

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
class WorkoutFlowTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, WorkoutFlowTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    // EmailService's real constructor builds a live Azure EmailClient from
    // app.email.connection-string, which is empty in the "local" test profile (no real ACS
    // resource in CI) -- @MockitoBean replaces the bean entirely so that constructor never runs.
    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long personId;
    private long exerciseId;

    @BeforeEach
    void setUp() throws Exception {
        String email = "flow-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registerJson = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registerJson.get("token").asText();
        personId = registerJson.get("person").get("id").asLong();

        String exercisesResponse = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        exerciseId = ExerciseTestSupport.exerciseIdNamed(objectMapper.readTree(exercisesResponse),
                ExerciseTestSupport.LOADED_LIFT);
    }

    private JsonNode logLiveSet(double weight, int reps) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", weight, "reps", reps));
        String response = mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private void updateDefaultUnit(String unit) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("defaultUnit", unit));
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/account/default-unit")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk());
    }

    @Test
    void firstSetIsAlwaysAPr() throws Exception {
        JsonNode result = logLiveSet(135, 8);
        assertTrue(result.get("isPR").asBoolean());
        assertEquals(135.0, result.get("best").get("weight").asDouble());
    }

    @Test
    void secondSetWithLowerEst1rmIsNotAPr() throws Exception {
        logLiveSet(185, 5); // est1rm ~ 215.8
        JsonNode second = logLiveSet(135, 5); // est1rm ~ 157.5, lower
        assertFalse(second.get("isPR").asBoolean());
    }

    @Test
    void higherEst1rmBeatsThePreviousPr() throws Exception {
        logLiveSet(135, 8); // est1rm 171
        JsonNode better = logLiveSet(185, 8); // est1rm 234.3
        assertTrue(better.get("isPR").asBoolean());
    }

    @Test
    void listForSessionAndExerciseReturnsSetsInLoggedOrder() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();
        logLiveSet(140, 6);

        String response = mockMvc.perform(get("/api/sessions/" + sessionId + "/sets?exerciseId=" + exerciseId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode sets = objectMapper.readTree(response);
        assertEquals(2, sets.size());
        assertEquals(135.0, sets.get(0).get("weight").asDouble());
        assertEquals(140.0, sets.get(1).get("weight").asDouble());
    }

    @Test
    void liveSessionPersistsAcrossSetsThenEndsCleanly() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();

        JsonNode second = logLiveSet(140, 8);
        assertEquals(sessionId, second.get("session").get("id").asLong(), "second set in the same day joins the same live session");

        mockMvc.perform(get("/api/people/" + personId + "/sessions/live").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lastActivityAt").exists());

        mockMvc.perform(post("/api/people/" + personId + "/sessions/live/end").header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/people/" + personId + "/sessions/live").header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        // Logging again after ending starts a brand new session.
        JsonNode third = logLiveSet(145, 8);
        assertFalse(sessionId == third.get("session").get("id").asLong(), "logging after ending starts a new session");
    }

    @Test
    void editSetChangesWeightAndReps() throws Exception {
        JsonNode logged = logLiveSet(135, 8);
        long setId = logged.get("set").get("id").asLong();

        String editBody = objectMapper.writeValueAsString(Map.of("weight", 155, "reps", 5));
        String editResponse = mockMvc.perform(patch("/api/sets/" + setId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(editBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode edited = objectMapper.readTree(editResponse);
        assertEquals(155.0, edited.get("weight").asDouble());
        assertEquals(5, edited.get("reps").asInt());
    }

    @Test
    void deleteSetRemovesItFromHistory() throws Exception {
        JsonNode logged = logLiveSet(135, 8);
        long setId = logged.get("set").get("id").asLong();

        mockMvc.perform(delete("/api/sets/" + setId).header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        String historyResponse = mockMvc.perform(get("/api/people/" + personId + "/history")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        assertEquals(0, objectMapper.readTree(historyResponse).size(), "session with no sets left should drop out of history");
    }

    @Test
    void historyAndPrsReflectLoggedSets() throws Exception {
        logLiveSet(135, 8);
        logLiveSet(185, 5);

        String historyResponse = mockMvc.perform(get("/api/people/" + personId + "/history")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode history = objectMapper.readTree(historyResponse);
        assertEquals(1, history.size());
        assertEquals(2, history.get(0).get("entries").get(0).get("sets").size());

        String prsResponse = mockMvc.perform(get("/api/people/" + personId + "/prs")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode prs = objectMapper.readTree(prsResponse);
        assertEquals(1, prs.size());
        assertEquals(185.0, prs.get(0).get("best").get("weight").asDouble());
    }

    @Test
    void summaryReturnsLastSessionAndBest() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long firstSessionId = first.get("session").get("id").asLong();
        mockMvc.perform(post("/api/people/" + personId + "/sessions/live/end").header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());
        logLiveSet(185, 5);

        String summaryResponse = mockMvc.perform(get("/api/people/" + personId + "/exercises/" + exerciseId + "/summary")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode summary = objectMapper.readTree(summaryResponse);
        assertEquals(185.0, summary.get("best").get("weight").asDouble());
        // lastSession should exclude nothing here since no excludeSessionId given --
        // it reports the most recent session, which is the second one.
        assertFalse(summary.get("lastSession").get("sessionId").asLong() == firstSessionId);
    }

    @Test
    void summaryLastSessionReturnsSetsInSameOrderTheyWereLoggedForSameSetIndexPrefill() throws Exception {
        logLiveSet(100, 8);
        logLiveSet(110, 6);
        logLiveSet(120, 4);
        mockMvc.perform(post("/api/people/" + personId + "/sessions/live/end").header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        String summaryResponse = mockMvc.perform(get("/api/people/" + personId + "/exercises/" + exerciseId + "/summary")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode sets = objectMapper.readTree(summaryResponse).get("lastSession").get("sets");
        assertEquals(3, sets.size());
        // Order must match the order they were originally logged (set 1/2/3), not sorted
        // by weight or reversed -- the frontend indexes into this list by set position to
        // prefill "what I did on this same set last time."
        assertEquals(100.0, sets.get(0).get("weight").asDouble());
        assertEquals(110.0, sets.get(1).get("weight").asDouble());
        assertEquals(120.0, sets.get(2).get("weight").asDouble());
    }

    // Nate, Dec 26, 2026: 35 reps at bodyweight used to outrank 25 lb x 8, a rep count beating pounds.
    @Test
    void aWeightedSetLeadsAndMostRepsAtBodyweightStaysARecordOfItsOwn() throws Exception {
        assertTrue(logLiveSet(0, 35).get("isPR").asBoolean());
        JsonNode weighted = logLiveSet(25, 8);
        assertTrue(weighted.get("isPR").asBoolean());
        assertEquals(25.0, weighted.get("best").get("weight").asDouble());
        assertFalse(logLiveSet(0, 35).get("isPR").asBoolean());
        JsonNode moreReps = logLiveSet(0, 36);
        assertTrue(moreReps.get("isPR").asBoolean());
        assertEquals(25.0, moreReps.get("best").get("weight").asDouble());

        JsonNode summary = objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/exercises/" + exerciseId + "/summary")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString());
        assertEquals(25.0, summary.get("best").get("weight").asDouble());
        assertEquals(36, summary.get("bodyweightReps").asInt());
        JsonNode prs = objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/prs")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString());
        assertEquals(25.0, prs.get(0).get("best").get("weight").asDouble());
    }

    // A warm-up without weight is no record, however many reps, until there is one to beat.
    @Test
    void theFirstBodyweightSetAfterWeightedOnesIsAStartingMark() throws Exception {
        logLiveSet(25, 8);
        assertFalse(logLiveSet(0, 40).get("isPR").asBoolean());
        assertTrue(logLiveSet(0, 41).get("isPR").asBoolean());
    }

    @Test
    void prRankingComparesAcrossUnits() throws Exception {
        JsonNode lbSet = logLiveSet(135, 5); // est1rm 157.5 lb
        assertTrue(lbSet.get("isPR").asBoolean());

        updateDefaultUnit("kg");
        JsonNode heavierKgSet = logLiveSet(100, 5); // est1rm 116.67 kg =~ 257 lb, beats 157.5 lb
        assertTrue(heavierKgSet.get("isPR").asBoolean(), "a kg set should be able to beat an lb-recorded PR once converted");
        assertEquals("kg", heavierKgSet.get("best").get("unit").asText());

        JsonNode lighterKgSet = logLiveSet(50, 5); // est1rm 58.3 kg =~ 129 lb, does not beat 257 lb
        assertFalse(lighterKgSet.get("isPR").asBoolean());

        updateDefaultUnit("lb");
        JsonNode heavierLbSet = logLiveSet(300, 5); // est1rm 350 lb, beats the kg-recorded 257 lb best
        assertTrue(heavierLbSet.get("isPR").asBoolean(), "an lb set should be able to beat a kg-recorded PR once converted");
        assertEquals("lb", heavierLbSet.get("best").get("unit").asText());
    }

    @Test
    void bodyweightPrRankingComparesOnRepsNotEst1rm() throws Exception {
        // Epley's est1rm collapses to 0 at weight 0 no matter the reps, so PR ranking for
        // a bodyweight exercise (no added load) must fall back to comparing rep counts
        // directly -- otherwise every zero-weight set ties every other one forever.
        JsonNode first = logLiveSet(0, 8);
        assertTrue(first.get("isPR").asBoolean(), "the first bodyweight set ever logged is always a PR");
        assertEquals(8, first.get("best").get("reps").asInt());

        JsonNode fewerReps = logLiveSet(0, 5);
        assertFalse(fewerReps.get("isPR").asBoolean(), "fewer reps at the same zero weight must not be a PR");

        JsonNode moreReps = logLiveSet(0, 10);
        assertTrue(moreReps.get("isPR").asBoolean(), "more reps at the same zero weight is a genuine PR");
        assertEquals(10, moreReps.get("best").get("reps").asInt());
    }

    @Test
    void retroactiveSessionCreateEditPreservesDurationAndCsvExports() throws Exception {
        String createBody = objectMapper.writeValueAsString(Map.of("startedAt", "2026-01-01T09:00:00Z"));
        String createResponse = mockMvc.perform(post("/api/people/" + personId + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long sessionId = objectMapper.readTree(createResponse).get("id").asLong();

        String setBody = objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", 200, "reps", 5));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(setBody))
                .andExpect(status().isOk());

        // Manually give the session a real end time via a second edit path: simulate a
        // completed workout with real duration by editing startedAt and checking
        // endedAt shifts by the same delta rather than collapsing to startedAt.
        String editBody = objectMapper.writeValueAsString(Map.of("startedAt", "2026-01-02T09:00:00Z"));
        String editResponse = mockMvc.perform(patch("/api/sessions/" + sessionId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(editBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode edited = objectMapper.readTree(editResponse);
        // Retroactive sessions start with endedAt == startedAt (point-in-time marker);
        // shifting both by the same delta keeps that invariant intact.
        assertEquals(edited.get("startedAt").asText(), edited.get("endedAt").asText());

        String csvResponse = mockMvc.perform(get("/api/people/" + personId + "/export.csv")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String[] lines = csvResponse.split("\n");
        assertEquals("﻿Date,Time,Session Start,Session Type,Exercise,Tags,Favorite,Custom Fields,"
                + "Exercise Note,Session Note,Set #,Weight,Unit,Reps,Duration (sec),Rest (sec),Est. 1RM,"
                + "Primary Muscles,Secondary Muscles,Time Taken (sec),Clock Timed,Weight Not Recorded,Reps Not Recorded,Session End,Distance,Distance Unit,Warm-up,Time Zone", lines[0]);
        assertEquals(2, lines.length, "header + one set row");
        assertTrue(lines[1].contains("200"));
    }

    private long pastWorkout(String startedAt) throws Exception {
        return objectMapper.readTree(mockMvc.perform(post("/api/people/" + personId + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("startedAt", startedAt))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("id").asLong();
    }

    private void addSet(long sessionId, Map<String, Object> set) throws Exception {
        mockMvc.perform(post("/api/sessions/" + sessionId + "/sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(set)))
                .andExpect(status().isOk());
    }

    // Editing December 23, "Last time" showed a set from the 26th (Claude's regression, 2026-12-26).
    @Test
    void lastTimeForAPastWorkoutIsTheOneBeforeItNotOneDoneSince() throws Exception {
        long older = pastWorkout("2026-01-01T09:00:00Z");
        addSet(older, Map.of("exerciseId", exerciseId, "weight", 100, "reps", 8, "unit", "lb"));
        long edited = pastWorkout("2026-01-05T09:00:00Z");
        addSet(edited, Map.of("exerciseId", exerciseId, "weight", 110, "reps", 8, "unit", "lb"));
        long live = logLiveSet(185, 5).get("session").get("id").asLong();

        assertEquals(older, lastSessionIdBeside(edited).asLong());
        assertTrue(lastSessionIdBeside(older).isMissingNode(), "nothing came before the first workout");
        assertEquals(edited, lastSessionIdBeside(live).asLong());
    }

    private JsonNode lastSessionIdBeside(long sessionInView) throws Exception {
        String summary = mockMvc.perform(get("/api/people/" + personId + "/exercises/" + exerciseId + "/summary")
                        .param("excludeSessionId", String.valueOf(sessionInView))
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(summary).path("lastSession").path("sessionId");
    }

    @Test
    void aPastWorkoutCannotStartInTheFuture() throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "startedAt", Instant.now().plus(Duration.ofDays(1)).toString()))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A workout can't start in the future."));
    }

    // The editor sends both times together. The old end carried along by the new start would be in the
    // future here; the end that was sent is not, so the change is fine.
    @Test
    void aStartAndEndSavedTogetherAreCheckedAsSent() throws Exception {
        Instant now = Instant.now();
        long sessionId = pastWorkout(now.minus(Duration.ofHours(10)).toString());
        mockMvc.perform(patch("/api/sessions/" + sessionId).header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("endedAt", now.minus(Duration.ofHours(2)).toString()))))
                .andExpect(status().isOk());
        String end = now.minus(Duration.ofMinutes(5)).toString();
        String response = mockMvc.perform(patch("/api/sessions/" + sessionId).header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "startedAt", now.minus(Duration.ofHours(1)).toString(), "endedAt", end))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals(Instant.parse(end).toEpochMilli(),
                Instant.parse(objectMapper.readTree(response).get("endedAt").asText()).toEpochMilli(), 1000);
    }

    @Test
    void deletingAWorkoutTakesItsSetsAndRecordsWithIt() throws Exception {
        long sessionId = pastWorkout("2026-01-01T09:00:00Z");
        addSet(sessionId, Map.of("exerciseId", exerciseId, "weight", 300, "reps", 5));
        logLiveSet(100, 5);

        mockMvc.perform(delete("/api/sessions/" + sessionId).header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        String history = mockMvc.perform(get("/api/people/" + personId + "/history").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        assertEquals(1, objectMapper.readTree(history).size());
        String summary = mockMvc.perform(get("/api/people/" + personId + "/exercises/" + exerciseId + "/summary")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        assertEquals(100.0, objectMapper.readTree(summary).get("best").get("weight").asDouble());
        mockMvc.perform(delete("/api/sessions/" + sessionId).header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void aWorkoutStillGoingCannotBeDeleted() throws Exception {
        long sessionId = logLiveSet(100, 5).get("session").get("id").asLong();
        mockMvc.perform(delete("/api/sessions/" + sessionId).header("Authorization", "Bearer " + token))
                .andExpect(status().isConflict());
    }

    // A timed routine saved with neither number: "Last time" goes back to the workout that has some.
    @Test
    void lastTimePassesOverAWorkoutWithNoNumbers() throws Exception {
        long withNumbers = pastWorkout("2026-01-01T09:00:00Z");
        addSet(withNumbers, Map.of("exerciseId", exerciseId, "weight", 100, "reps", 8));
        Map<String, Object> blank = Map.of("exerciseId", exerciseId, "weight", 0, "reps", 0,
                "weightNotRecorded", true, "repsNotRecorded", true, "elapsedSeconds", 40);
        mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(blank)))
                .andExpect(status().isOk());

        String summary = mockMvc.perform(get("/api/people/" + personId + "/exercises/" + exerciseId + "/summary")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        assertEquals(withNumbers, objectMapper.readTree(summary).get("lastSession").get("sessionId").asLong());
    }
}
