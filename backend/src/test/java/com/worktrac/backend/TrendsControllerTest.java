package com.worktrac.backend;

import com.worktrac.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.support.BillingTestSupport;
import com.worktrac.backend.support.ExerciseTestSupport;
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
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Verifies the Trends overview (weekly buckets, streak, volume) and per-exercise trend
// (PR marking) computed by StatsService, using a MutableClock to pin "today" so week
// boundaries and the current-week-in-progress streak rule are deterministic. 2026-01-05 is
// a Monday, used throughout as the fixed "current week start."
@AutoConfigureMockMvc
class TrendsControllerTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, TrendsControllerTest.class);
    }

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
    private SubscriptionRepository subscriptionRepository;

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
        clock.advance(Duration.between(clock.instant(), Instant.parse("2026-01-05T12:00:00Z")));

        String email = "trends-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registerJson = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registerJson.get("token").asText();
        personId = registerJson.get("person").get("id").asLong();
        // Several cases here deliberately seed sessions months back -- to prove the heatmap window
        // is independent of the range toggle, and that hasAnyHistory tells a brand-new person from
        // a lapsed one. Both are Plus behaviours now, so the plan is stated rather than assumed.
        // The Free-tier window has its own coverage in FreeTierHistoryWindowTest.
        BillingTestSupport.makePlus(subscriptionRepository, registerJson.get("account").get("id").asLong());

        String exercisesResponse = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        exerciseId = ExerciseTestSupport.exerciseIdNamed(objectMapper.readTree(exercisesResponse),
                ExerciseTestSupport.LOADED_LIFT);
    }

    private long createPastSession(String startedAt) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("startedAt", startedAt));
        String response = mockMvc.perform(post("/api/people/" + personId + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private void logSet(long sessionId, double weight, int reps) throws Exception {
        logSet(sessionId, exerciseId, weight, reps);
    }

    private void logSet(long sessionId, long targetExerciseId, double weight, int reps) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("exerciseId", targetExerciseId, "weight", weight, "reps", reps));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk());
    }

    private JsonNode getOverview(int weeks) throws Exception {
        String response = mockMvc.perform(get("/api/people/" + personId + "/trends/overview?weeks=" + weeks)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    @Test
    void overviewCountsWorkoutsAndVolumePerWeek() throws Exception {
        long sessionId = createPastSession("2026-01-05T09:00:00Z"); // current week
        logSet(sessionId, 100, 10); // 1000 lb
        logSet(sessionId, 50, 10); // 500 lb

        JsonNode overview = getOverview(4);
        JsonNode weeks = overview.get("weeks");
        assertEquals(4, weeks.size());

        JsonNode currentWeek = weeks.get(weeks.size() - 1);
        assertEquals("2026-01-05", currentWeek.get("weekStart").asText());
        assertEquals(1, currentWeek.get("workoutCount").asInt());
        assertEquals(1500.0, currentWeek.get("totalVolumeLb").asDouble());
        assertEquals(1, overview.get("workoutsThisWeek").asInt());
        assertEquals(0, overview.get("workoutsLastWeek").asInt());
    }

    @Test
    void streakBreaksOnGapWeekButCurrentInProgressWeekDoesNot() throws Exception {
        // Two consecutive prior weeks logged, current week (Jan 5) not logged yet.
        logSet(createPastSession("2025-12-22T09:00:00Z"), 100, 5);
        logSet(createPastSession("2025-12-29T09:00:00Z"), 100, 5);

        JsonNode overview = getOverview(6);
        assertEquals(2, overview.get("currentStreakWeeks").asInt(),
                "current week having no workout yet shouldn't break a streak already in progress");
    }

    @Test
    void streakStopsAtAGapWeekEvenWithOlderActivityBeyondIt() throws Exception {
        logSet(createPastSession("2026-01-05T09:00:00Z"), 100, 5); // current week: workout
        // 2025-12-29 (last week): gap, no workout
        logSet(createPastSession("2025-12-22T09:00:00Z"), 100, 5); // two weeks ago: workout, but unreachable past the gap

        JsonNode overview = getOverview(6);
        assertEquals(1, overview.get("currentStreakWeeks").asInt(),
                "a gap week should stop the streak count even if there's older activity further back");
    }

    @Test
    void exerciseTrendMarksNewBestEver1rmAsPr() throws Exception {
        logSet(createPastSession("2025-12-22T09:00:00Z"), 100, 5); // est1rm ~116.7 -> first ever PR
        logSet(createPastSession("2025-12-29T09:00:00Z"), 90, 5); // est1rm ~105 -> lower, not a PR
        logSet(createPastSession("2026-01-05T09:00:00Z"), 120, 5); // est1rm ~140 -> new PR

        String response = mockMvc.perform(get("/api/people/" + personId + "/trends/exercises/" + exerciseId + "?weeks=6")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode points = objectMapper.readTree(response);

        assertEquals(3, points.size());
        assertTrue(points.get(0).get("isPr").asBoolean());
        assertFalse(points.get(1).get("isPr").asBoolean());
        assertTrue(points.get(2).get("isPr").asBoolean());
    }

    @Test
    void exerciseTrendDoesNotReflagAnOlderPrOutsideTheRequestedWindow() throws Exception {
        // A big PR set well before the window, then a smaller set inside the window --
        // the smaller set must not be marked a PR just because the seeding PR is out of view.
        logSet(createPastSession("2025-09-01T09:00:00Z"), 200, 5); // est1rm ~233, outside a 6-week window
        logSet(createPastSession("2026-01-05T09:00:00Z"), 100, 5); // est1rm ~116.7, lower than the earlier PR

        String response = mockMvc.perform(get("/api/people/" + personId + "/trends/exercises/" + exerciseId + "?weeks=6")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode points = objectMapper.readTree(response);

        assertEquals(1, points.size(), "the out-of-window session shouldn't appear as its own point");
        assertFalse(points.get(0).get("isPr").asBoolean());
    }

    @Test
    void exerciseTrendBucketsByTheRequestedZoneNotServerUtc() throws Exception {
        // 2026-01-04T23:30 America/New_York (EST, UTC-5 in January) is 2026-01-05T04:30Z --
        // a session logged late evening local time that has already rolled into the next
        // UTC calendar day. Without the zone param this used to land on "2026-01-05"
        // (wrong day, and liable to collide with a session actually logged the next day).
        long sessionId = createPastSession("2026-01-05T04:30:00Z");
        logSet(sessionId, 100, 5);

        String utcResponse = mockMvc.perform(get("/api/people/" + personId + "/trends/exercises/" + exerciseId + "?weeks=6")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals("2026-01-05", objectMapper.readTree(utcResponse).get(0).get("date").asText(),
                "default (no zone param) buckets by UTC");

        String nyResponse = mockMvc.perform(get("/api/people/" + personId + "/trends/exercises/" + exerciseId
                        + "?weeks=6&zone=America/New_York")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals("2026-01-04", objectMapper.readTree(nyResponse).get(0).get("date").asText(),
                "with zone=America/New_York the session buckets to the viewer's local calendar day");
    }

    @Test
    void overviewBucketsWorkoutCountByTheRequestedZoneNotServerUtc() throws Exception {
        // Same cross-midnight session as above, but checked against the weekly overview's
        // per-day workout counting via workoutsThisWeek/workoutsLastWeek so a session
        // doesn't appear to happen on (or get double-counted against) the wrong day. Monday in UTC,
        // still Sunday in New York: last week's.
        long sessionId = createPastSession("2026-01-05T04:30:00Z");
        logSet(sessionId, 100, 5);

        String nyResponse = mockMvc.perform(get("/api/people/" + personId
                        + "/trends/overview?weeks=4&zone=America/New_York")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode overview = objectMapper.readTree(nyResponse);
        JsonNode weeks = overview.get("weeks");
        assertEquals("2026-01-05", weeks.get(weeks.size() - 1).get("weekStart").asText(),
                "the viewer's own week");
        assertEquals(0, overview.get("workoutsThisWeek").asInt());
        assertEquals(1, overview.get("workoutsLastWeek").asInt());
    }

    @Test
    void overviewCountsSetsAndRepsPerWeek() throws Exception {
        long thisWeek = createPastSession("2026-01-05T09:00:00Z");
        logSet(thisWeek, 100, 10);
        logSet(thisWeek, 100, 8);
        logSet(thisWeek, 90, 6);
        logSet(createPastSession("2025-12-29T09:00:00Z"), 100, 5); // previous week

        JsonNode weeks = getOverview(4).get("weeks");
        JsonNode currentWeek = weeks.get(weeks.size() - 1);
        JsonNode previousWeek = weeks.get(weeks.size() - 2);

        assertEquals(3, currentWeek.get("totalSets").asInt());
        assertEquals(24, currentWeek.get("totalReps").asInt());
        assertEquals(1, previousWeek.get("totalSets").asInt());
        assertEquals(5, previousWeek.get("totalReps").asInt());
    }

    @Test
    void workoutDaysCoverTheFixedHeatmapWindowRegardlessOfTheRequestedRange() throws Exception {
        long today = createPastSession("2026-01-05T09:00:00Z");
        logSet(today, 100, 5);
        logSet(today, 100, 5);
        // ~3 months back: outside a 4-week range, but inside the fixed 182-day heatmap window.
        logSet(createPastSession("2025-10-06T09:00:00Z"), 100, 5);
        // ~11 months back: outside the heatmap window entirely.
        logSet(createPastSession("2025-02-03T09:00:00Z"), 100, 5);

        JsonNode days = getOverview(4).get("workoutDays");
        assertEquals(2, days.size(), "the heatmap window is independent of the weeks param");
        assertEquals("2025-10-06", days.get(0).get("date").asText(), "ascending by date");
        assertEquals("2026-01-05", days.get(1).get("date").asText());
        assertEquals(1, days.get(1).get("sessionCount").asInt());
        assertEquals(2, days.get(1).get("setCount").asInt(), "setCount drives the square's intensity");
    }

    @Test
    void workoutDaysBucketByTheRequestedZoneNotServerUtc() throws Exception {
        logSet(createPastSession("2026-01-05T04:30:00Z"), 100, 5); // 2026-01-04 23:30 in New York

        String response = mockMvc.perform(get("/api/people/" + personId
                        + "/trends/overview?weeks=4&zone=America/New_York")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode days = objectMapper.readTree(response).get("workoutDays");

        assertEquals(1, days.size());
        assertEquals("2026-01-04", days.get(0).get("date").asText());
    }

    @Test
    void aDaysActiveSecondsAddUpTheTimeRecordedOnItsSets() throws Exception {
        String exercisesResponse = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        long plank = ExerciseTestSupport.exerciseIdNamed(objectMapper.readTree(exercisesResponse), "Plank");

        long today = createPastSession("2026-01-05T09:00:00Z");
        logSet(today, 100, 5); // a lift records no time
        for (int seconds : new int[] {60, 1500}) {
            Map<String, Object> hold = new java.util.HashMap<>();
            hold.put("exerciseId", plank);
            hold.put("weight", 0);
            hold.put("reps", 0);
            hold.put("durationSeconds", seconds);
            mockMvc.perform(post("/api/sessions/" + today + "/sets")
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(hold)))
                    .andExpect(status().isOk());
        }
        logSet(createPastSession("2026-01-04T09:00:00Z"), 100, 5); // a day with no time at all

        JsonNode overview = getOverview(4);
        JsonNode days = overview.get("workoutDays");
        assertEquals(2, days.size());
        assertEquals("2026-01-04", days.get(0).get("date").asText());
        assertEquals(0, days.get(0).get("activeSeconds").asInt());
        assertEquals(3, days.get(1).get("setCount").asInt());
        assertEquals(1560, days.get(1).get("activeSeconds").asInt(), "every set's recorded time, summed");

        // The same seconds as the week's Active time bar, so the grid and the chart agree.
        JsonNode weeks = overview.get("weeks");
        assertEquals(1560, weeks.get(weeks.size() - 1).get("totalHoldSeconds").asInt());
    }

    @Test
    void hasAnyHistorySeparatesANewPersonFromALapsedOne() throws Exception {
        assertFalse(getOverview(4).get("hasAnyHistory").asBoolean(), "nothing logged yet");

        // Trained, but months ago -- a 4-week range is empty while history plainly exists.
        logSet(createPastSession("2025-09-01T09:00:00Z"), 100, 5);

        JsonNode overview = getOverview(4);
        assertTrue(overview.get("hasAnyHistory").asBoolean());
        JsonNode weeks = overview.get("weeks");
        for (JsonNode week : weeks) {
            assertEquals(0, week.get("workoutCount").asInt(), "the requested range really is empty");
        }
    }

    @Test
    void exerciseTrendCarriesEveryPerSessionMetricForTheChartSwitcher() throws Exception {
        long session = createPastSession("2026-01-05T09:00:00Z");
        logSet(session, 225, 1); // heaviest on the bar; est1rm 225; volume 225
        logSet(session, 185, 8); // best est1rm (~234.3) and best set volume (1480)

        String response = mockMvc.perform(get("/api/people/" + personId + "/trends/exercises/" + exerciseId + "?weeks=4")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode point = objectMapper.readTree(response).get(0);

        assertEquals(185.0, point.get("weightLb").asDouble(), "weightLb stays the best set BY EST 1RM");
        assertEquals(8, point.get("reps").asInt());
        assertEquals(225.0, point.get("heaviestWeightLb").asDouble(), "heaviest on the bar is a different set");
        assertEquals(1, point.get("heaviestWeightReps").asInt());
        assertEquals(1480.0, point.get("bestSetVolumeLb").asDouble());
        assertEquals(1705.0, point.get("sessionVolume").asDouble());
        assertEquals("load", point.get("volumeKind").asText());
        assertEquals(9, point.get("totalReps").asInt());
        assertEquals(2, point.get("setCount").asInt());
    }

    @Test
    void exerciseTrendHeaviestWeightBreaksTiesOnRepsSoBodyweightSessionsArentArbitrary() throws Exception {
        long session = createPastSession("2026-01-05T09:00:00Z");
        logSet(session, 0, 8);
        logSet(session, 0, 12);
        logSet(session, 0, 6);

        String response = mockMvc.perform(get("/api/people/" + personId + "/trends/exercises/" + exerciseId + "?weeks=4")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode point = objectMapper.readTree(response).get(0);

        assertEquals(0.0, point.get("heaviestWeightLb").asDouble());
        assertEquals(12, point.get("heaviestWeightReps").asInt(),
                "with every set at weight 0 the best rep set should win the tie, not the first one");
        assertEquals(26, point.get("totalReps").asInt());
        // An unloaded exercise's volume is its total reps, not a flat 0 lb (SessionVolume).
        assertEquals("reps", point.get("volumeKind").asText());
        assertEquals(26.0, point.get("sessionVolume").asDouble());
    }

    // The celebration's prior best. The kind is decided over EVERY set, including the excluded
    // session's; the best over the earlier sessions only. bestSessionVolumeLb is the pre-kinds
    // field an old cached client still reads, and must keep meaning weight x reps.
    @Test
    void summaryReportsThePriorSessionVolumeInTheExercisesOwnKind() throws Exception {
        long earlier = createPastSession("2026-01-05T09:00:00Z");
        logSet(earlier, 0, 10);
        logSet(earlier, 0, 10);
        long today = createPastSession("2026-01-05T11:00:00Z");
        logSet(today, 0, 30);

        JsonNode summary = getSummary(today);
        assertEquals("reps", summary.get("volumeKind").asText());
        assertEquals(20.0, summary.get("bestSessionVolume").asDouble(), "today is excluded");
        assertEquals(0.0, summary.get("bestSessionVolumeLb").asDouble());

        // One loaded set today re-reads the whole exercise in pounds: every earlier session is 0 lb.
        logSet(today, 10, 5);
        summary = getSummary(today);
        assertEquals("load", summary.get("volumeKind").asText());
        assertEquals(0.0, summary.get("bestSessionVolume").asDouble());
    }

    // No earlier session: null, never 0 -- the client's first-workout rule keys on exactly this.
    @Test
    void summaryHasNoPriorSessionVolumeOnTheFirstWorkout() throws Exception {
        long today = createPastSession("2026-01-05T11:00:00Z");
        logSet(today, 100, 5);

        JsonNode summary = getSummary(today);
        assertEquals("load", summary.get("volumeKind").asText());
        assertTrue(summary.get("bestSessionVolume").isNull());
    }

    // The Log screen's "Last time" card can switch to the session holding the volume record. It
    // must be the session whose total IS bestSessionVolume, carry its sets in logged order, and
    // exclude the session in view exactly as bestSessionVolume does.
    @Test
    void summaryCarriesTheBestVolumeSessionsSets() throws Exception {
        long older = createPastSession("2025-12-22T09:00:00Z");
        logSet(older, 100, 5); // 500 lb
        long best = createPastSession("2025-12-29T09:00:00Z");
        logSet(best, 100, 10);
        logSet(best, 110, 8); // 1880 lb
        long last = createPastSession("2026-01-05T09:00:00Z");
        logSet(last, 90, 10); // 900 lb
        long today = createPastSession("2026-01-05T11:00:00Z");
        logSet(today, 200, 20); // 4000 lb -- would win if the session in view were not excluded

        JsonNode summary = getSummary(today);
        JsonNode bestSession = summary.get("bestVolumeSession");
        assertEquals(best, bestSession.get("sessionId").asLong());
        assertEquals(last, summary.get("lastSession").get("sessionId").asLong());
        assertEquals(1880.0, summary.get("bestSessionVolume").asDouble());
        assertEquals(2, bestSession.get("sets").size());
        assertEquals(100.0, bestSession.get("sets").get(0).get("weight").asDouble());
        assertEquals(110.0, bestSession.get("sets").get(1).get("weight").asDouble());
        assertEquals("2025-12-29T09:00:00Z", bestSession.get("startedAt").asText());
    }

    // A tie stays with the EARLIER session -- the one that took the record.
    @Test
    void bestVolumeSessionTieGoesToTheEarlierSession() throws Exception {
        long first = createPastSession("2025-12-29T09:00:00Z");
        logSet(first, 100, 10);
        long repeat = createPastSession("2026-01-05T09:00:00Z");
        logSet(repeat, 100, 10);
        long today = createPastSession("2026-01-05T11:00:00Z");
        logSet(today, 50, 5);

        assertEquals(first, getSummary(today).get("bestVolumeSession").get("sessionId").asLong());
    }

    // One set with weight today turns a pull-up's measure to weight, and each bodyweight day before it totals 0.
    @Test
    void noBestVolumeSessionWhileEveryEarlierOneIsZero() throws Exception {
        logSet(createPastSession("2025-12-29T09:00:00Z"), 0, 9);
        logSet(createPastSession("2026-01-05T09:00:00Z"), 0, 8);
        long today = createPastSession("2026-01-05T11:00:00Z");
        logSet(today, 25, 5);

        assertTrue(getSummary(today).get("bestVolumeSession").isNull());
    }

    // One earlier session is a baseline, not a record: no best-volume session to show beside it,
    // although its total is still the celebration's prior.
    @Test
    void noBestVolumeSessionWithOnlyOneEarlierSession() throws Exception {
        long earlier = createPastSession("2026-01-05T09:00:00Z");
        logSet(earlier, 100, 10);
        long today = createPastSession("2026-01-05T11:00:00Z");
        logSet(today, 100, 5);

        JsonNode summary = getSummary(today);
        assertEquals(1000.0, summary.get("bestSessionVolume").asDouble());
        assertTrue(summary.get("bestVolumeSession").isNull());
    }

    private JsonNode getSummary(long excludeSessionId) throws Exception {
        String response = mockMvc.perform(get("/api/people/" + personId + "/exercises/" + exerciseId
                        + "/summary?excludeSessionId=" + excludeSessionId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }
}
