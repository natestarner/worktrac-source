package com.worktrac.backend.stats;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.worktrac.backend.billing.BillingPlan;
import com.worktrac.backend.billing.Subscription;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.billing.SubscriptionStatus;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.HistoryWorkload;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.support.StatsWorkload;
import com.worktrac.backend.user.TestCodeCache;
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

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

// The equivalence oracle for deriving the PRs board and Trends on the device
// (docs/architecture/prs-trends-from-history.md): History in, StatsService's answers out.
//
// Random, reproducible sequences of real writes (StatsWorkload: everything HistoryConvergenceTest
// drives, plus bodyweight, holds, kg, ties and week-edge workouts) are snapshotted along the way.
// Each snapshot holds exactly what a device has -- GET /history (what a converged device holds; see
// HistoryConvergenceTest) and the History window -- beside every answer the server gives for it:
// /prs, the overview at three ranges, and each exercise's records and trend at two. The frontend
// suite folds each snapshot's History and must produce the same answers (statsFromHistory.test.js).
//
// The snapshots are checked in, the way shared/record-rules pins Epley and session volume across
// both languages: this test FAILS when StatsService's answers change and the file was not
// regenerated, so a server-side change can never silently leave the device's fold behind.
//
//   Regenerate:  mvn test -Dtest=StatsFromHistoryCasesTest -Dstats.cases.write=true
//   then:        cd frontend && npx vitest run src/utils/statsFromHistory.test.js
//
// Ids are renumbered in order of first appearance, so a migration that seeds another exercise does
// not rewrite the file.
@AutoConfigureMockMvc
class StatsFromHistoryCasesTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, StatsFromHistoryCasesTest.class);
    }

    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    static final Path CASES = Path.of("..", "shared", "record-rules", "stats-from-history-cases.json");
    private static final long[] SEEDS = {1L, 42L, 20260928L};
    private static final int STEPS = 160;
    private static final int SNAPSHOT_EVERY = 40;
    // A different viewer's zone per snapshot: the week edges and "today" move with it.
    private static final List<String> ZONES = List.of("America/New_York", "Pacific/Auckland", "UTC", "America/Los_Angeles");
    private static final int[] OVERVIEW_WEEKS = {4, 12, 260};
    private static final int[] TREND_WEEKS = {12, 260};
    // Named, not the catalog's first three: a library exercise added earlier in the alphabet would
    // change the lifts, and with them the file.
    private static final List<String> LIFTS = List.of("Air Squat", "Barbell Back Squat", "Barbell Bench Press");

    @Autowired private MockMvc mockMvc;
    @Autowired private MutableClock clock;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private SubscriptionRepository subscriptionRepository;

    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final JsonNodeFactory nodes = JsonNodeFactory.instance;

    @Test
    void theCheckedInCasesAreWhatTheServerAnswersToday() throws Exception {
        ArrayNode cases = nodes.arrayNode();
        int zone = 0;
        for (long seed : SEEDS) {
            Household h = household(seed);
            for (int step = 1; step <= STEPS; step++) {
                h.workload.step();
                if (step % SNAPSHOT_EVERY == 0) {
                    String viewer = ZONES.get(zone++ % ZONES.size());
                    cases.add(snapshot("seed " + seed + ", step " + step, h, viewer));
                    // Every other snapshot again, read one minute after the viewer's next midnight:
                    // "today", the current week, the 30-day volume windows and the heatmap all move
                    // with it. Read-only, so the clock goes back afterwards and the run continues
                    // exactly as it would have.
                    if ((step / SNAPSHOT_EVERY) % 2 == 0) {
                        ZoneId z = ZoneId.of(viewer);
                        Instant midnight = LocalDate.ofInstant(clock.instant(), z).plusDays(1).atStartOfDay(z)
                                .plusMinutes(1).toInstant();
                        Duration ahead = Duration.between(clock.instant(), midnight);
                        clock.advance(ahead);
                        cases.add(snapshot("seed " + seed + ", step " + step + ", 00:01 local", h, viewer));
                        clock.advance(ahead.negated());
                    }
                }
            }
        }
        addLongStreak(cases);
        addCardio(cases);
        addNewYear(cases);
        addPullUps(cases);
        addAssistedPullUps(cases);
        addWarmups(cases);
        assertCovered(cases);

        String generated = render(cases);
        if (Boolean.getBoolean("stats.cases.write")) {
            Files.writeString(CASES, generated, StandardCharsets.UTF_8);
            return;
        }
        // Line endings normalized: a checkout that converts to CRLF holds the same cases.
        String checkedIn = Files.exists(CASES) ? Files.readString(CASES, StandardCharsets.UTF_8).replace("\r\n", "\n") : "";
        if (!generated.equals(checkedIn)) {
            fail(firstDifference(generated, checkedIn) + "\n\nStatsService's answers no longer match "
                    + CASES.normalize() + ". If the change is intended, regenerate with\n"
                    + "  mvn test -Dtest=StatsFromHistoryCasesTest -Dstats.cases.write=true\n"
                    + "and make the device's fold agree (statsFromHistory.test.js) in the same change.");
        }
    }

    // ── one household ───────────────────────────────────────────────────────────────────────────

    private record Household(String token, long personId, long accountId, StatsWorkload workload) {}

    private Household household(long seed) throws Exception {
        return household(seed, Instant.parse("2026-06-15T12:00:00Z"));
    }

    private Household household(long seed, Instant now) throws Exception {
        clock.advance(Duration.between(clock.instant(), now));
        JsonNode registration = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "stats-cases-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Nate");
        String token = registration.get("token").asText();
        long accountId = registration.get("account").get("id").asLong();
        long personId = registration.get("person").get("id").asLong();
        setPlus(accountId, true);
        long siblingId = objectMapper.readTree(request(post("/api/people"), token, Map.of("name", "Sam"))).get("id").asLong();
        long custom = objectMapper.readTree(request(post("/api/exercises"), token, Map.of("name", "Custom Lift"))).get("id").asLong();
        long hold = objectMapper.readTree(request(post("/api/exercises"), token,
                Map.of("name", "Probe Hold", "trackingType", "duration"))).get("id").asLong();

        List<Long> strength = new ArrayList<>();
        List<String> strengthNames = new ArrayList<>();
        long pullUp = -1;
        for (JsonNode e : objectMapper.readTree(mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString())) {
            if (!e.get("isGlobal").asBoolean() || !"strength".equals(e.get("trackingType").asText())) continue;
            String name = e.get("name").asText();
            if (name.equals("Pull-up")) pullUp = e.get("id").asLong();
            else if (LIFTS.contains(name)) {
                strength.add(e.get("id").asLong());
                strengthNames.add(name);
            }
        }
        assertTrue(pullUp > 0 && strength.size() == LIFTS.size(), "expected Pull-up and the three LIFTS in the seeded catalog");

        HistoryWorkload history = new HistoryWorkload(mockMvc, objectMapper, token, personId, siblingId, strength,
                custom, clock, full -> setPlus(accountId, full), seed);
        StatsWorkload workload = new StatsWorkload(history, mockMvc, objectMapper, token, personId, pullUp, hold,
                "Probe Hold", strengthNames, clock, seed);
        return new Household(token, personId, accountId, workload);
    }

    // What the random runs never hold: thirty weeks in a row (longer than every range but the last, and
    // than the Free window), with failed lifts heavier than any real one, on a day of their own too.
    private void addLongStreak(ArrayNode cases) throws Exception {
        Household h = household(7L);
        long squat = -1;
        for (JsonNode e : read("/api/exercises", h.token(), Map.of())) {
            if (e.get("name").asText().equals("Barbell Back Squat")) squat = e.get("id").asLong();
        }
        for (int week = 0; week < 30; week++) {
            Instant start = clock.instant().minus(Duration.ofDays(7L * week + 1));
            long session = objectMapper.readTree(request(post("/api/people/" + h.personId() + "/sessions"), h.token(),
                    Map.of("startedAt", start.toString()))).get("id").asLong();
            if (week != 4) {
                request(post("/api/sessions/" + session + "/sets"), h.token(),
                        Map.of("exerciseId", squat, "weight", 200 - week, "reps", 5));
            }
            if (week % 4 == 0) {
                request(post("/api/sessions/" + session + "/sets"), h.token(),
                        Map.of("exerciseId", squat, "weight", 500, "reps", 0));
            }
        }
        cases.add(snapshot("30 weeks in a row, with failed lifts", h, "America/New_York"));
        setPlus(h.accountId(), false);
        cases.add(snapshot("30 weeks in a row, with failed lifts", h, "America/New_York"));
    }

    // Distances (V178), which the random runs don't log: miles against kilometers, the ties each record
    // breaks its own way, sets too short for a pace, added weight, and a run with no distance at all.
    private void addCardio(ArrayNode cases) throws Exception {
        Household h = household(11L);
        Map<String, Long> ids = new HashMap<>();
        for (JsonNode e : read("/api/exercises", h.token(), Map.of())) ids.put(e.get("name").asText(), e.get("id").asLong());
        Object[][] sets = {
                // days ago, exercise, distance, unit, seconds, added weight
                {200, "Run", 13.1, "mi", 7200, 0}, {40, "Run", null, null, 1800, 0}, {38, "Run", 5, "km", 1500, 0},
                {38, "Run", 3.11, "mi", 1500, 0}, {30, "Run", 3.11, "mi", 1500, 0}, {29, "Run", 3.11, "mi", 1480, 0},
                {20, "Run", 0.25, "mi", 60, 0}, {12, "Run", 1, "mi", 475, 20}, {10, "Run", 2, "mi", 950, 0},
                {9, "Rowing Machine", 2000, "m", 480, 0}, {8, "Rowing Machine", 400, "m", 75, 0},
                {7, "Bike Ride", 0.5, "mi", 90, 0}, {5, "Walk", null, null, 1200, 0}, {3, "Run", 8, "km", 2700, 0},
        };
        for (Object[] s : sets) {
            Instant start = clock.instant().minus(Duration.ofDays((int) s[0]));
            long session = objectMapper.readTree(request(post("/api/people/" + h.personId() + "/sessions"), h.token(),
                    Map.of("startedAt", start.toString()))).get("id").asLong();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("exerciseId", ids.get((String) s[1]));
            body.put("weight", s[5]);
            body.put("reps", 0);
            body.put("durationSeconds", s[4]);
            if (s[2] != null) {
                body.put("distance", s[2]);
                body.put("distanceUnit", s[3]);
            }
            request(post("/api/sessions/" + session + "/sets"), h.token(), body);
        }
        cases.add(snapshot("cardio with distances", h, "America/New_York"));
        setPlus(h.accountId(), false);
        cases.add(snapshot("cardio with distances", h, "America/New_York"));
    }

    // Read half an hour into the viewer's New Year's Day, so this week and both 30-day windows straddle the
    // year: weights in quarter kilos, body weight then weight, and sets a timed routine saved with a number
    // nobody knew, which count as sets, reps and time and are in no record.
    private void addNewYear(ArrayNode cases) throws Exception {
        Instant newYear = Instant.parse("2027-01-01T05:30:00Z");
        Household h = household(13L, newYear.minus(Duration.ofDays(6)));
        request(put("/api/account/default-unit"), h.token(), Map.of("defaultUnit", "kg"));
        Map<String, Long> ids = new HashMap<>();
        for (JsonNode e : read("/api/exercises", h.token(), Map.of())) ids.put(e.get("name").asText(), e.get("id").asLong());
        Object[][] sets = {
                // hours ago, exercise, weight, reps, seconds it took, the number nobody knew
                {24 * 60, "Barbell Bench Press", 41.25, 8, null, null}, {24 * 31, "Barbell Bench Press", 43.75, 6, null, null},
                {24 * 30, "Pull-up", 0, 12, null, null}, {24 * 29, "Pull-up", 11.25, 5, null, null},
                {24 * 5, "Barbell Bench Press", 0, 10, 40, "weightNotRecorded"}, {24 * 4, "Barbell Bench Press", 45, 0, 35, "repsNotRecorded"},
                {24 * 4, "Air Squat", 0, 0, 50, "repsNotRecorded"}, {2, "Pull-up", 0, 13, 30, null},
                {2, "Barbell Bench Press", 43.75, 6, 45, null}, {0, "Barbell Bench Press", 43.75, 7, null, null},
        };
        for (Object[] s : sets) {
            Instant start = newYear.minus(Duration.ofHours((int) s[0]));
            // Only a live set carries what a timed routine knew.
            String path = "/api/people/" + h.personId() + "/live-sets";
            if (start.isBefore(clock.instant())) {
                path = "/api/sessions/" + objectMapper.readTree(request(post("/api/people/" + h.personId() + "/sessions"), h.token(),
                        Map.of("startedAt", start.toString()))).get("id").asLong() + "/sets";
            } else {
                clock.advance(Duration.between(clock.instant(), start));
            }
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("exerciseId", ids.get((String) s[1]));
            body.put("weight", s[2]);
            body.put("reps", s[3]);
            if (s[4] != null) body.put("elapsedSeconds", s[4]);
            if (s[5] != null) body.put((String) s[5], true);
            request(post(path), h.token(), body);
        }
        cases.add(snapshot("New Year, with numbers nobody knew", h, "America/New_York"));
    }

    // The same exercise with weight on some days and without on others, where 35 reps used to outrank 25 lb x 8.
    private void addPullUps(ArrayNode cases) throws Exception {
        Household h = household(17L);
        long pullUp = 0;
        for (JsonNode e : read("/api/exercises", h.token(), Map.of())) {
            if (e.get("name").asText().equals("Pull-up")) pullUp = e.get("id").asLong();
        }
        // days ago, then weight and reps, set by set
        int[][] workouts = {{60, 0, 20}, {50, 0, 35}, {40, 25, 8, 0, 36}, {30, 0, 36}, {20, 0, 37}, {10, 25, 9, 0, 5}, {3, 10, 12}};
        for (int[] w : workouts) {
            long session = objectMapper.readTree(request(post("/api/people/" + h.personId() + "/sessions"), h.token(),
                    Map.of("startedAt", clock.instant().minus(Duration.ofDays(w[0])).toString()))).get("id").asLong();
            for (int i = 1; i < w.length; i += 2) {
                request(post("/api/sessions/" + session + "/sets"), h.token(),
                        Map.of("exerciseId", pullUp, "weight", w[i], "reps", w[i + 1]));
            }
        }
        cases.add(snapshot("pull-ups with and without weight", h, "America/New_York"));
    }

    // A machine whose number is help: less is better, however many reps the easier set had, and none at all is
    // the best. Beside a lift that weighs something, so the total is seen to leave the help out.
    private void addAssistedPullUps(ArrayNode cases) throws Exception {
        Household h = household(19L);
        Map<String, Long> ids = new HashMap<>();
        for (JsonNode e : read("/api/exercises", h.token(), Map.of())) ids.put(e.get("name").asText(), e.get("id").asLong());
        long machine = ids.get("Assisted Pull-up Machine");
        // days ago, then help and reps, set by set
        double[][] workouts = {{300, 100, 6}, {60, 80, 12, 60, 8}, {50, 60, 8}, {40, 60, 9, 100, 20}, {30, 40, 5}, {20, 0, 2, 40, 9}, {10, 0, 3},
                {5, 22.5, 12}, {3, 60, 0}};
        for (double[] w : workouts) {
            long session = objectMapper.readTree(request(post("/api/people/" + h.personId() + "/sessions"), h.token(),
                    Map.of("startedAt", clock.instant().minus(Duration.ofDays((long) w[0])).toString()))).get("id").asLong();
            for (int i = 1; i < w.length; i += 2) {
                request(post("/api/sessions/" + session + "/sets"), h.token(),
                        Map.of("exerciseId", machine, "weight", w[i], "reps", (int) w[i + 1]));
            }
            request(post("/api/sessions/" + session + "/sets"), h.token(),
                    Map.of("exerciseId", ids.get("Barbell Bench Press"), "weight", 100, "reps", 5));
        }
        cases.add(snapshot("assisted pull-ups", h, "America/New_York"));
        setPlus(h.accountId(), false);
        cases.add(snapshot("assisted pull-ups", h, "America/New_York"));
    }

    // Warm-ups, which count for nothing but the workout and its time. Each one here would change an answer if it
    // did count: the heaviest, the longest and the most reps are all warm-ups, and one day has nothing else.
    private void addWarmups(ArrayNode cases) throws Exception {
        Household h = household(23L);
        Map<String, Long> ids = new HashMap<>();
        for (JsonNode e : read("/api/exercises", h.token(), Map.of())) ids.put(e.get("name").asText(), e.get("id").asLong());
        long bench = ids.get("Barbell Bench Press");
        long plank = ids.get("Plank");
        // days ago, then weight, reps, seconds and whether it was a warm-up, set by set
        int[][] workouts = {
                {40, 45, 40, 0, 1, 95, 5, 0, 1, 135, 5, 0, 0, 135, 5, 0, 0},
                {20, 315, 5, 0, 1, 140, 5, 0, 0, 0, 0, 300, 1, 0, 0, 60, 0},
                {10, 45, 10, 0, 1, 0, 0, 30, 1},
                {2, 45, 10, 0, 1, 145, 5, 0, 0, 145, 4, 0, 0}};
        for (int[] w : workouts) {
            long session = objectMapper.readTree(request(post("/api/people/" + h.personId() + "/sessions"), h.token(),
                    Map.of("startedAt", clock.instant().minus(Duration.ofDays(w[0])).toString()))).get("id").asLong();
            for (int i = 1; i < w.length; i += 4) {
                Map<String, Object> numbers = new HashMap<>(Map.of("weight", w[i], "reps", w[i + 1]));
                if (w[i + 2] > 0) numbers.put("durationSeconds", w[i + 2]);
                Map<String, Object> logged = new HashMap<>(numbers);
                logged.put("exerciseId", w[i + 2] > 0 ? plank : bench);
                long set = objectMapper.readTree(request(post("/api/sessions/" + session + "/sets"), h.token(), logged))
                        .at("/set/id").asLong();
                if (w[i + 3] == 1) {
                    numbers.put("warmup", true);
                    request(patch("/api/sets/" + set), h.token(), numbers);
                }
            }
        }
        cases.add(snapshot("warm-ups", h, "America/New_York"));
    }

    // ── one snapshot: what the device holds, and what the server says about it ─────────────────

    private ObjectNode snapshot(String name, Household h, String zone) throws Exception {
        String p = "/api/people/" + h.personId();
        boolean plus = subscriptionRepository.findByAccountId(h.accountId()).orElseThrow().getPlan() != BillingPlan.FREE;

        JsonNode history = read(p + "/history", h.token(), Map.of());
        ObjectNode expected = nodes.objectNode();
        JsonNode prs = read(p + "/prs", h.token(), Map.of());
        expected.set("prs", prs);
        ObjectNode overview = expected.putObject("overview");
        for (int weeks : OVERVIEW_WEEKS) {
            overview.set(String.valueOf(weeks), read(p + "/trends/overview", h.token(), Map.of("weeks", String.valueOf(weeks), "zone", zone)));
        }
        // Every exercise with a set in view -- the PRs board's rows are exactly those.
        ObjectNode exercises = expected.putObject("exercises");
        for (JsonNode row : prs) {
            long exerciseId = row.get("exerciseId").asLong();
            ObjectNode one = exercises.putObject(String.valueOf(exerciseId));
            one.set("records", read(p + "/exercises/" + exerciseId + "/records", h.token(), Map.of("zone", zone)));
            ObjectNode trend = one.putObject("trend");
            for (int weeks : TREND_WEEKS) {
                trend.set(String.valueOf(weeks), read(p + "/trends/exercises/" + exerciseId, h.token(),
                        Map.of("weeks", String.valueOf(weeks), "zone", zone)));
            }
        }

        ObjectNode snapshot = nodes.objectNode();
        snapshot.put("name", name);
        snapshot.put("now", clock.instant().toString());
        snapshot.put("zone", zone);
        snapshot.put("plan", plus ? "PLUS" : "FREE");
        snapshot.set("historyWindow", read(p + "/history-window", h.token(), Map.of()));
        snapshot.set("history", history);
        snapshot.set("expected", expected);
        return renumber(snapshot);
    }

    // Exercise and workout ids, renumbered in order of first appearance (History first, then the
    // server's answers), everywhere they occur -- including the keys of `expected.exercises`.
    private ObjectNode renumber(ObjectNode snapshot) {
        Map<Long, Long> exercises = new HashMap<>();
        Map<Long, Long> sessions = new HashMap<>();
        for (JsonNode session : snapshot.get("history")) {
            sessions.computeIfAbsent(session.get("id").asLong(), k -> (long) sessions.size() + 1);
            for (JsonNode entry : session.get("entries")) {
                exercises.computeIfAbsent(entry.get("exerciseId").asLong(), k -> (long) exercises.size() + 1);
            }
        }
        for (JsonNode session : snapshot.get("history")) ((ObjectNode) session).put("id", sessions.get(session.get("id").asLong()));
        rewrite(snapshot, exercises, sessions);
        ObjectNode byExercise = (ObjectNode) snapshot.get("expected").get("exercises");
        ObjectNode renumbered = nodes.objectNode();
        // By number, not text: as text "1000" sorts before "999", so the file would change whenever the
        // library grew enough to push the ids past a power of ten.
        TreeSet<Long> ids = new TreeSet<>();
        iterable(byExercise.fieldNames()).forEach(key -> ids.add(Long.parseLong(key)));
        ids.forEach(id -> renumbered.set(
                String.valueOf(exercises.computeIfAbsent(id, k -> (long) exercises.size() + 1)), byExercise.get(String.valueOf(id))));
        ((ObjectNode) snapshot.get("expected")).set("exercises", renumbered);
        return snapshot;
    }

    private void rewrite(JsonNode node, Map<Long, Long> exercises, Map<Long, Long> sessions) {
        if (node instanceof ObjectNode object) {
            for (String field : new ArrayList<>(iterable(object.fieldNames()))) {
                JsonNode value = object.get(field);
                if (field.equals("exerciseId") && value.isNumber()) {
                    object.put(field, exercises.computeIfAbsent(value.asLong(), k -> (long) exercises.size() + 1));
                } else if (field.equals("sessionId") && value.isNumber()) {
                    object.put(field, sessions.computeIfAbsent(value.asLong(), k -> (long) sessions.size() + 1));
                } else {
                    rewrite(value, exercises, sessions);
                }
            }
        } else if (node instanceof ArrayNode array) {
            array.forEach(child -> rewrite(child, exercises, sessions));
        }
    }

    // ── non-vacuous: the cases must actually contain what makes this fold hard ───────────────────

    private void assertCovered(ArrayNode cases) {
        Set<String> seen = new HashSet<>();
        for (JsonNode c : cases) {
            if (c.get("plan").asText().equals("FREE") && c.get("historyWindow").get("hiddenSessions").asInt() > 0) seen.add("a Free snapshot with History behind the window");
            ZoneId zone = ZoneId.of(c.get("zone").asText());
            Map<String, Integer> repeats = new HashMap<>();
            if (c.get("name").asText().endsWith("00:01 local")) seen.add("a snapshot read just after the viewer's midnight");
            for (JsonNode session : c.get("history")) {
                Instant startedAt = Instant.parse(session.get("startedAt").asText());
                if (!LocalDate.ofInstant(startedAt, zone).equals(LocalDate.ofInstant(startedAt, ZoneOffset.UTC))) seen.add("a workout on a different day in the viewer's zone than in UTC");
                var transition = zone.getRules().nextTransition(startedAt.minus(Duration.ofHours(1)));
                if (transition != null && !transition.getInstant().isAfter(startedAt.plus(Duration.ofHours(1)))) {
                    seen.add("a workout within an hour of a daylight-saving change in the viewer's zone");
                }
                for (JsonNode entry : session.get("entries")) {
                    for (JsonNode set : entry.get("sets")) {
                        if (set.get("reps").asInt() == 0 && set.path("durationSeconds").isNull()) seen.add("a failed lift");
                        if ("kg".equals(set.get("unit").asText())) seen.add("a kg set");
                        if (set.path("weightNotRecorded").asBoolean()) seen.add("a weight nobody knew");
                        if (set.path("repsNotRecorded").asBoolean()) seen.add("reps nobody knew");
                        if (set.path("warmup").asBoolean()) seen.add("a warm-up");
                        if (repeats.merge(entry.get("exerciseId") + "|" + set.get("weight") + "|" + set.get("reps") + "|" + set.get("durationSeconds") + "|" + set.get("unit"), 1, Integer::sum) == 2) seen.add("the same set twice (a tie)");
                    }
                }
            }
            // The zone must have reached the server: some answer is dated in the viewer's zone rather
            // than UTC. (The first generation passed every other check with the zone silently
            // falling back to UTC.)
            Map<Long, Instant> startedAt = new HashMap<>();
            c.get("history").forEach(s -> startedAt.put(s.get("id").asLong(), Instant.parse(s.get("startedAt").asText())));
            for (JsonNode exercise : c.get("expected").get("exercises")) {
                for (JsonNode points : exercise.get("trend")) {
                    for (JsonNode point : points) {
                        Instant at = startedAt.get(point.get("sessionId").asLong());
                        if (at != null && !point.get("date").asText().equals(LocalDate.ofInstant(at, ZoneOffset.UTC).toString())) {
                            seen.add("a server answer dated in the viewer's zone, not UTC");
                        }
                    }
                }
            }
            JsonNode fourWeeks = c.get("expected").get("overview").get("4");
            if (fourWeeks.get("currentStreakWeeks").asInt() > 26) seen.add("a streak longer than the range");
            if (fourWeeks.get("streakMayBeLonger").asBoolean()) seen.add("a streak that reaches the Free window's edge");
            for (JsonNode row : c.get("expected").get("prs")) {
                if (row.get("measures").hasNonNull("longestDistance") && !row.get("measures").hasNonNull("bestPace")) seen.add("a distance too short for a pace");
                if (row.get("measures").hasNonNull("bestPace")) seen.add("a pace record");
                if (row.get("bodyweightOnly").asBoolean()) seen.add("a bodyweight-only exercise");
                if (row.get("durationTracked").asBoolean()) seen.add("a hold");
                if (row.get("durationTracked").asBoolean() && row.get("best").get("weight").asDouble() > 0) seen.add("a hold with added load");
            }
        }
        List<String> required = List.of("a Free snapshot with History behind the window",
                "a workout on a different day in the viewer's zone than in UTC",
                "a server answer dated in the viewer's zone, not UTC", "a snapshot read just after the viewer's midnight",
                "a workout within an hour of a daylight-saving change in the viewer's zone", "a kg set", "the same set twice (a tie)",
                "a failed lift", "a streak longer than the range", "a streak that reaches the Free window's edge",
                "a weight nobody knew", "reps nobody knew", "a bodyweight-only exercise", "a hold", "a hold with added load", "a pace record", "a distance too short for a pace", "a warm-up");
        List<String> missing = required.stream().filter(r -> !seen.contains(r)).toList();
        assertEquals(List.of(), missing, "the generated cases never contain these, so they would prove nothing about them");
    }

    // ── helpers ────────────────────────────────────────────────────────────────────────────────

    // One snapshot per line, so a regenerated file diffs by snapshot rather than as one giant line.
    private String render(ArrayNode cases) throws Exception {
        StringBuilder out = new StringBuilder("{\"generatedBy\":\"backend StatsFromHistoryCasesTest -- do not edit by hand\",\"cases\":[\n");
        for (int i = 0; i < cases.size(); i++) {
            out.append(objectMapper.writeValueAsString(cases.get(i))).append(i + 1 < cases.size() ? ",\n" : "\n");
        }
        return out.append("]}\n").toString();
    }

    private static String firstDifference(String generated, String checkedIn) {
        String[] a = generated.split("\n");
        String[] b = checkedIn.split("\n");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            String x = i < a.length ? a[i] : "<nothing>";
            String y = i < b.length ? b[i] : "<nothing>";
            if (!x.equals(y)) {
                int at = 0;
                while (at < Math.min(x.length(), y.length()) && x.charAt(at) == y.charAt(at)) at++;
                int from = Math.max(0, at - 120);
                return "First difference at line " + (i + 1) + ", column " + at + ":\n  server now: ..."
                        + x.substring(from, Math.min(x.length(), at + 120)) + "\n  checked in: ..."
                        + y.substring(Math.min(from, y.length()), Math.min(y.length(), at + 120));
            }
        }
        return "no line differs (line endings?)";
    }

    // Query parameters through param(), never pasted into the path pre-encoded: MockMvc encodes the
    // path again, and a zone that arrived as "America%2FNew_York" silently fell back to UTC on the
    // server -- every zoned snapshot of the first generation was really a UTC one.
    private JsonNode read(String path, String token, Map<String, String> params) throws Exception {
        var request = get(path).header("Authorization", "Bearer " + token);
        params.forEach(request::param);
        var response = mockMvc.perform(request).andReturn().getResponse();
        assertEquals(200, response.getStatus(), path + " " + params);
        return objectMapper.readTree(response.getContentAsString());
    }

    private String request(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder builder, String token,
                           Map<String, Object> body) throws Exception {
        return mockMvc.perform(builder.header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new LinkedHashMap<>(body)))).andReturn().getResponse().getContentAsString();
    }

    private void setPlus(long accountId, boolean plus) {
        Subscription subscription = subscriptionRepository.findByAccountId(accountId).orElseThrow();
        subscription.setStatus(plus ? SubscriptionStatus.ACTIVE : SubscriptionStatus.FREE);
        subscription.setPlan(plus ? BillingPlan.PLUS : BillingPlan.FREE);
        subscriptionRepository.save(subscription);
    }

    private static <T> List<T> iterable(java.util.Iterator<T> iterator) {
        List<T> list = new ArrayList<>();
        iterator.forEachRemaining(list::add);
        return list;
    }
}
