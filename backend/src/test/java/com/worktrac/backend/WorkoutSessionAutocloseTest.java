package com.worktrac.backend;

import com.worktrac.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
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

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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
        String body = objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", weight, "reps", reps));
        String response = mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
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
        // A stale session is closed with endedAt == its last activity (its only set's time),
        // not "now" -- confirms it wasn't silently extended by the second set's arrival.
        assertEquals(stale.get("startedAt").asText(), stale.get("endedAt").asText());
    }
    // ── Ending a workout keeps the time End was tapped (2a's test pass) ──────────────────────
    // It was the time the request ARRIVED, so an end queued with no signal (or slowed by a cold
    // start) stretched the workout in History. The device sends its tap time; the server keeps it
    // between the workout's start and now, the way a routine run's end is kept.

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
    void anEndThatLandsLateKeepsTheTimeEndWasTapped() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();
        Instant started = Instant.parse(first.get("session").get("startedAt").asText());
        Instant tapped = started.truncatedTo(ChronoUnit.SECONDS).plus(Duration.ofMinutes(2));

        // The queued end reaches the server half an hour after the tap.
        clock.advance(Duration.ofMinutes(30));
        end("{\"endedAt\":\"" + tapped + "\"}");

        assertSameInstant(tapped, endedAtOf(sessionId));
    }

    @Test
    void anEndTimeOutsideTheWorkoutIsKeptInsideIt() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();
        Instant started = Instant.parse(first.get("session").get("startedAt").asText());
        end("{\"endedAt\":\"" + started.minus(Duration.ofHours(1)) + "\"}");
        assertSameInstant(started, endedAtOf(sessionId));

        JsonNode second = logLiveSet(140, 8);
        long secondId = second.get("session").get("id").asLong();
        clock.advance(Duration.ofMinutes(5));
        Instant now = clock.instant();
        end("{\"endedAt\":\"" + now.plus(Duration.ofDays(1)) + "\"}");
        assertSameInstant(now, endedAtOf(secondId));
    }

    // An installed build from before the field existed sends no body: ended when it arrives.
    @Test
    void anEndWithNoTimeEndsNow() throws Exception {
        JsonNode first = logLiveSet(135, 8);
        long sessionId = first.get("session").get("id").asLong();
        clock.advance(Duration.ofMinutes(7));
        Instant now = clock.instant();
        end(null);
        assertSameInstant(now, endedAtOf(sessionId));
    }
}
