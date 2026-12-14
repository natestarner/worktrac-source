package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// PATCH /api/sessions/{id} with an endedAt: correcting when a finished workout ended. The start-time
// half of the endpoint (which moves the whole workout) is WorkoutFlowTest's; the History month it
// touches is HistorySyncTest's; who may call it at all is MemberPermissionsTest's.
@AutoConfigureMockMvc
class WorkoutEndTimeEditTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, WorkoutEndTimeEditTest.class);
    }

    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    private static final Instant NOW = Instant.parse("2026-06-15T12:00:00Z");

    @Autowired private MockMvc mockMvc;
    @Autowired private MutableClock clock;
    @Autowired private TestCodeCache testCodeCache;

    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long personId;
    private long exerciseId;

    @BeforeEach
    void setUp() throws Exception {
        clock.advance(Duration.between(clock.instant(), NOW));
        String email = "endtime-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registration = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registration.get("token").asText();
        personId = registration.get("person").get("id").asLong();
        String exercises = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        exerciseId = objectMapper.readTree(exercises).get(0).get("id").asLong();
    }

    @Test
    void anEndedWorkoutsEndMovesAndNothingElseDoes() throws Exception {
        long session = endedLiveWorkout();
        JsonNode before = workout(session);

        Instant newEnd = Instant.parse(before.get("startedAt").asText()).plus(Duration.ofMinutes(55));
        JsonNode edited = read(edit(session, null, newEnd).andExpect(status().isOk()));

        assertEquals(newEnd, Instant.parse(edited.get("endedAt").asText()));
        assertEquals(before.get("startedAt").asText(), edited.get("startedAt").asText(), "the start stays");
        JsonNode inHistory = historyRow(session);
        assertEquals(newEnd, Instant.parse(inHistory.get("endedAt").asText()), "History shows the new end");
        assertEquals(1, inHistory.get("entries").get(0).get("sets").size(), "and still the same set");
    }

    // A past workout is logged with no length (its end is its start). Giving it one is the reason a
    // person reaches for this; taking it away again is the same request with the start as the end.
    @Test
    void aPastWorkoutGetsALengthAndCanLoseItAgain() throws Exception {
        long session = pastWorkout("2026-06-10T18:00:00Z");

        edit(session, null, Instant.parse("2026-06-10T19:10:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endedAt").value("2026-06-10T19:10:00Z"));
        edit(session, null, Instant.parse("2026-06-10T18:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endedAt").value("2026-06-10T18:00:00Z"));
    }

    @Test
    void aWorkoutMayRunPastMidnight() throws Exception {
        long session = pastWorkout("2026-06-10T23:30:00Z");

        edit(session, null, Instant.parse("2026-06-11T00:40:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endedAt").value("2026-06-11T00:40:00Z"));
    }

    @Test
    void anEndBeforeTheStartInTheFutureOrADayLaterIsRefusedAndChangesNothing() throws Exception {
        long session = pastWorkout("2026-06-10T18:00:00Z");

        edit(session, null, Instant.parse("2026-06-10T17:59:00Z"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A workout can't end before it starts."));
        edit(session, null, NOW.plus(Duration.ofMinutes(1)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A workout can't end in the future."));
        edit(session, null, Instant.parse("2026-06-11T18:01:00Z"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A workout can't be longer than 24 hours."));

        assertEquals("2026-06-10T18:00:00Z", workout(session).get("endedAt").asText(), "nothing was saved");
    }

    @Test
    void aWorkoutStillGoingHasNoEndToChange() throws Exception {
        logLiveSet();
        long session = liveWorkoutId();

        edit(session, null, NOW.minus(Duration.ofMinutes(5)))
                .andExpect(status().isConflict());

        assertEquals(true, workout(session).get("endedAt").isNull(), "still going");
    }

    // Every build before this one sends only startedAt, and that still moves the whole workout.
    @Test
    void aStartAloneStillMovesTheWholeWorkout() throws Exception {
        long session = pastWorkout("2026-06-10T18:00:00Z");
        edit(session, null, Instant.parse("2026-06-10T19:00:00Z")).andExpect(status().isOk());

        edit(session, Instant.parse("2026-06-09T08:00:00Z"), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.startedAt").value("2026-06-09T08:00:00Z"))
                .andExpect(jsonPath("$.endedAt").value("2026-06-09T09:00:00Z"));
    }

    // Moving the start keeps the workout's length, so a move can push the end past now even when the
    // start itself is in the past. Both are refused, with the end's own message.
    @Test
    void aWorkoutCannotBeMovedIntoTheFuture() throws Exception {
        long session = pastWorkout("2026-06-15T10:00:00Z");
        edit(session, null, Instant.parse("2026-06-15T11:30:00Z")).andExpect(status().isOk());

        edit(session, NOW.plus(Duration.ofMinutes(1)), null)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A workout can't start in the future."));
        edit(session, Instant.parse("2026-06-15T11:00:00Z"), null)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A workout can't end in the future."));

        JsonNode unchanged = workout(session);
        assertEquals("2026-06-15T10:00:00Z", unchanged.get("startedAt").asText(), "nothing was saved");
        assertEquals("2026-06-15T11:30:00Z", unchanged.get("endedAt").asText());
    }

    // A workout still in progress closes itself 8 hours after its last set. Moving its start is not a
    // set, so it must not bring that closing forward: it used to, by moving the last-set time back too.
    @Test
    void movingAWorkoutStillGoingBackADayLeavesItOpen() throws Exception {
        logLiveSet();
        long session = liveWorkoutId();

        edit(session, NOW.minus(Duration.ofDays(1)), null).andExpect(status().isOk());

        assertEquals(session, liveWorkoutId(), "still the workout in progress");
        assertEquals(true, workout(session).get("endedAt").isNull(), "and not ended");
    }

    // Moved later than its last set, a workout still in progress that then closes itself ends at its
    // new start, never before it.
    @Test
    void aWorkoutStillGoingMovedPastItsLastSetNeverEndsBeforeItStarts() throws Exception {
        logLiveSet();
        long session = liveWorkoutId();
        clock.advance(Duration.ofMinutes(30));
        Instant newStart = NOW.plus(Duration.ofMinutes(20));

        edit(session, newStart, null).andExpect(status().isOk());
        clock.advance(Duration.ofHours(9));
        logLiveSet(); // the next set is what saves the close (a read only computes it)

        JsonNode closed = workout(session);
        assertEquals(newStart, Instant.parse(closed.get("startedAt").asText()));
        assertEquals(newStart, Instant.parse(closed.get("endedAt").asText()), "closed at its start, not before it");
    }

    @Test
    void aRequestWithNeitherTimeIsRefused() throws Exception {
        long session = pastWorkout("2026-06-10T18:00:00Z");

        edit(session, null, null).andExpect(status().isBadRequest());
    }

    @Test
    void anotherHouseholdsWorkoutIsNotFound() throws Exception {
        long session = pastWorkout("2026-06-10T18:00:00Z");
        String otherToken = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "endtime-other-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Sam")
                .get("token").asText();

        mockMvc.perform(patch("/api/sessions/" + session)
                        .header("Authorization", "Bearer " + otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("endedAt", "2026-06-10T19:00:00Z"))))
                .andExpect(status().isNotFound());
        assertEquals("2026-06-10T18:00:00Z", workout(session).get("endedAt").asText());
    }

    // ── helpers ──────────────────────────────────────────────────────────────────────────────────

    private ResultActions edit(long session, Instant startedAt, Instant endedAt) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        if (startedAt != null) body.put("startedAt", startedAt.toString());
        if (endedAt != null) body.put("endedAt", endedAt.toString());
        return mockMvc.perform(patch("/api/sessions/" + session)
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private JsonNode read(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }

    private long pastWorkout(String startedAt) throws Exception {
        long session = read(mockMvc.perform(post("/api/people/" + personId + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("startedAt", startedAt))))
                .andExpect(status().isOk())).get("id").asLong();
        mockMvc.perform(post("/api/sessions/" + session + "/sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", 100, "reps", 5))))
                .andExpect(status().isOk());
        return session;
    }

    private void logLiveSet() throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", 100, "reps", 5))))
                .andExpect(status().isOk());
    }

    private long liveWorkoutId() throws Exception {
        return read(mockMvc.perform(get("/api/people/" + personId + "/sessions/live")
                .header("Authorization", "Bearer " + token)).andExpect(status().isOk())).get("id").asLong();
    }

    private long endedLiveWorkout() throws Exception {
        logLiveSet();
        long session = liveWorkoutId();
        clock.advance(Duration.ofMinutes(90));
        mockMvc.perform(post("/api/people/" + personId + "/sessions/live/end")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().is2xxSuccessful());
        return session;
    }

    private JsonNode historyRow(long session) throws Exception {
        JsonNode history = read(mockMvc.perform(get("/api/people/" + personId + "/history")
                .header("Authorization", "Bearer " + token)).andExpect(status().isOk()));
        for (JsonNode row : history) {
            if (row.get("id").asLong() == session) return row;
        }
        throw new AssertionError("workout " + session + " is not in History");
    }

    // The workout as the server holds it, whether or not it has sets: History's row when it has.
    private JsonNode workout(long session) throws Exception {
        return historyRow(session);
    }
}
