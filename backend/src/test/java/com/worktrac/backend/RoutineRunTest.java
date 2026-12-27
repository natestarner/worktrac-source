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
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Routine runs (phase 1d): stable step ids, a run opened by its first set, the run's end, the
 * Routines list's tallies, History's routine line and the routine report.
 */
@AutoConfigureMockMvc
class RoutineRunTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineRunTest.class);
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
    private long row;
    private long plank;
    private Instant now;

    @BeforeEach
    void setUp() throws Exception {
        now = Instant.now();
        String email = "runs-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registered.get("token").asText();
        personId = registered.get("person").get("id").asLong();

        JsonNode exercises = objectMapper.readTree(mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString());
        List<Long> strength = new ArrayList<>();
        Long duration = null;
        for (JsonNode exercise : exercises) {
            if ("duration".equals(exercise.get("trackingType").asText())) {
                if (duration == null) duration = exercise.get("id").asLong();
            } else if (strength.size() < 2) {
                strength.add(exercise.get("id").asLong());
            }
        }
        bench = strength.get(0);
        row = strength.get(1);
        plank = duration;
    }

    // ── helpers ──────────────────────────────────────────────────────────────────────────────

    private static Map<String, Object> step(long exerciseId, Long stepId) {
        Map<String, Object> m = new HashMap<>();
        m.put("exerciseId", exerciseId);
        if (stepId != null) m.put("id", stepId);
        return m;
    }

    private JsonNode createRoutine(String name, long... exerciseIds) throws Exception {
        List<Map<String, Object>> steps = new ArrayList<>();
        for (long id : exerciseIds) steps.add(step(id, null));
        return objectMapper.readTree(mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", steps))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private JsonNode updateRoutine(long routineId, String name, List<Map<String, Object>> steps) throws Exception {
        return objectMapper.readTree(mockMvc.perform(put("/api/people/" + personId + "/routines/" + routineId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", steps))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private static List<Long> stepIds(JsonNode routine) {
        List<Long> ids = new ArrayList<>();
        routine.get("exercises").forEach(e -> ids.add(e.get("id").asLong()));
        return ids;
    }

    private Map<String, Object> run(String key, Long routineId, String name, Instant startedAt, Long stepId) {
        Map<String, Object> m = new HashMap<>();
        m.put("key", key);
        m.put("routineId", routineId);
        m.put("routineName", name);
        m.put("startedAt", startedAt == null ? null : startedAt.toString());
        m.put("stepId", stepId);
        return m;
    }

    private JsonNode logLive(String auth, long person, long exerciseId, int weight, int reps, Instant at,
                             Map<String, Object> routineRun) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("exerciseId", exerciseId);
        body.put("weight", weight);
        body.put("reps", reps);
        body.put("idempotencyKey", UUID.randomUUID().toString());
        body.put("clientLoggedAt", at.toString());
        if (routineRun != null) body.put("routineRun", routineRun);
        return objectMapper.readTree(mockMvc.perform(post("/api/people/" + person + "/live-sets")
                        .header("Authorization", "Bearer " + auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private JsonNode logLive(long exerciseId, int weight, int reps, Instant at, Map<String, Object> routineRun)
            throws Exception {
        return logLive(token, personId, exerciseId, weight, reps, at, routineRun);
    }

    private Map<String, Object> setRow(long setId) {
        return jdbcTemplate.queryForMap("SELECT routine_run_id, routine_step_id FROM workout_sets WHERE id = ?", setId);
    }

    private void endRun(String key, Instant at) throws Exception {
        mockMvc.perform(put("/api/people/" + personId + "/routine-runs/" + key + "/end")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("endedAt", at.toString()))))
                .andExpect(status().isNoContent());
    }

    private JsonNode routines() throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/routines")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private JsonNode report(long routineId) throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/routines/" + routineId + "/report")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    // ── Stable step ids ─────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("A routine's steps keep their ids across saves")
    class StableStepIds {

        @Test
        void reorderingKeepsEveryStepsId() throws Exception {
            JsonNode created = createRoutine("Push", bench, row, bench);
            List<Long> ids = stepIds(created);

            JsonNode updated = updateRoutine(created.get("id").asLong(), "Push renamed", List.of(
                    step(bench, ids.get(2)), step(bench, ids.get(0)), step(row, ids.get(1))));

            assertEquals(List.of(ids.get(2), ids.get(0), ids.get(1)), stepIds(updated));
            assertEquals(List.of(ids.get(2), ids.get(0), ids.get(1)), stepIds(routines().get(0)));
        }

        @Test
        void aBuildThatSendsNoIdsKeepsStepsByExerciseInOrder() throws Exception {
            JsonNode created = createRoutine("Push", bench, row, bench);
            List<Long> ids = stepIds(created);

            // Today's shape from an older build: exercises only, the second bench moved to the front.
            JsonNode updated = updateRoutine(created.get("id").asLong(), "Push", List.of(
                    step(bench, null), step(bench, null), step(row, null)));

            assertEquals(List.of(ids.get(0), ids.get(2), ids.get(1)), stepIds(updated));
        }

        @Test
        void addingAndRemovingStepsLeavesTheOthersAlone() throws Exception {
            JsonNode created = createRoutine("Push", bench, row);
            List<Long> ids = stepIds(created);

            JsonNode updated = updateRoutine(created.get("id").asLong(), "Push", List.of(
                    step(row, ids.get(1)), step(plank, null)));

            List<Long> after = stepIds(updated);
            assertEquals(ids.get(1), after.get(0));
            assertFalse(ids.contains(after.get(1)), "a new step gets a new id");
            assertEquals(0, jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM routine_exercises WHERE id = ?", Integer.class, ids.get(0)));
        }

        @Test
        void anIdThatIsNotOneOfTheRoutinesStepsIsANewStepNotARefusal() throws Exception {
            JsonNode other = createRoutine("Other", row);
            JsonNode created = createRoutine("Push", bench);

            // Another routine's step id, and a step id naming a different exercise.
            JsonNode updated = updateRoutine(created.get("id").asLong(), "Push", List.of(
                    step(row, stepIds(other).get(0)), step(row, stepIds(created).get(0))));

            List<Long> after = stepIds(updated);
            assertFalse(after.contains(stepIds(other).get(0)));
            assertFalse(after.contains(stepIds(created).get(0)));
            JsonNode otherNow = null;
            for (JsonNode r : routines()) {
                if ("Other".equals(r.get("name").asText())) otherNow = r;
            }
            assertEquals(stepIds(other), stepIds(otherNow), "the other routine is untouched");
        }
    }

    // ── Runs ────────────────────────────────────────────────────────────────────────────────

    @Nested
    @DisplayName("A run is opened by its first set")
    class Runs {

        @Test
        void theFirstSetOpensTheRunAndEverySetJoinsIt() throws Exception {
            JsonNode routine = createRoutine("Push Day", bench, row);
            long routineId = routine.get("id").asLong();
            List<Long> steps = stepIds(routine);
            String key = UUID.randomUUID().toString();
            Instant started = now.minus(Duration.ofMinutes(40));

            JsonNode first = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(38)),
                    run(key, routineId, "Push Day", started, steps.get(0)));
            JsonNode offScript = logLive(plank, 0, 30, now.minus(Duration.ofMinutes(30)),
                    run(key, routineId, "Push Day", started, null));
            JsonNode second = logLive(row, 80, 8, now.minus(Duration.ofMinutes(20)),
                    run(key, routineId, "Push Day", started, steps.get(1)));

            Map<String, Object> runRow = jdbcTemplate.queryForMap(
                    "SELECT id, person_id, routine_id, routine_name, started_at, ended_at FROM routine_runs WHERE client_key = ?", key);
            long runId = ((Number) runRow.get("id")).longValue();
            assertEquals(personId, ((Number) runRow.get("person_id")).longValue());
            assertEquals(routineId, ((Number) runRow.get("routine_id")).longValue());
            assertEquals("Push Day", runRow.get("routine_name"));
            assertNull(runRow.get("ended_at"));
            assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM routine_runs WHERE person_id = ?", Integer.class, personId));

            Map<String, Object> a = setRow(first.get("set").get("id").asLong());
            assertEquals(runId, ((Number) a.get("routine_run_id")).longValue());
            assertEquals(steps.get(0), ((Number) a.get("routine_step_id")).longValue());
            Map<String, Object> b = setRow(offScript.get("set").get("id").asLong());
            assertEquals(runId, ((Number) b.get("routine_run_id")).longValue());
            assertEquals(0L, ((Number) b.get("routine_step_id")).longValue(), "a set logged off-script is in the run, marked as not in the routine");
            assertEquals(steps.get(1), ((Number) setRow(second.get("set").get("id").asLong()).get("routine_step_id")).longValue());

            // The workout is named for History.
            long sessionId = first.get("session").get("id").asLong();
            assertEquals("Push Day", jdbcTemplate.queryForObject(
                    "SELECT routine_name FROM workout_sessions WHERE id = ?", String.class, sessionId));
            JsonNode history = objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/history")
                    .header("Authorization", "Bearer " + token)).andReturn().getResponse().getContentAsString());
            assertEquals("Push Day", history.get(0).get("routineName").asText());
        }

        @Test
        @DisplayName("a routine exercise opened from the exercise list is saved at the routine's step for it")
        void aRoutineExerciseLoggedWithNoStepIsPutAtItsFirstStep() throws Exception {
            JsonNode routine = createRoutine("Push", bench, row, bench);
            JsonNode set = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(5)),
                    run(UUID.randomUUID().toString(), routine.get("id").asLong(), "Push", now.minus(Duration.ofMinutes(6)), null));
            assertEquals(stepIds(routine).get(0),
                    ((Number) setRow(set.get("set").get("id").asLong()).get("routine_step_id")).longValue());
        }

        @Test
        @DisplayName("History says which routine each exercise was done in, and names none for an added one")
        void historyNamesEachExercisesRoutine() throws Exception {
            JsonNode push = createRoutine("Push", bench);
            JsonNode core = createRoutine("Core", plank);
            logLive(bench, 100, 5, now.minus(Duration.ofMinutes(30)),
                    run("h-" + UUID.randomUUID(), push.get("id").asLong(), "Push", now.minus(Duration.ofMinutes(31)), null));
            // During the routine, but not one of its exercises; then a set of its own exercise after it.
            logLive(row, 80, 8, now.minus(Duration.ofMinutes(25)),
                    run("h-" + UUID.randomUUID(), push.get("id").asLong(), "Push", now.minus(Duration.ofMinutes(26)), null));
            logLive(bench, 105, 5, now.minus(Duration.ofMinutes(20)), null);
            logLive(plank, 0, 30, now.minus(Duration.ofMinutes(10)),
                    run("h-" + UUID.randomUUID(), core.get("id").asLong(), "Core", now.minus(Duration.ofMinutes(11)), null));

            JsonNode history = objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/history")
                    .header("Authorization", "Bearer " + token)).andReturn().getResponse().getContentAsString());
            Map<Long, String> routineByExercise = new HashMap<>();
            history.get(0).get("entries").forEach(e -> routineByExercise.put(e.get("exerciseId").asLong(),
                    e.get("routineName").isNull() ? null : e.get("routineName").asText()));
            assertEquals("Push", routineByExercise.get(bench));
            assertNull(routineByExercise.get(row));
            assertEquals("Core", routineByExercise.get(plank));
        }

        @Test
        @DisplayName("History splits an exercise done in two routines, in the order each part was logged")
        void historySplitsAnExerciseDoneInTwoRoutines() throws Exception {
            JsonNode core = createRoutine("Core", bench, row);
            JsonNode push = createRoutine("Push", plank, row, bench);
            Map<String, Object> first = run("h-" + UUID.randomUUID(), core.get("id").asLong(), "Core",
                    now.minus(Duration.ofMinutes(41)), null);
            Map<String, Object> second = run("h-" + UUID.randomUUID(), push.get("id").asLong(), "Push",
                    now.minus(Duration.ofMinutes(31)), null);
            logLive(bench, 100, 5, now.minus(Duration.ofMinutes(40)), first);
            logLive(row, 80, 8, now.minus(Duration.ofMinutes(38)), first);
            assertFalse(history().get(0).has("parts"), "nothing to split yet");

            logLive(plank, 0, 30, now.minus(Duration.ofMinutes(30)), second);
            logLive(row, 85, 8, now.minus(Duration.ofMinutes(28)), second);
            logLive(bench, 105, 5, now.minus(Duration.ofMinutes(26)), second);
            // After the routine: stays with the one the exercise was last done in.
            logLive(bench, 110, 5, now.minus(Duration.ofMinutes(10)), null);

            JsonNode workout = history().get(0);
            List<String> parts = new ArrayList<>();
            workout.get("parts").forEach(p -> parts.add(p.get("exerciseId").asLong() + " " + p.get("routineName").asText()
                    + " " + p.get("sets")));
            assertEquals(List.of(bench + " Core [0]", row + " Core [0]", plank + " Push [0]", row + " Push [1]",
                    bench + " Push [1,2]"), parts);
            // Every reader but the card still finds an exercise's workout whole.
            assertEquals(3, workout.get("entries").size());
            assertEquals(3, workout.get("entries").get(0).get("sets").size());
        }

        @Test
        @DisplayName("History names each time a routine was done, with only its own sets")
        void historyNamesEachRun() throws Exception {
            JsonNode core = createRoutine("Core", bench, row);
            long coreId = core.get("id").asLong();
            Map<String, Object> first = run("h-" + UUID.randomUUID(), coreId, "Core", now.minus(Duration.ofMinutes(41)), null);
            logLive(bench, 100, 5, now.minus(Duration.ofMinutes(40)), first);
            logLive(row, 80, 8, now.minus(Duration.ofMinutes(38)), first);

            JsonNode only = history().get(0).get("runs");
            assertEquals(1, only.size());
            assertEquals(coreId, only.get(0).get("routineId").asLong());
            assertEquals("Core", only.get(0).get("routineName").asText());
            assertEquals(180, only.get(0).get("seconds").asLong());
            assertFalse(only.get(0).has("parts"), "the whole workout was the routine");

            // Outside it, then the same routine a second time in the same workout.
            logLive(plank, 0, 30, now.minus(Duration.ofMinutes(30)), null);
            Map<String, Object> second = run("h-" + UUID.randomUUID(), coreId, "Core", now.minus(Duration.ofMinutes(21)), null);
            logLive(bench, 105, 5, now.minus(Duration.ofMinutes(20)), second);

            List<String> runs = new ArrayList<>();
            history().get(0).get("runs").forEach(r -> runs.add(r.get("routineId").asLong() + " " + r.get("parts")));
            assertEquals(List.of(
                    coreId + " [{\"exerciseId\":" + bench + ",\"sets\":[0]},{\"exerciseId\":" + row + ",\"sets\":[0]}]",
                    coreId + " [{\"exerciseId\":" + bench + ",\"sets\":[1]}]"), runs);
        }

        @Test
        @DisplayName("a workout with no routine in it says nothing about runs")
        void historyWithoutARoutineHasNoRuns() throws Exception {
            logLive(bench, 100, 5, now.minus(Duration.ofMinutes(30)), null);
            assertFalse(history().get(0).has("runs"));
        }

        private JsonNode history() throws Exception {
            return objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/history")
                    .header("Authorization", "Bearer " + token)).andReturn().getResponse().getContentAsString());
        }

        @Test
        @DisplayName("a set nobody recorded a step for stays with its routine in History")
        void anUnknownStepStaysWithTheRoutine() throws Exception {
            JsonNode push = createRoutine("Push", bench, row);
            long rowStep = stepIds(push).get(1);
            // The step was removed while the set waited to send: the device names one that is gone.
            jdbcTemplate.update("DELETE FROM routine_exercises WHERE id = ?", rowStep);
            JsonNode removed = logLive(row, 80, 8, now.minus(Duration.ofMinutes(25)),
                    run("h-" + UUID.randomUUID(), push.get("id").asLong(), "Push", now.minus(Duration.ofMinutes(26)), rowStep));
            assertNull(setRow(removed.get("set").get("id").asLong()).get("routine_step_id"));
            // Saved before the server decided steps: in a run, at no step.
            JsonNode old = logLive(plank, 0, 30, now.minus(Duration.ofMinutes(20)),
                    run("h-" + UUID.randomUUID(), push.get("id").asLong(), "Push", now.minus(Duration.ofMinutes(21)), null));
            jdbcTemplate.update("UPDATE workout_sets SET routine_step_id = NULL WHERE id = ?", old.get("set").get("id").asLong());

            JsonNode history = objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/history")
                    .header("Authorization", "Bearer " + token)).andReturn().getResponse().getContentAsString());
            history.get(0).get("entries").forEach(e -> assertEquals("Push", e.get("routineName").asText()));
            assertEquals(2, history.get(0).get("entries").size());
        }

        @Test
        void aSetWithNoRunIsUntouchedAndItsWorkoutNamesNoRoutine() throws Exception {
            JsonNode set = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(5)), null);
            Map<String, Object> r = setRow(set.get("set").get("id").asLong());
            assertNull(r.get("routine_run_id"));
            assertNull(r.get("routine_step_id"));
            JsonNode history = objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/history")
                    .header("Authorization", "Bearer " + token)).andReturn().getResponse().getContentAsString());
            assertTrue(history.get(0).get("routineName").isNull());
        }

        @Test
        void theWorkoutKeepsTheFirstRoutinesName() throws Exception {
            JsonNode push = createRoutine("Push", bench);
            JsonNode pull = createRoutine("Pull", row);
            JsonNode first = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(30)),
                    run(UUID.randomUUID().toString(), push.get("id").asLong(), "Push", now.minus(Duration.ofMinutes(31)), null));
            logLive(row, 80, 5, now.minus(Duration.ofMinutes(10)),
                    run(UUID.randomUUID().toString(), pull.get("id").asLong(), "Pull", now.minus(Duration.ofMinutes(11)), null));
            assertEquals("Push", jdbcTemplate.queryForObject("SELECT routine_name FROM workout_sessions WHERE id = ?",
                    String.class, first.get("session").get("id").asLong()));
        }

        @Test
        void nothingAboutTheRunCanRefuseTheSet() throws Exception {
            JsonNode routine = createRoutine("Push", bench);
            long routineId = routine.get("id").asLong();
            JsonNode other = createRoutine("Other", row);

            // A key too long, a blank key, a step from another routine, a deleted routine, no name or start.
            JsonNode tooLong = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(9)),
                    run("x".repeat(65), routineId, "Push", now, null));
            assertNull(setRow(tooLong.get("set").get("id").asLong()).get("routine_run_id"));
            JsonNode blank = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(8)), run("  ", routineId, "Push", now, null));
            assertNull(setRow(blank.get("set").get("id").asLong()).get("routine_run_id"));

            String key = UUID.randomUUID().toString();
            JsonNode wrongStep = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(7)),
                    run(key, routineId, "Push", now.minus(Duration.ofMinutes(10)), stepIds(other).get(0)));
            Map<String, Object> r = setRow(wrongStep.get("set").get("id").asLong());
            assertTrue(r.get("routine_run_id") != null, "still in its run");
            assertEquals(stepIds(routine).get(0), ((Number) r.get("routine_step_id")).longValue(),
                    "at this routine's own step for the exercise, never the other routine's");

            String orphanKey = UUID.randomUUID().toString();
            JsonNode deleted = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(6)),
                    run(orphanKey, 999_999_999L, null, null, 12345L));
            assertTrue(setRow(deleted.get("set").get("id").asLong()).get("routine_run_id") != null);
            Map<String, Object> orphan = jdbcTemplate.queryForMap(
                    "SELECT routine_id, routine_name, started_at FROM routine_runs WHERE client_key = ?", orphanKey);
            assertNull(orphan.get("routine_id"), "a routine that is not theirs is not recorded");
            assertEquals("Routine", orphan.get("routine_name"));
        }

        @Test
        void anotherPersonsRunKeyLeavesTheSetOutsideAnyRun() throws Exception {
            JsonNode routine = createRoutine("Push", bench);
            String key = UUID.randomUUID().toString();
            logLive(bench, 100, 5, now.minus(Duration.ofMinutes(10)),
                    run(key, routine.get("id").asLong(), "Push", now.minus(Duration.ofMinutes(11)), null));

            String email = "runs-other-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
            JsonNode stranger = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Sam");
            JsonNode theirs = logLive(stranger.get("token").asText(), stranger.get("person").get("id").asLong(),
                    bench, 50, 5, now.minus(Duration.ofMinutes(5)), run(key, null, "Push", null, null));
            assertNull(setRow(theirs.get("set").get("id").asLong()).get("routine_run_id"));
        }

        @Test
        void aSetAddedToAPastWorkoutJoinsNoRun() throws Exception {
            JsonNode routine = createRoutine("Push", bench);
            JsonNode live = logLive(bench, 100, 5, now.minus(Duration.ofMinutes(10)), null);
            long sessionId = live.get("session").get("id").asLong();
            Map<String, Object> body = new HashMap<>();
            body.put("exerciseId", bench);
            body.put("weight", 100);
            body.put("reps", 5);
            body.put("routineRun", run(UUID.randomUUID().toString(), routine.get("id").asLong(), "Push", now, null));
            JsonNode added = objectMapper.readTree(mockMvc.perform(post("/api/sessions/" + sessionId + "/sets")
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(body)))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
            assertNull(setRow(added.get("set").get("id").asLong()).get("routine_run_id"));
            assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM routine_runs WHERE person_id = ?", Integer.class, personId));
        }

        @Test
        void endingStampsTheFirstEndAndAnUnknownRunIsANoOp() throws Exception {
            JsonNode routine = createRoutine("Push", bench);
            String key = UUID.randomUUID().toString();
            Instant started = now.minus(Duration.ofMinutes(50));
            logLive(bench, 100, 5, now.minus(Duration.ofMinutes(45)),
                    run(key, routine.get("id").asLong(), "Push", started, null));

            endRun(key, now.minus(Duration.ofMinutes(10)));
            endRun(key, now.minus(Duration.ofMinutes(2)));
            Instant ended = jdbcTemplate.queryForObject("SELECT ended_at FROM routine_runs WHERE client_key = ?",
                    java.sql.Timestamp.class, key).toLocalDateTime().toInstant(java.time.ZoneOffset.UTC);
            assertEquals(now.minus(Duration.ofMinutes(10)).getEpochSecond(), ended.getEpochSecond(), "the first end wins");

            // Nothing was logged in this one, so the server never heard of it: quietly nothing.
            endRun(UUID.randomUUID().toString(), now);
            // A body with no time, and a key too long, are nothing as well -- never a 4xx.
            mockMvc.perform(put("/api/people/" + personId + "/routine-runs/" + "y".repeat(80) + "/end")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isNoContent());
        }
    }

    // ── What the list and the report say ─────────────────────────────────────────────────────

    @Test
    void theListCountsRunsWithASetAndNamesTheLatest() throws Exception {
        JsonNode routine = createRoutine("Push", bench);
        long routineId = routine.get("id").asLong();
        assertEquals(0, routines().get(0).get("timesDone").asInt());
        assertTrue(routines().get(0).get("lastRunKey").isNull());

        String first = UUID.randomUUID().toString();
        logLive(bench, 100, 5, now.minus(Duration.ofMinutes(50)), run(first, routineId, "Push", now.minus(Duration.ofMinutes(51)), null));
        endRun(first, now.minus(Duration.ofMinutes(40)));
        String second = UUID.randomUUID().toString();
        logLive(bench, 105, 5, now.minus(Duration.ofMinutes(10)), run(second, routineId, "Push", now.minus(Duration.ofMinutes(11)), null));
        // Started and ended with nothing logged: not done.
        endRun(UUID.randomUUID().toString(), now);

        JsonNode listed = routines().get(0);
        assertEquals(2, listed.get("timesDone").asInt());
        assertEquals(second, listed.get("lastRunKey").asText());
        assertTrue(listed.get("lastDoneAt").isTextual() || listed.get("lastDoneAt").isNumber());
    }

    @Test
    void theReportFollowsEachStepThroughAReorder() throws Exception {
        JsonNode routine = createRoutine("Push", bench, row);
        long routineId = routine.get("id").asLong();
        List<Long> steps = stepIds(routine);

        String first = UUID.randomUUID().toString();
        Instant start1 = now.minus(Duration.ofMinutes(100));
        logLive(bench, 100, 5, start1.plus(Duration.ofMinutes(2)), run(first, routineId, "Push", start1, steps.get(0)));
        logLive(bench, 110, 3, start1.plus(Duration.ofMinutes(5)), run(first, routineId, "Push", start1, steps.get(0)));
        logLive(row, 80, 8, start1.plus(Duration.ofMinutes(10)), run(first, routineId, "Push", start1, steps.get(1)));
        endRun(first, start1.plus(Duration.ofMinutes(30)));

        // Reordered between runs: the steps keep their ids, so their history follows them.
        updateRoutine(routineId, "Push", List.of(step(row, steps.get(1)), step(bench, steps.get(0))));

        String second = UUID.randomUUID().toString();
        Instant start2 = now.minus(Duration.ofMinutes(40));
        logLive(row, 85, 8, start2.plus(Duration.ofMinutes(2)), run(second, routineId, "Push", start2, steps.get(1)));
        logLive(bench, 115, 5, start2.plus(Duration.ofMinutes(9)), run(second, routineId, "Push", start2, steps.get(0)));
        // Never ended: measured to its last set (9 minutes).

        JsonNode report = report(routineId);
        assertEquals(2, report.get("timesDone").asInt());
        assertEquals("Nate", report.get("people").get(0).asText());
        assertEquals((30 * 60 + 9 * 60) / 2, report.get("averageSeconds").asLong());
        assertEquals(2, report.get("runs").size());
        assertEquals(30 * 60, report.get("runs").get(0).get("seconds").asLong());

        JsonNode reportSteps = report.get("steps");
        assertEquals(steps.get(1), reportSteps.get(0).get("stepId").asLong(), "in the routine's order now");
        JsonNode benchPoints = reportSteps.get(1).get("points");
        assertEquals(2, benchPoints.size());
        assertEquals(110, benchPoints.get(0).get("weight").asInt(), "the run's heaviest set");
        assertEquals(2, benchPoints.get(0).get("sets").asInt());
        assertEquals(115, benchPoints.get(1).get("weight").asInt());
        assertEquals(85, reportSteps.get(0).get("points").get(1).get("weight").asInt());
    }

    @Test
    void aWarmUpIsNoneOfTheReportsNumbersAndTheRunStillCounts() throws Exception {
        JsonNode routine = createRoutine("Push", bench);
        long routineId = routine.get("id").asLong();
        long step = stepIds(routine).get(0);
        String key = UUID.randomUUID().toString();
        Instant start = now.minus(Duration.ofMinutes(60));
        // Heavier than the set that counts, so a report that read it would say so.
        JsonNode warmup = logLive(bench, 200, 1, start.plus(Duration.ofMinutes(2)), run(key, routineId, "Push", start, step));
        logLive(bench, 110, 5, start.plus(Duration.ofMinutes(5)), run(key, routineId, "Push", start, step));
        endRun(key, start.plus(Duration.ofMinutes(20)));
        mockMvc.perform(patch("/api/sets/" + warmup.get("set").get("id").asLong())
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"weight\":200,\"reps\":1,\"warmup\":true}"))
                .andExpect(status().isOk());

        JsonNode report = report(routineId);
        assertEquals(1, report.get("timesDone").asInt());
        assertEquals(1, report.get("runs").get(0).get("sets").asInt());
        JsonNode point = report.get("steps").get(0).get("points").get(0);
        assertEquals(110, point.get("weight").asInt());
        assertEquals(1, point.get("sets").asInt());
    }

    @Test
    void anotherPersonsRoutineHasNoReport() throws Exception {
        JsonNode routine = createRoutine("Push", bench);
        String email = "runs-report-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode stranger = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Sam");
        mockMvc.perform(get("/api/people/" + stranger.get("person").get("id").asLong() + "/routines/"
                        + routine.get("id").asLong() + "/report")
                        .header("Authorization", "Bearer " + stranger.get("token").asText()))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/people/" + personId + "/routines/" + routine.get("id").asLong() + "/report")
                        .header("Authorization", "Bearer " + stranger.get("token").asText()))
                .andExpect(r -> assertNotEquals(200, r.getResponse().getStatus()));
    }
}
