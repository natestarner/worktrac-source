package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.BillingTestSupport;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import com.worktrac.backend.workoutsession.WorkoutSession;
import com.worktrac.backend.workoutsession.WorkoutSessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// The time zone a workout was recorded in (V205). Three rules matter most: it is the device's zone at the
// tap, however late the request arrives; it is fixed when the workout starts; and nothing about it can ever
// refuse a set. And nothing reads it yet, so no workout may change day because of it.
@AutoConfigureMockMvc
class WorkoutTimeZoneTest extends AbstractIntegrationTest {

    private static final String NEW_YORK = "America/New_York";
    private static final String LOS_ANGELES = "America/Los_Angeles";
    private static final String TOKYO = "Asia/Tokyo";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, WorkoutTimeZoneTest.class);
    }

    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private MutableClock clock;
    @Autowired private WorkoutSessionRepository sessions;
    @Autowired private SubscriptionRepository subscriptionRepository;
    @Autowired private TestCodeCache testCodeCache;
    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private String token;
    private long personId;
    private long exerciseId;

    @BeforeEach
    void setUp() throws Exception {
        clock.reset();
        JsonNode registration = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "zone-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Nate");
        token = registration.get("token").asText();
        personId = registration.get("person").get("id").asLong();
        BillingTestSupport.makePlus(subscriptionRepository, registration.get("account").get("id").asLong());
        exerciseId = read("/api/exercises").get(0).get("id").asLong();
    }

    // ── What is stored ─────────────────────────────────────────────────────────────────────────

    // Either side of a daylight saving change the clock can read the same time twice. The instant tells the
    // two apart, and the zone's name (not an offset) says what the clock read at each.
    @Test
    void aWorkoutOnEachSideOfADaylightSavingChangeReadsAsTheClockDid() throws Exception {
        WorkoutSession summer = session(pastWorkout("2025-11-02T05:30:00Z", NEW_YORK));
        WorkoutSession winter = session(pastWorkout("2025-11-02T06:30:00Z", NEW_YORK));
        assertThat(wallClock(summer)).isEqualTo("2025-11-02T01:30").isEqualTo(wallClock(winter));
        assertThat(summer.getStartedAt()).isBefore(winter.getStartedAt());

        assertThat(wallClock(session(pastWorkout("2025-07-01T22:00:00Z", NEW_YORK)))).isEqualTo("2025-07-01T18:00");
        assertThat(wallClock(session(pastWorkout("2025-12-01T22:00:00Z", NEW_YORK)))).isEqualTo("2025-12-01T17:00");
    }

    @Test
    void aWorkoutAcrossMidnightIsOneWorkoutOnTheDayItStarted() throws Exception {
        Instant start = Instant.parse("2026-01-10T04:40:00Z"); // 11:40 PM on the 9th in New York
        long first = liveSet(personId, start, NEW_YORK);
        long afterMidnight = liveSet(personId, start.plus(Duration.ofMinutes(40)), NEW_YORK);
        assertThat(afterMidnight).isEqualTo(first);
        assertThat(wallClock(session(first))).isEqualTo("2026-01-09T23:40");
    }

    @Test
    void theZoneIsTheOneAtTheTapHoweverLateTheSetArrives() throws Exception {
        Instant gym = clock.instant().minus(Duration.ofHours(30));
        // Logged with no signal in New York, then in Los Angeles the next day; both sent from there.
        long home = liveSet(personId, gym, NEW_YORK);
        long away = liveSet(personId, gym.plus(Duration.ofHours(24)), LOS_ANGELES);
        assertThat(away).isNotEqualTo(home);
        assertThat(zoneOf(home)).isEqualTo(NEW_YORK);
        assertThat(zoneOf(away)).isEqualTo(LOS_ANGELES);
    }

    @Test
    void aWorkoutKeepsTheZoneItStartedIn() throws Exception {
        Instant start = clock.instant().minus(Duration.ofHours(3));
        long workout = liveSet(personId, start, NEW_YORK);
        assertThat(liveSet(personId, start.plus(Duration.ofHours(2)), "America/Chicago")).isEqualTo(workout);
        assertThat(zoneOf(workout)).isEqualTo(NEW_YORK);

        // Correcting its times from somewhere else doesn't move where it was done.
        send(post("/api/people/" + personId + "/sessions/live/end"), Map.of());
        send(patch("/api/sessions/" + workout), Map.of("startedAt", start.minus(Duration.ofHours(1)).toString()));
        assertThat(zoneOf(workout)).isEqualTo(NEW_YORK);
    }

    @Test
    void everyWayToStartAWorkoutKeepsTheZone() throws Exception {
        Instant start = clock.instant().minus(Duration.ofHours(40));
        Map<String, Object> run = Map.of("key", UUID.randomUUID().toString(), "routineName", "Legs");
        long routine = objectMapper.readTree(send(post("/api/people/" + personId + "/sessions/live/start"),
                Map.of("startedAt", start.toString(), "routineRun", run, "timeZone", NEW_YORK))).get("id").asLong();
        assertThat(zoneOf(routine)).isEqualTo(NEW_YORK);

        // A routine's set far from any workout opens its own, as a timed review saved on another day does.
        long review = liveSet(personId, start.plus(Duration.ofHours(20)), TOKYO,
                Map.of("routineRun", Map.of("key", UUID.randomUUID().toString(), "routineName", "Legs")));
        assertThat(zoneOf(review)).isEqualTo(TOKYO);

        assertThat(zoneOf(pastWorkout("2026-01-05T09:00:00Z", LOS_ANGELES))).isEqualTo(LOS_ANGELES);

        JsonNode note = objectMapper.readTree(send(put("/api/people/" + personId + "/live-exercise-notes"),
                Map.of("exerciseId", exerciseId, "note", "Slow", "timeZone", "Europe/Paris")));
        assertThat(zoneOf(note.get("sessionId").asLong())).isEqualTo("Europe/Paris");
    }

    // One person's phone logs for another: the zone is where the phone is, for each of their workouts.
    @Test
    void loggingForSomeoneElseGivesTheirWorkoutTheDevicesZone() throws Exception {
        long sam = objectMapper.readTree(send(post("/api/people"), Map.of("name", "Sam"))).get("id").asLong();
        assertThat(zoneOf(liveSet(sam, clock.instant(), NEW_YORK))).isEqualTo(NEW_YORK);
        assertThat(zoneOf(liveSet(personId, clock.instant(), LOS_ANGELES))).isEqualTo(LOS_ANGELES);
    }

    // ── What is not ────────────────────────────────────────────────────────────────────────────

    // Older apps send nothing. The rest is what a broken device, a private browser or a zone newer than the
    // server's own list could send. All of them are a saved set in a workout that doesn't say.
    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "  ", "Etc/Unknown", "Mars/Olympus_Mons", "america/new_york", "+05:30", "GMT-0500", "EDT",
            "America/New_York; DROP TABLE", "undefined",
            "America/Argentina/A_Name_Far_Longer_Than_Any_Zone_Has_Ever_Been_Or_Would_Ever_Fit_In_The_Column"})
    void aZoneNobodyKnowsIsLeftOutAndTheSetIsSaved(String zone) throws Exception {
        assertThat(zoneOf(liveSet(personId, clock.instant(), zone))).isNull();
        assertThat(zoneOf(pastWorkout("2026-01-05T09:00:00Z", zone))).isNull();
    }

    // Older names and private browsers' UTC are real zones, kept as sent and never rewritten.
    @ParameterizedTest
    @ValueSource(strings = {"Asia/Calcutta", "Asia/Kolkata", "US/Eastern", "UTC", "America/Argentina/ComodRivadavia"})
    void aNameThatIsRealIsKeptAsItWasSent(String zone) throws Exception {
        assertThat(zoneOf(liveSet(personId, clock.instant(), zone))).isEqualTo(zone);
    }

    // Started on an app that says nothing, continued on one that does: where it started stays unknown.
    @Test
    void aWorkoutThatDidNotSayIsNeverFilledInLater() throws Exception {
        long workout = liveSet(personId, clock.instant().minus(Duration.ofHours(1)), null);
        assertThat(liveSet(personId, clock.instant(), NEW_YORK)).isEqualTo(workout);
        assertThat(zoneOf(workout)).isNull();
    }

    // ── What it must not change ────────────────────────────────────────────────────────────────

    @Test
    void noWorkoutChangesDayBecauseOfItsZone() throws Exception {
        String at = Instant.now().minus(Duration.ofDays(2)).toString();
        long none = pastWorkout(at, null);
        long tokyo = pastWorkout(at, TOKYO);
        for (long id : List.of(none, tokyo)) {
            send(post("/api/sessions/" + id + "/sets"), Map.of("exerciseId", exerciseId, "weight", 100, "reps", 5));
        }
        for (String viewer : List.of("UTC", NEW_YORK, TOKYO)) {
            JsonNode days = read("/api/people/" + personId + "/trends/overview?weeks=6&zone=" + viewer).get("workoutDays");
            assertThat(days).as("both on the viewer's one day, in " + viewer).hasSize(1);
            assertThat(days.get(0).get("sessionCount").asInt()).isEqualTo(2);
        }
        assertThat(read("/api/people/" + personId + "/history").toString()).doesNotContain(TOKYO);
    }

    // ── The file ───────────────────────────────────────────────────────────────────────────────

    @Test
    void anExportCarriesTheZoneAndAnImportBringsItBackOnce() throws Exception {
        liveSet(personId, Instant.parse("2026-01-05T04:30:00Z"), NEW_YORK);
        liveSet(personId, Instant.parse("2026-01-07T04:30:00Z"), null);
        String csv = csv(personId);
        String[] lines = csv.split("\n");
        assertThat(lines[0].trim()).endsWith(",Time Zone");
        assertThat(lines[1].trim()).startsWith("2026-01-05,04:30:00,").endsWith("," + NEW_YORK);
        assertThat(lines[2].trim()).endsWith(",");

        long sam = objectMapper.readTree(send(post("/api/people"), Map.of("name", "Sam"))).get("id").asLong();
        assertThat(importInto(sam, csv).get("setCount").asInt()).isEqualTo(2);
        assertThat(csv(sam)).isEqualTo(csv);
        assertThat(importInto(sam, csv).get("setCount").asInt()).isZero();

        // 2.4's file has no such column. It is the same sets, and to somebody new, workouts that don't say.
        String older = csv.lines().map(l -> l.trim().replaceAll(",[^,]*$", "")).reduce((a, b) -> a + "\n" + b).orElseThrow();
        assertThat(importInto(sam, older).get("setCount").asInt()).isZero();
        assertThat(csv(sam)).isEqualTo(csv);
        long kim = objectMapper.readTree(send(post("/api/people"), Map.of("name", "Kim"))).get("id").asLong();
        assertThat(importInto(kim, older).get("setCount").asInt()).isEqualTo(2);
        assertThat(csv(kim).split("\n")[1].trim()).endsWith(",");
    }

    @Test
    void aZoneInAFileNeverCostsARow() throws Exception {
        JsonNode result = importInto(personId, """
                Exercise,Date,Reps,Time Zone
                Push-up,2026-01-05,10,Somewhere
                Push-up,2026-01-06,10,
                Push-up,2026-01-07,10,Europe/London
                """);
        assertThat(result.get("setCount").asInt()).isEqualTo(3);
        assertThat(result.get("rowErrors")).isEmpty();
        String[] lines = csv(personId).split("\n");
        assertThat(lines[1].trim()).endsWith(",");
        assertThat(lines[2].trim()).endsWith(",");
        assertThat(lines[3].trim()).endsWith(",Europe/London");
    }

    // ── helpers ────────────────────────────────────────────────────────────────────────────────

    private long liveSet(long person, Instant at, String zone) throws Exception {
        return liveSet(person, at, zone, Map.of());
    }

    /** The workout the set landed in. */
    private long liveSet(long person, Instant at, String zone, Map<String, Object> more) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("exerciseId", exerciseId, "weight", 100, "reps", 5,
                "clientLoggedAt", at.toString()));
        if (zone != null) body.put("timeZone", zone);
        body.putAll(more);
        return objectMapper.readTree(send(post("/api/people/" + person + "/live-sets"), body)).get("session").get("id").asLong();
    }

    private long pastWorkout(String startedAt, String zone) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("startedAt", startedAt));
        if (zone != null) body.put("timeZone", zone);
        return objectMapper.readTree(send(post("/api/people/" + personId + "/sessions"), body)).get("id").asLong();
    }

    private WorkoutSession session(long id) {
        return sessions.findById(id).orElseThrow();
    }

    private String zoneOf(long id) {
        return session(id).getTimeZone();
    }

    private static String wallClock(WorkoutSession session) {
        return LocalDateTime.ofInstant(session.getStartedAt(), ZoneId.of(session.getTimeZone())).toString();
    }

    private JsonNode importInto(long person, String csv) throws Exception {
        return objectMapper.readTree(send(post("/api/people/" + person + "/import"), Map.of("filename", "f.csv", "csv", csv)));
    }

    private String csv(long person) throws Exception {
        return mockMvc.perform(get("/api/people/" + person + "/export.csv").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private JsonNode read(String path) throws Exception {
        return objectMapper.readTree(mockMvc.perform(get(path).header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private String send(MockHttpServletRequestBuilder request, Map<String, Object> body) throws Exception {
        return mockMvc.perform(request.header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().is2xxSuccessful()).andReturn().getResponse().getContentAsString();
    }
}
