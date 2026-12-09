package com.worktrac.backend;

import com.worktrac.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import com.worktrac.backend.workoutsession.WorkoutSessionRepository;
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

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Verifies the 8-hour session-staleness rule (WorkoutSessionService.AUTOCLOSE) without a
// real wait, by overriding the app's Clock bean with a MutableClock this test can advance.
@AutoConfigureMockMvc
class WorkoutSessionAutocloseTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, WorkoutSessionAutocloseTest.class);
    }

    // A distinct bean name from the production ClockConfig's "clock" bean -- Spring Boot
    // rejects same-name bean registration outright (regardless of @Primary) unless
    // bean-definition overriding is explicitly enabled, which we don't want to flip
    // globally just for this one test.
    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private MutableClock clock;

    @Autowired
    private WorkoutSessionRepository sessions;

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
        String email = "autoclose-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registerJson = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registerJson.get("token").asText();
        personId = registerJson.get("person").get("id").asLong();

        String exercisesResponse = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        exerciseId = objectMapper.readTree(exercisesResponse).get(0).get("id").asLong();
    }

    private JsonNode logLiveSet(double weight, int reps) throws Exception {
        return logLiveSet(weight, reps, null);
    }

    private JsonNode logLiveSet(double weight, int reps, Instant clientLoggedAt) throws Exception {
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("exerciseId", exerciseId);
        fields.put("weight", weight);
        fields.put("reps", reps);
        if (clientLoggedAt != null) fields.put("clientLoggedAt", clientLoggedAt.toString());
        String response = mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(fields)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    @Test
    void sessionInactiveForOver8HoursIsTreatedAsOverAndReplacedByANewOne() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long firstSessionId = first.get("session").get("id").asLong();

        // Push the clock past the 8-hour staleness window without touching the session again.
        clock.advance(Duration.ofHours(8).plusMinutes(1));

        JsonNode second = logLiveSet(140, 8);
        long secondSessionId = second.get("session").get("id").asLong();
        assertFalse(firstSessionId == secondSessionId, "a set logged after 8h of inactivity should start a brand new session");

        String historyResponse = mockMvc.perform(get("/api/people/" + personId + "/history")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode history = objectMapper.readTree(historyResponse);
        assertEquals(2, history.size(), "both the stale session and the new one should appear in history");

        // Most recent first: the new (still live) session, then the stale one.
        JsonNode newest = history.get(0);
        JsonNode stale = history.get(1);
        assertEquals(secondSessionId, newest.get("id").asLong());
        assertTrue(newest.get("endedAt").isNull(), "the new session is still live");
        assertEquals(firstSessionId, stale.get("id").asLong());
        // A stale session is closed at its only set's logged time, which is also its start --
        // not "now". Confirms the second set's arrival did not extend it.
        assertEquals(stale.get("startedAt").asText(), stale.get("endedAt").asText());
    }

    // The set was logged on the phone four minutes in, and saved on the server half an hour
    // later. last_activity_at is that save. The close has to follow the set.
    @Test
    void aStaleSessionClosesAtItsLastSetRatherThanWhenThatSetWasSaved() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();
        Instant started = Instant.parse(first.get("session").get("startedAt").asText());
        clock.advance(Duration.ofMinutes(30));
        Instant secondAt = started.plus(Duration.ofMinutes(4));
        logLiveSet(140, 6, secondAt);

        clock.advance(Duration.ofHours(8).plusMinutes(1));
        logLiveSet(145, 5);

        assertSameInstant(secondAt, endedAtOf(sessionId));
    }

    // ── Ending a workout stops at the last set ───────────────────────────────────────────────
    // The device still sends the tap. With sets logged, that tap is not the workout's end: an
    // End queued with no signal, or tapped long after the last set, must not stretch History.
    // A workout with no sets keeps the tap, between the start and now.

    private void end(String body) throws Exception {
        var request = post("/api/people/" + personId + "/sessions/live/end").header("Authorization", "Bearer " + token);
        if (body != null) request = request.contentType(MediaType.APPLICATION_JSON).content(body);
        mockMvc.perform(request).andExpect(status().isNoContent());
    }

    private Instant endedAtOf(long sessionId) throws Exception {
        String response = mockMvc.perform(get("/api/people/" + personId + "/history")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        for (JsonNode session : objectMapper.readTree(response)) {
            if (session.get("id").asLong() == sessionId) return Instant.parse(session.get("endedAt").asText());
        }
        throw new AssertionError("session " + sessionId + " is not in History");
    }

    private static void assertSameInstant(Instant expected, Instant actual) {
        assertTrue(Duration.between(expected, actual).abs().toMillis() < 1, "expected " + expected + ", was " + actual);
    }

    @Test
    void anEndThatLandsLateStopsAtTheLastSet() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();
        Instant started = Instant.parse(first.get("session").get("startedAt").asText());
        clock.advance(Duration.ofMinutes(30));
        Instant secondAt = started.plus(Duration.ofMinutes(4));
        logLiveSet(140, 6, secondAt);

        Instant tapped = clock.instant();
        clock.advance(Duration.ofMinutes(30));
        end("{\"endedAt\":\"" + tapped + "\"}");

        assertSameInstant(secondAt, endedAtOf(sessionId));
    }

    // The phone's clock was ahead of the server's. The set is stored as sent; the workout
    // cannot end in the future.
    @Test
    void aSetTimestampedInTheFutureDoesNotEndTheWorkoutThere() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();
        clock.advance(Duration.ofMinutes(5));
        Instant now = clock.instant();
        logLiveSet(140, 6, now.plus(Duration.ofDays(1)));
        end(null);
        assertSameInstant(now, endedAtOf(sessionId));
    }

    // No sets: the tap is all there is. Still kept between the start and now, and an older
    // build that sends no time ends as the request arrives.
    @Test
    void anEndWithNoSetsKeepsTheTapInsideTheWorkout() throws Exception {
        long sessionId = startEmpty(clock.instant());
        clock.advance(Duration.ofMinutes(5));
        Instant tapped = storedStart(sessionId).plus(Duration.ofMinutes(2));
        end("{\"endedAt\":\"" + tapped + "\"}");
        assertSameInstant(tapped, storedEnd(sessionId));

        long early = startEmpty(clock.instant());
        Instant earlyStart = storedStart(early);
        end("{\"endedAt\":\"" + earlyStart.minus(Duration.ofHours(1)) + "\"}");
        assertSameInstant(earlyStart, storedEnd(early));

        long late = startEmpty(clock.instant());
        clock.advance(Duration.ofMinutes(1));
        Instant now = clock.instant();
        end("{\"endedAt\":\"" + now.plus(Duration.ofDays(1)) + "\"}");
        assertSameInstant(now, storedEnd(late));

        long bare = startEmpty(clock.instant());
        clock.advance(Duration.ofMinutes(3));
        Instant arrived = clock.instant();
        end(null);
        assertSameInstant(arrived, storedEnd(bare));
    }

    // End from the session bar, then the timed routine's review saves. The sets belong to the
    // workout that already closed, and they are earlier than the tap, so the tap has to move.
    @Test
    void aRoutineSavedAfterEndPullsTheCloseBackToItsLastSet() throws Exception {
        Instant started = clock.instant();
        String key = "run-" + UUID.randomUUID();
        Map<String, Object> run = Map.of("key", key, "routineName", "Push Day", "startedAt", started.toString());
        mockMvc.perform(post("/api/people/" + personId + "/sessions/live/start")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("startedAt", started.toString(), "routineRun", run))))
                .andExpect(status().isOk());

        clock.advance(Duration.ofMinutes(20));
        end("{\"endedAt\":\"" + clock.instant() + "\"}");

        Instant later = started.plus(Duration.ofMinutes(9));
        long sessionId = logRoutineSet(run, started.plus(Duration.ofMinutes(5))).get("session").get("id").asLong();
        logRoutineSet(run, later);

        assertSameInstant(later, endedAtOf(sessionId));
    }

    private long startEmpty(Instant at) throws Exception {
        String response = mockMvc.perform(post("/api/people/" + personId + "/sessions/live/start")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startedAt\":\"" + at + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private JsonNode logRoutineSet(Map<String, Object> run, Instant at) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("exerciseId", exerciseId);
        body.put("weight", 100);
        body.put("reps", 8);
        body.put("clientLoggedAt", at.toString());
        body.put("routineRun", run);
        String response = mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private Instant storedStart(long sessionId) {
        return sessions.findById(sessionId).orElseThrow().getStartedAt();
    }

    private Instant storedEnd(long sessionId) {
        return sessions.findById(sessionId).orElseThrow().getEndedAt();
    }
}
