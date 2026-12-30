package com.worktrac.backend;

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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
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

/**
 * Saving a timed routine (phase 5): the start that starts the workout, where the review's sets land
 * (never in a later day's workout, Nate's #7), what a timed step saves beside its measure, and the
 * records that skip a Countdown's time and a weight not recorded.
 */
@AutoConfigureMockMvc
class TimedRoutineSaveTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, TimedRoutineSaveTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private JdbcTemplate jdbcTemplate;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long personId;
    private long bench;
    private long plank;
    private Instant now;

    @BeforeEach
    void setUp() throws Exception {
        // Microseconds: SQL Server's DATETIME2 keeps 100ns steps, and Linux's clock (CI) has nanoseconds
        // a round trip would round away (Windows' clock never shows it).
        now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        String email = "timed-save-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registered.get("token").asText();
        personId = registered.get("person").get("id").asLong();

        JsonNode exercises = read(mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString());
        Long strength = null;
        Long duration = null;
        for (JsonNode exercise : exercises) {
            if ("duration".equals(exercise.get("trackingType").asText())) {
                if (duration == null) duration = exercise.get("id").asLong();
            } else if (strength == null) {
                strength = exercise.get("id").asLong();
            }
        }
        bench = strength;
        plank = duration;
    }

    // ── helpers ──────────────────────────────────────────────────────────────────────────────

    private JsonNode read(String body) throws Exception {
        return objectMapper.readTree(body);
    }

    private static Map<String, Object> run(String key, Instant startedAt) {
        Map<String, Object> m = new HashMap<>();
        m.put("key", key);
        m.put("routineName", "Family HIIT");
        m.put("startedAt", startedAt.toString());
        return m;
    }

    private JsonNode start(Map<String, Object> run, Instant at) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("startedAt", at.toString());
        body.put("routineRun", run);
        return read(mockMvc.perform(post("/api/people/" + personId + "/sessions/live/start")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private JsonNode log(Map<String, Object> extra) throws Exception {
        Map<String, Object> body = new HashMap<>(extra);
        body.putIfAbsent("idempotencyKey", UUID.randomUUID().toString());
        return read(mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private static Map<String, Object> set(long exerciseId, int weight, int reps, Instant at) {
        Map<String, Object> m = new HashMap<>();
        m.put("exerciseId", exerciseId);
        m.put("weight", weight);
        m.put("reps", reps);
        m.put("clientLoggedAt", at.toString());
        return m;
    }

    private JsonNode fetch(String path) throws Exception {
        return read(mockMvc.perform(get(path)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private JsonNode liveSession() throws Exception {
        String body = mockMvc.perform(get("/api/people/" + personId + "/sessions/live")
                        .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        return body.isBlank() ? null : read(body);
    }

    private Long runSession(String key) {
        return jdbcTemplate.queryForObject(
                "SELECT workout_session_id FROM routine_runs WHERE client_key = ?", Long.class, key);
    }

    // ── starting the workout ─────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("Starting a timed routine starts the workout")
    class Start {

        @Test
        @DisplayName("opens a live workout at the routine's start, named for the routine, and ties the run to it")
        void opensAndTies() throws Exception {
            String key = UUID.randomUUID().toString();
            Instant at = now.minusSeconds(30);
            JsonNode session = start(run(key, at), at);

            JsonNode live = liveSession();
            assertThat(live).isNotNull();
            assertThat(live.get("id").asLong()).isEqualTo(session.get("id").asLong());
            assertThat(Instant.parse(live.get("startedAt").asText())).isEqualTo(at);
            assertThat(runSession(key)).isEqualTo(session.get("id").asLong());
            assertThat(jdbcTemplate.queryForObject("SELECT routine_name FROM workout_sessions WHERE id = ?",
                    String.class, session.get("id").asLong())).isEqualTo("Family HIIT");
        }

        @Test
        @DisplayName("a replayed start returns the same workout and opens nothing new")
        void replay() throws Exception {
            String key = UUID.randomUUID().toString();
            Instant at = now.minusSeconds(30);
            long first = start(run(key, at), at).get("id").asLong();
            long second = start(run(key, at), at).get("id").asLong();

            assertThat(second).isEqualTo(first);
            assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM workout_sessions WHERE person_id = ?",
                    Integer.class, personId)).isEqualTo(1);
            assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM routine_runs WHERE client_key = ?",
                    Integer.class, key)).isEqualTo(1);
        }

        private String routineNameOf(long sessionId) {
            return jdbcTemplate.queryForObject("SELECT routine_name FROM workout_sessions WHERE id = ?",
                    String.class, sessionId);
        }

        private void end(String key) throws Exception {
            mockMvc.perform(put("/api/people/" + personId + "/routine-runs/" + key + "/end")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isNoContent());
        }

        @Test
        @DisplayName("ending a run with nothing saved in it takes its name back off the workout")
        void aDiscardedRunGivesTheNameBack() throws Exception {
            long live = log(set(bench, 100, 5, now.minusSeconds(600))).get("session").get("id").asLong();
            String key = UUID.randomUUID().toString();
            start(run(key, now.minusSeconds(60)), now.minusSeconds(60));
            assertThat(routineNameOf(live)).isEqualTo("Family HIIT");

            end(key);
            assertThat(routineNameOf(live)).isNull();
            assertThat(fetch("/api/people/" + personId + "/history").get(0).get("routineName").isNull()).isTrue();

            // A set of the run that was still on its way names the workout again.
            Map<String, Object> late = set(bench, 100, 5, now.minusSeconds(30));
            late.put("routineRun", run(key, now.minusSeconds(60)));
            log(late);
            assertThat(routineNameOf(live)).isEqualTo("Family HIIT");
        }

        @Test
        @DisplayName("a run with a set keeps the name, and one without hands it to a routine that has one")
        void theNameStaysWithTheRoutineThatWasDone() throws Exception {
            String first = UUID.randomUUID().toString();
            long live = start(run(first, now.minusSeconds(300)), now.minusSeconds(300)).get("id").asLong();
            String second = UUID.randomUUID().toString();
            Map<String, Object> core = run(second, now.minusSeconds(200));
            core.put("routineName", "Core");
            Map<String, Object> done = set(plank, 0, 30, now.minusSeconds(190));
            done.put("routineRun", core);
            log(done);
            assertThat(routineNameOf(live)).isEqualTo("Family HIIT");

            end(second);
            assertThat(routineNameOf(live)).as("not this run's name to give up").isEqualTo("Family HIIT");
            end(first);
            assertThat(routineNameOf(live)).isEqualTo("Core");
        }

        @Test
        @DisplayName("joins a workout that is already going")
        void joins() throws Exception {
            long live = log(set(bench, 100, 5, now.minusSeconds(600))).get("session").get("id").asLong();
            String key = UUID.randomUUID().toString();
            long started = start(run(key, now.minusSeconds(10)), now.minusSeconds(10)).get("id").asLong();

            assertThat(started).isEqualTo(live);
            assertThat(runSession(key)).isEqualTo(live);
        }

        @Test
        @DisplayName("a start with no body starts a workout now, and refuses nothing")
        void noBody() throws Exception {
            mockMvc.perform(post("/api/people/" + personId + "/sessions/live/start")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isOk());
            assertThat(liveSession()).isNotNull();
        }
    }

    // ── where the review's sets land ─────────────────────────────────────────────────────────

    @Nested
    @DisplayName("A review saved days later never joins that day's workout (#7)")
    class Placement {

        @Test
        @DisplayName("the sets go to the run's own workout, which stretches to cover them")
        void runsOwnWorkout() throws Exception {
            String key = UUID.randomUUID().toString();
            Instant monday = now.minus(Duration.ofDays(3));
            long mondayWorkout = start(run(key, monday), monday).get("id").asLong();
            long today = log(set(bench, 100, 5, now.minusSeconds(60))).get("session").get("id").asLong();
            assertThat(today).isNotEqualTo(mondayWorkout);

            Map<String, Object> first = set(bench, 95, 10, monday.plusSeconds(60));
            first.put("routineRun", run(key, monday));
            Map<String, Object> second = set(bench, 95, 8, monday.plusSeconds(300));
            second.put("routineRun", run(key, monday));

            assertThat(log(first).get("session").get("id").asLong()).isEqualTo(mondayWorkout);
            assertThat(log(second).get("session").get("id").asLong()).isEqualTo(mondayWorkout);

            Map<String, Object> monWorkout = jdbcTemplate.queryForMap(
                    "SELECT started_at, ended_at FROM workout_sessions WHERE id = ?", mondayWorkout);
            assertThat(monWorkout.get("ended_at")).as("Monday's workout is over").isNotNull();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM workout_sets WHERE session_id = ?", Integer.class, today)).isEqualTo(1);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT DATEDIFF(SECOND, started_at, ended_at) FROM workout_sessions WHERE id = ?",
                    Integer.class, mondayWorkout)).as("stretched to the last set").isEqualTo(300);
            // Today's workout is still the live one.
            assertThat(liveSession().get("id").asLong()).isEqualTo(today);
        }

        @Test
        @DisplayName("with no workout of its own (its start never landed), a set done before today's workout opens an earlier one")
        void earlierWorkout() throws Exception {
            long today = log(set(bench, 100, 5, now.minusSeconds(60))).get("session").get("id").asLong();
            String key = UUID.randomUUID().toString();
            Instant monday = now.minus(Duration.ofDays(3));
            Map<String, Object> first = set(bench, 95, 10, monday.plusSeconds(60));
            first.put("routineRun", run(key, monday));
            Map<String, Object> second = set(bench, 95, 8, monday.plusSeconds(120));
            second.put("routineRun", run(key, monday));

            long earlier = log(first).get("session").get("id").asLong();
            assertThat(earlier).isNotEqualTo(today);
            assertThat(log(second).get("session").get("id").asLong()).as("the rest follow the run").isEqualTo(earlier);
            assertThat(liveSession().get("id").asLong()).isEqualTo(today);
            assertThat(jdbcTemplate.queryForObject("SELECT ended_at FROM workout_sessions WHERE id = ?",
                    Instant.class, earlier)).isNotNull();
        }

        @Test
        @DisplayName("a set carrying the run's key but done long after its workout is outside the run, and names nothing")
        void lateSetOutsideRun() throws Exception {
            String key = UUID.randomUUID().toString();
            Instant monday = now.minus(Duration.ofDays(3));
            long mondayWorkout = start(run(key, monday), monday).get("id").asLong();
            // A hand-logged set this morning, while the run's review still waits on the device.
            Map<String, Object> late = set(bench, 135, 9, now.minusSeconds(60));
            late.put("routineRun", run(key, monday));
            JsonNode saved = log(late);
            long today = saved.get("session").get("id").asLong();

            assertThat(today).isNotEqualTo(mondayWorkout);
            assertThat(jdbcTemplate.queryForObject("SELECT routine_name FROM workout_sessions WHERE id = ?",
                    String.class, today)).as("this morning's workout keeps no routine name").isNull();
            assertThat(jdbcTemplate.queryForObject("SELECT routine_run_id FROM workout_sets WHERE id = ?",
                    Long.class, saved.get("set").get("id").asLong())).as("not in the run").isNull();
            assertThat(runSession(key)).isEqualTo(mondayWorkout);
        }

        @Test
        @DisplayName("a set with no run still joins the live workout, as it always did")
        void plainSetUnchanged() throws Exception {
            long today = log(set(bench, 100, 5, now.minusSeconds(60))).get("session").get("id").asLong();
            long older = log(set(bench, 100, 5, now.minus(Duration.ofHours(2)))).get("session").get("id").asLong();
            assertThat(older).isEqualTo(today);
        }
    }

    // ── started on the Apple Watch ───────────────────────────────────────────────────────────

    private long routine(String type) throws Exception {
        return read(mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Circuit " + type,
                                "exercises", List.of(Map.of("exerciseId", bench)), "routineType", type))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("id").asLong();
    }

    private Map<String, Object> runSet(String key, Long routineId, Instant startedAt, Instant at) {
        Map<String, Object> run = run(key, startedAt);
        if (routineId != null) run.put("routineId", routineId);
        Map<String, Object> set = set(bench, 95, 10, at);
        set.put("routineRun", run);
        return set;
    }

    private Instant startedAt(long sessionId) {
        return jdbcTemplate.queryForObject("SELECT started_at FROM workout_sessions WHERE id = ?", Instant.class, sessionId);
    }

    private void endWorkout(Instant at) throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/sessions/live/end")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("endedAt", at.toString()))))
                .andExpect(status().isNoContent());
    }

    /**
     * Nate, 2026-12-29: a timed routine started on the Apple Watch was saved slightly short. The Watch sends no
     * start, so the first set saved opened the workout at the END of the first step. A timed routine's workout
     * starts when the routine did, whichever device started it.
     */
    @Nested
    @DisplayName("A timed routine whose start never reached the server (started on the Apple Watch)")
    class StartedOnTheWatch {

        @Test
        @DisplayName("its first saved set opens the workout at the routine's start, and the rest follow")
        void opensAtTheRoutinesStart() throws Exception {
            String key = UUID.randomUUID().toString();
            long timed = routine("timed");
            Instant began = now.minusSeconds(600);

            long workout = log(runSet(key, timed, began, began.plusSeconds(50))).get("session").get("id").asLong();
            assertThat(startedAt(workout)).isEqualTo(began);
            assertThat(log(runSet(key, timed, began, began.plusSeconds(120))).get("session").get("id").asLong())
                    .isEqualTo(workout);
            assertThat(startedAt(workout)).isEqualTo(began);
            JsonNode live = liveSession();
            assertThat(live.get("id").asLong()).as("still the workout in progress").isEqualTo(workout);
            assertThat(runSession(key)).isEqualTo(workout);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT DATEDIFF(SECOND, started_at, last_activity_at) FROM workout_sessions WHERE id = ?",
                    Integer.class, workout)).as("its last activity is a set, not the start").isGreaterThanOrEqualTo(50);
        }

        @Test
        @DisplayName("saved days later it is still one workout from Start, already over")
        void savedLater() throws Exception {
            String key = UUID.randomUUID().toString();
            long timed = routine("timed");
            Instant monday = now.minus(Duration.ofDays(3));

            long workout = log(runSet(key, timed, monday, monday.plusSeconds(40))).get("session").get("id").asLong();
            log(runSet(key, timed, monday, monday.plusSeconds(300)));
            assertThat(startedAt(workout)).isEqualTo(monday);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT DATEDIFF(SECOND, started_at, ended_at) FROM workout_sessions WHERE id = ?",
                    Integer.class, workout)).isEqualTo(300);
            assertThat(liveSession()).isNull();
        }

        @Test
        @DisplayName("a self-paced routine's workout still starts at its first set")
        void selfPacedUnchanged() throws Exception {
            String key = UUID.randomUUID().toString();
            long selfPaced = routine("standard");
            Instant began = now.minusSeconds(600);

            long workout = log(runSet(key, selfPaced, began, began.plusSeconds(240))).get("session").get("id").asLong();
            assertThat(startedAt(workout)).isEqualTo(began.plusSeconds(240));
        }

        @Test
        @DisplayName("a run that names no routine, or one that is gone, starts at its first set")
        void unknownRoutineUnchanged() throws Exception {
            Instant began = now.minusSeconds(600);
            long none = log(runSet(UUID.randomUUID().toString(), null, began, began.plusSeconds(60))).get("session").get("id").asLong();
            assertThat(startedAt(none)).isEqualTo(began.plusSeconds(60));
        }

        @Test
        @DisplayName("a workout already open is joined, and its start never moves")
        void anOpenWorkoutIsUntouched() throws Exception {
            long timed = routine("timed");
            Instant opened = now.minusSeconds(300);
            long open = log(set(bench, 100, 5, opened)).get("session").get("id").asLong();

            long joined = log(runSet(UUID.randomUUID().toString(), timed, opened.plusSeconds(60), opened.plusSeconds(120)))
                    .get("session").get("id").asLong();
            assertThat(joined).isEqualTo(open);
            assertThat(startedAt(open)).isEqualTo(opened);
        }

        @Test
        @DisplayName("it never starts inside the workout before it")
        void neverInsideTheWorkoutBefore() throws Exception {
            long timed = routine("timed");
            Instant earlier = now.minusSeconds(900);
            long before = log(set(bench, 100, 5, earlier)).get("session").get("id").asLong();
            endWorkout(earlier.plusSeconds(300));

            // A Watch whose clock says the routine began while that workout was still going.
            long next = log(runSet(UUID.randomUUID().toString(), timed, earlier.plusSeconds(200), earlier.plusSeconds(400)))
                    .get("session").get("id").asLong();
            assertThat(next).isNotEqualTo(before);
            assertThat(startedAt(next)).isEqualTo(earlier.plusSeconds(400));
        }

        @Test
        @DisplayName("a start the device puts after the set, or hours before it, is not believed")
        void aStartThatCannotBeRight() throws Exception {
            long timed = routine("timed");
            Instant at = now.minus(Duration.ofDays(2));
            long late = log(runSet(UUID.randomUUID().toString(), timed, at.plusSeconds(30), at)).get("session").get("id").asLong();
            assertThat(startedAt(late)).isEqualTo(at);

            Instant other = now.minus(Duration.ofDays(5));
            long long_ = log(runSet(UUID.randomUUID().toString(), timed, other.minus(Duration.ofHours(9)), other))
                    .get("session").get("id").asLong();
            assertThat(startedAt(long_)).isEqualTo(other);
        }
    }

    // ── what a timed step saves ──────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("A timed step's time, its clock and an unknown weight")
    class TimedFields {

        @Test
        @DisplayName("a rep step keeps its time apart from durationSeconds, so older builds never see a hold")
        void elapsedOnRepSet() throws Exception {
            Map<String, Object> body = set(bench, 95, 12, now.minusSeconds(30));
            body.put("elapsedSeconds", 50);
            body.put("clockTimed", true); // only a hold can be clock-timed: dropped
            JsonNode saved = log(body).get("set");

            assertThat(saved.get("durationSeconds").isNull()).isTrue();
            assertThat(saved.get("elapsedSeconds").asInt()).isEqualTo(50);
            assertThat(saved.get("clockTimed").isNull()).isTrue();
        }

        @Test
        @DisplayName("an unknown weight is kept only at weight 0, and an edit that gives a weight clears it")
        void notRecorded() throws Exception {
            Map<String, Object> loaded = set(bench, 95, 12, now.minusSeconds(60));
            loaded.put("weightNotRecorded", true);
            assertThat(log(loaded).get("set").get("weightNotRecorded").isNull()).as("95 lb is recorded").isTrue();

            Map<String, Object> unknown = set(bench, 0, 12, now.minusSeconds(30));
            unknown.put("weightNotRecorded", true);
            JsonNode saved = log(unknown);
            assertThat(saved.get("set").get("weightNotRecorded").asBoolean()).isTrue();
            assertThat(saved.get("isPR").asBoolean()).isFalse();

            long setId = saved.get("set").get("id").asLong();
            mockMvc.perform(patch("/api/sets/" + setId)
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("weight", 100, "reps", 12))))
                    .andExpect(status().isOk());
            assertThat(jdbcTemplate.queryForObject("SELECT weight_not_recorded FROM workout_sets WHERE id = ?",
                    Boolean.class, setId)).isNull();
        }

        @Test
        @DisplayName("unknown reps (V148) are kept only at reps 0 on a rep set, rank for nothing, and an edit with reps clears them")
        void repsNotRecorded() throws Exception {
            Map<String, Object> known = set(bench, 35, 12, now.minusSeconds(90));
            known.put("repsNotRecorded", true);
            assertThat(log(known).get("set").get("repsNotRecorded").isNull()).as("12 reps are recorded").isTrue();

            Map<String, Object> unknown = set(bench, 135, 0, now.minusSeconds(30));
            unknown.put("repsNotRecorded", true);
            JsonNode saved = log(unknown);
            assertThat(saved.get("set").get("repsNotRecorded").asBoolean()).isTrue();
            assertThat(saved.get("isPR").asBoolean()).as("135 lb with unknown reps is no record").isFalse();

            JsonNode records = fetch("/api/people/" + personId + "/exercises/" + bench + "/records?zone=UTC");
            assertThat(records.get("heaviestWeight").get("weightLb").decimalValue()).isEqualByComparingTo("35");

            List<JsonNode> all = new ArrayList<>();
            for (JsonNode entry : fetch("/api/people/" + personId + "/history").get(0).get("entries")) {
                entry.get("sets").forEach(all::add);
            }
            assertThat(all).anySatisfy(s -> assertThat(s.get("repsNotRecorded").asBoolean()).isTrue());

            long setId = saved.get("set").get("id").asLong();
            mockMvc.perform(patch("/api/sets/" + setId)
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("weight", 135, "reps", 3))))
                    .andExpect(status().isOk());
            assertThat(jdbcTemplate.queryForObject("SELECT reps_not_recorded FROM workout_sets WHERE id = ?",
                    Boolean.class, setId)).isNull();
        }

        @Test
        @DisplayName("History carries all three")
        void inHistory() throws Exception {
            Map<String, Object> rep = set(bench, 0, 10, now.minusSeconds(60));
            rep.put("elapsedSeconds", 45);
            rep.put("weightNotRecorded", true);
            log(rep);
            Map<String, Object> hold = set(plank, 0, 0, now.minusSeconds(30));
            hold.put("durationSeconds", 30);
            hold.put("clockTimed", true);
            log(hold);

            List<JsonNode> all = new ArrayList<>();
            for (JsonNode entry : fetch("/api/people/" + personId + "/history").get(0).get("entries")) {
                entry.get("sets").forEach(all::add);
            }
            assertThat(all).anySatisfy(s -> {
                assertThat(s.get("elapsedSeconds").asInt()).isEqualTo(45);
                assertThat(s.get("weightNotRecorded").asBoolean()).isTrue();
            });
            assertThat(all).anySatisfy(s -> {
                assertThat(s.get("durationSeconds").asInt()).isEqualTo(30);
                assertThat(s.get("clockTimed").asBoolean()).isTrue();
            });
        }
    }

    // ── records ──────────────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("Records count a Countdown's time and skip a weight not recorded")
    class Records {

        @Test
        @DisplayName("a Countdown hold ranks like any hold: Longest time and Heaviest load held")
        void countdownHold() throws Exception {
            Map<String, Object> chosen = set(plank, 0, 0, now.minusSeconds(120));
            chosen.put("durationSeconds", 40);
            log(chosen);
            Map<String, Object> clock = set(plank, 25, 0, now.minusSeconds(60));
            clock.put("durationSeconds", 90);
            clock.put("clockTimed", true);
            JsonNode saved = log(clock);
            assertThat(saved.get("isPR").asBoolean()).as("a Countdown's time is a PR like any hold").isTrue();

            JsonNode records = fetch("/api/people/" + personId + "/exercises/" + plank + "/records?zone=UTC");
            assertThat(records.get("longestHold").get("durationSeconds").asInt()).isEqualTo(90);
            assertThat(records.get("heaviestLoadHeld").get("durationSeconds").asInt()).isEqualTo(90);
            assertThat(records.get("totalHoldSeconds").asInt()).isEqualTo(130);
        }

        @Test
        @DisplayName("an unknown weight is in no record and no volume, but counts as a set and as active time")
        void unknownWeight() throws Exception {
            log(set(bench, 100, 5, now.minusSeconds(120)));
            Map<String, Object> unknown = set(bench, 0, 30, now.minusSeconds(60));
            unknown.put("weightNotRecorded", true);
            unknown.put("elapsedSeconds", 60);
            log(unknown);

            JsonNode records = fetch("/api/people/" + personId + "/exercises/" + bench + "/records?zone=UTC");
            assertThat(records.get("totalSets").asInt()).isEqualTo(1);
            assertThat(records.get("mostReps").get("reps").asInt()).isEqualTo(5);

            JsonNode row = null;
            for (JsonNode r : fetch("/api/people/" + personId + "/prs")) {
                if (r.get("exerciseId").asLong() == bench) row = r;
            }
            assertThat(row).isNotNull();
            assertThat(row.get("best").get("reps").asInt()).isEqualTo(5);
            assertThat(row.get("bodyweightOnly").asBoolean()).isFalse();

            JsonNode week = fetch("/api/people/" + personId + "/trends/overview?weeks=1&zone=UTC").get("weeks").get(0);
            assertThat(week.get("totalSets").asInt()).isEqualTo(2);
            assertThat(week.get("totalHoldSeconds").asInt()).as("active time includes the rep step's time").isEqualTo(60);
            assertThat(week.get("totalVolumeLb").decimalValue()).isEqualByComparingTo("500");
        }

        @Test
        @DisplayName("an exercise logged only with unknown weights has no PRs row")
        void onlyUnknown() throws Exception {
            Map<String, Object> unknown = set(bench, 0, 30, now.minusSeconds(60));
            unknown.put("weightNotRecorded", true);
            log(unknown);
            for (JsonNode r : fetch("/api/people/" + personId + "/prs")) {
                assertThat(r.get("exerciseId").asLong()).isNotEqualTo(bench);
            }
        }
    }
}
