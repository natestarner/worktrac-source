package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Several circuits in one routine (V206, V207): saved, kept through an older app's save and an older server's
 * rows, copied, shared, offered as an update, and recorded at each start.
 */
@AutoConfigureMockMvc
class RoutineCircuitsTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineCircuitsTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long personId;
    private List<Long> exerciseIds;

    @BeforeEach
    void setUp() throws Exception {
        token = register("Nate");
        personId = person(token);
        JsonNode exercises = json(mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token)));
        exerciseIds = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            exerciseIds.add(exercises.get(i).get("id").asLong());
        }
    }

    // ── Saving ──────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("saves each circuit's name, rounds, order and rests, and each step's circuit, in play order")
    void savesCircuits() throws Exception {
        // Sent out of order: the finisher's step comes before the first circuit's.
        JsonNode routine = create(body(
                List.of(circuit(null, "Strength", 4, true, 60, 90), circuit(null, "  ", 15, false, null, null)),
                step(null, 3, "cooldown", null), step(null, 2, "main", 1), step(null, 0, "warmup", null),
                step(null, 1, "main", 0)));

        assertThat(exercises(routine)).containsExactly(0, 1, 2, 3);
        assertThat(circuits(routine)).containsExactly(0, 1);
        JsonNode first = routine.get("circuits").get(0);
        assertThat(first.get("name").asText()).isEqualTo("Strength");
        assertThat(first.get("rounds").asInt()).isEqualTo(4);
        assertThat(first.get("oneAtATime").asBoolean()).isTrue();
        assertThat(first.get("roundRestSeconds").asInt()).isEqualTo(60);
        assertThat(first.get("restAfterSeconds").asInt()).isEqualTo(90);
        JsonNode second = routine.get("circuits").get(1);
        assertThat(second.get("name").isNull()).isTrue();
        assertThat(second.get("rounds").asInt()).isEqualTo(15);
        // What an app from before circuits plays.
        assertThat(routine.get("rounds").asInt()).isEqualTo(1);
        assertThat(routine.get("exercises").get(0).get("circuitId").isNull()).isTrue();
        // The list says the same.
        assertThat(listed(token, personId).get(0).get("circuits")).isEqualTo(routine.get("circuits"));
    }

    @Test
    @DisplayName("a circuit and its steps keep their ids when they are moved, renamed and joined by a new one")
    void keepsIds() throws Exception {
        JsonNode before = twoCircuits();
        long a = before.get("circuits").get(0).get("id").asLong();
        long b = before.get("circuits").get(1).get("id").asLong();
        JsonNode after = save(before, body(
                List.of(circuit(b, "Finisher", 2, false, null, null), circuit(null, null, 5, false, null, null),
                        circuit(a, null, 3, false, null, null)),
                step(id(before, 2), 2, "main", 0), step(null, 4, "main", 1),
                step(id(before, 0), 0, "main", 2), step(id(before, 1), 1, "main", 2)));

        assertThat(after.get("circuits").get(0).get("id").asLong()).isEqualTo(b);
        assertThat(after.get("circuits").get(2).get("id").asLong()).isEqualTo(a);
        assertThat(after.get("circuits").get(1).get("id").asLong()).isNotIn(a, b);
        assertThat(id(after, 0)).isEqualTo(id(before, 2));
        assertThat(circuits(after)).containsExactly(0, 1, 2, 2);
    }

    @Test
    @DisplayName("one plain circuit is stored as the routine's rounds, and its rows go")
    void onePlainCircuitIsRounds() throws Exception {
        JsonNode before = twoCircuits();
        JsonNode after = save(before, body(
                List.of(circuit(before.get("circuits").get(0).get("id").asLong(), null, 3, false, 45, 20),
                        // Its steps were all removed.
                        circuit(before.get("circuits").get(1).get("id").asLong(), "Gone", 5, false, null, null)),
                step(id(before, 0), 0, "main", 0), step(id(before, 1), 1, "main", 0)));

        assertThat(after.get("circuits")).isEmpty();
        assertThat(after.get("rounds").asInt()).isEqualTo(3);
        assertThat(after.get("roundRestSeconds").asInt()).isEqualTo(45);
        assertThat(rows(after)).isZero();
    }

    @Test
    @DisplayName("one circuit with a name keeps its row, and an older app still plays its rounds")
    void oneNamedCircuit() throws Exception {
        JsonNode routine = create(body(List.of(circuit(null, "Tabata", 8, false, 10, null)), step(null, 0, "main", 0)));
        assertThat(routine.get("circuits")).hasSize(1);
        assertThat(routine.get("rounds").asInt()).isEqualTo(8);
        assertThat(routine.get("roundRestSeconds").asInt()).isEqualTo(10);

        // More rounds than an older app's 10 are cut for it, not refused.
        JsonNode more = save(routine, body(List.of(circuit(routine.get("circuits").get(0).get("id").asLong(), "Tabata",
                20, false, 10, null)), step(id(routine, 0), 0, "main", 0)));
        assertThat(more.get("rounds").asInt()).isEqualTo(10);
        assertThat(more.get("circuits").get(0).get("rounds").asInt()).isEqualTo(20);
    }

    @Test
    @DisplayName("a self-paced routine's one superset is a circuit, and turning Timed on makes it the routine's rounds")
    void selfPacedSuperset() throws Exception {
        Map<String, Object> superset = body(List.of(circuit(null, null, 3, false, null, null)), step(null, 0, "main", 0),
                step(null, 1, "main", 0));
        superset.put("routineType", "standard");
        JsonNode routine = create(superset);
        assertThat(routine.get("circuits")).hasSize(1);
        assertThat(circuits(routine)).containsExactly(0, 0);

        JsonNode timed = save(routine, body(List.of(circuit(routine.get("circuits").get(0).get("id").asLong(), null, 3,
                false, null, null)), step(id(routine, 0), 0, "main", 0), step(id(routine, 1), 1, "main", 0)));
        assertThat(timed.get("circuits")).isEmpty();
        assertThat(timed.get("rounds").asInt()).isEqualTo(3);
    }

    @Test
    @DisplayName("refuses 21 rounds, a 31 character name and more than 500 steps played")
    void limits() throws Exception {
        refuse(body(List.of(circuit(null, null, 21, false, null, null)), step(null, 0, "main", 0)));
        refuse(body(List.of(circuit(null, "x".repeat(31), 2, false, null, null)), step(null, 0, "main", 0)));
        Object[] many = new Object[26];
        for (int i = 0; i < many.length; i++) {
            many[i] = step(null, 0, "main", 0);
        }
        refuse(body(List.of(circuit(null, "Long", 20, false, null, null)), many));
    }

    // ── An app from before circuits ─────────────────────────────────────────────────────────

    @Test
    @DisplayName("an older app's save keeps the circuits: a moved step stays in its own, a new one joins the one before")
    void olderAppKeepsCircuits() throws Exception {
        JsonNode before = twoCircuits();
        // Renamed, circuit 2's step dragged to the top, one added in the middle, rounds sent as it was shown them.
        Map<String, Object> older = older(before, step(id(before, 2), 2, "main", null),
                step(id(before, 0), 0, "main", null), step(null, 4, "main", null), step(id(before, 1), 1, "main", null));
        JsonNode after = save(before, older);

        assertThat(after.get("circuits")).isEqualTo(before.get("circuits"));
        assertThat(exercises(after)).containsExactly(0, 4, 1, 2);
        assertThat(circuits(after)).containsExactly(0, 0, 0, 1);
        assertThat(id(after, 3)).isEqualTo(id(before, 2));
        assertThat(after.get("rounds").asInt()).isEqualTo(1);
    }

    @Test
    @DisplayName("a build from before sections and step ids keeps them too, targets on the right steps")
    void oldestAppKeepsCircuits() throws Exception {
        JsonNode before = twoCircuits();
        Map<String, Object> moved = step(null, 2, null, null);
        moved.put("targetReps", 12);
        Map<String, Object> older = new LinkedHashMap<>();
        older.put("name", "Renamed");
        older.put("exercises", List.of(moved, step(null, 0, null, null), step(null, 1, null, null)));
        JsonNode after = save(before, older);

        assertThat(after.get("circuits")).isEqualTo(before.get("circuits"));
        assertThat(exercises(after)).containsExactly(0, 1, 2);
        assertThat(after.get("exercises").get(2).get("targetReps").asInt()).isEqualTo(12);
        assertThat(after.get("exercises").get(0).get("targetReps").isNull()).isTrue();
    }

    @Test
    @DisplayName("an older app that removes a circuit's last step leaves the routine as plain rounds")
    void olderAppRemovesACircuit() throws Exception {
        JsonNode before = twoCircuits();
        JsonNode after = save(before, older(before, step(id(before, 0), 0, "main", null),
                step(id(before, 1), 1, "main", null)));
        assertThat(after.get("circuits")).isEmpty();
        assertThat(after.get("rounds").asInt()).isEqualTo(3);
    }

    @Test
    @DisplayName("an older app can change the rounds of a routine's only circuit, and keeps its name")
    void olderAppChangesTheOnlyCircuitsRounds() throws Exception {
        JsonNode before = create(body(List.of(circuit(null, "Tabata", 20, true, 10, null)), step(null, 0, "main", 0)));
        // Unchanged, it sends the 10 it was shown: still 20.
        JsonNode same = save(before, older(before, step(id(before, 0), 0, "main", null)));
        assertThat(same.get("circuits")).isEqualTo(before.get("circuits"));

        Map<String, Object> fewer = older(before, step(id(before, 0), 0, "main", null));
        fewer.put("rounds", 4);
        fewer.put("roundRestSeconds", 0);
        JsonNode circuit = save(before, fewer).get("circuits").get(0);
        assertThat(circuit.get("rounds").asInt()).isEqualTo(4);
        assertThat(circuit.get("roundRestSeconds").isNull()).isTrue();
        assertThat(circuit.get("name").asText()).isEqualTo("Tabata");
        assertThat(circuit.get("oneAtATime").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("an older app's save keeps each round's target in a circuit whose rounds it could not see")
    void olderAppKeepsEachRoundsTarget() throws Exception {
        JsonNode before = plannedRounds();
        // It was shown one round, so it sends the first round's target and an empty list: 2.4 does.
        Map<String, Object> row = step(id(before, 0), 0, "main", null);
        row.putAll(target(20, 12));
        row.put("targetSets", List.of());
        row.put("targetSetCount", 0);
        JsonNode after = save(before, older(before, row, step(id(before, 1), 1, "main", null)));
        assertThat(eachRound()).isEqualTo(before.get("exercises").get(0).get("targetSets").toString());

        // Typing over the one target it shows is still the target for every round.
        row.putAll(target(35, 5));
        JsonNode typed = save(after, older(after, row, step(id(after, 1), 1, "main", null)));
        assertThat(typed.get("exercises").get(0).get("targetSets").isNull()).isTrue();
        assertThat(typed.get("exercises").get(0).get("targetReps").asInt()).isEqualTo(5);
    }

    @Test
    @DisplayName("an older app's own targets page keeps them too, and today's app can still clear them there")
    void olderTargetsPageKeepsEachRoundsTarget() throws Exception {
        JsonNode before = plannedRounds();
        Map<String, Object> target = new LinkedHashMap<>(target(20, 12));
        target.put("stepId", id(before, 0));
        target.put("targetSets", List.of());
        target.put("targetSetCount", 0);
        saveTargets(before, target);
        assertThat(eachRound()).isEqualTo(before.get("exercises").get(0).get("targetSets").toString());

        target.put("alternativeTargets", List.of());
        assertThat(saveTargets(before, target).get("exercises").get(0).get("targetSets").isNull()).isTrue();
    }

    @Test
    @DisplayName("a step a 2.4 server added, with no circuit, is read as part of the one before it")
    void aStepWithNoCircuit() throws Exception {
        JsonNode routine = twoCircuits();
        jdbc.update("UPDATE routine_exercises SET circuit_id = NULL WHERE id IN (?, ?)", id(routine, 0), id(routine, 2));
        JsonNode read = listed(token, personId).get(0);
        // The first one has nothing before it, so it is with the next; circuit 2 has no steps left and isn't shown.
        assertThat(circuits(read)).containsExactly(0, 0, 0);
        assertThat(read.get("circuits")).hasSize(1);
    }

    // ── Copies, links and updates ───────────────────────────────────────────────────────────

    @Test
    @DisplayName("a copy has circuits of its own")
    void copies() throws Exception {
        JsonNode routine = twoCircuits();
        JsonNode copy = json(send(post(path(personId) + "/" + routine.get("id").asLong() + "/copy"), token,
                Map.of("targetPersonIds", List.of(personId))).andExpect(status().isOk())).get(0);
        assertThat(circuits(copy)).containsExactly(0, 0, 1);
        assertThat(copy.get("circuits").get(1).get("name").asText()).isEqualTo("Core");
        assertThat(copy.get("circuits").get(1).get("id").asLong())
                .isNotEqualTo(routine.get("circuits").get(1).get("id").asLong());
    }

    @Test
    @DisplayName("a shared link shows the circuits without their ids, Add copies them, and an update says which changed")
    void sharing() throws Exception {
        JsonNode routine = twoCircuits();
        String url = path(personId) + "/" + routine.get("id").asLong() + "/share";
        String code = json(send(post(url), token, null).andExpect(status().isOk())).get("code").asText();
        JsonNode shared = json(mockMvc.perform(get("/api/shared/" + code)).andExpect(status().isOk()));
        assertThat(shared.get("circuits").get(0).get("id").asInt()).isEqualTo(1);
        assertThat(shared.get("circuits").get(1).get("name").asText()).isEqualTo("Core");
        assertThat(circuits(shared)).containsExactly(0, 0, 1);

        String fran = register("Fran");
        long franId = person(fran);
        JsonNode copy = json(send(post("/api/shared/" + code + "/add"), fran, Map.of("personId", franId))
                .andExpect(status().isOk())).get("routine");
        assertThat(circuits(copy)).containsExactly(0, 0, 1);
        long core = copy.get("circuits").get(1).get("id").asLong();

        // Core goes first with more rounds, and takes a step from the other; a third circuit is new.
        save(routine, body(List.of(
                        circuit(routine.get("circuits").get(1).get("id").asLong(), "Core", 5, false, null, null),
                        circuit(routine.get("circuits").get(0).get("id").asLong(), null, 3, false, null, null),
                        circuit(null, "Finisher", 2, false, null, null)),
                step(id(routine, 2), 2, "main", 0), step(id(routine, 1), 1, "main", 0),
                step(id(routine, 0), 0, "main", 1), step(null, 4, "main", 2)));

        String update = path(franId) + "/" + copy.get("id").asLong() + "/update";
        JsonNode changes = json(mockMvc.perform(get(update).header("Authorization", "Bearer " + fran))
                .andExpect(status().isOk()));
        assertThat(changes.get("routine")).isEmpty();
        assertThat(changes.get("circuitsNow")).hasSize(2);
        List<String> was = new ArrayList<>();
        changes.get("circuitsThen").forEach(c -> was.add(c.get("was").asText()));
        assertThat(was).containsExactly("1", "0", "null");
        assertThat(changes.get("circuitsThen").get(0).get("circuit").get("rounds").asInt()).isEqualTo(5);
        assertThat(changes.get("circuitsThen").get(0).get("exercises").asInt()).isEqualTo(2);
        List<String> movedTo = new ArrayList<>();
        changes.get("steps").forEach(s -> s.get("details").forEach(d -> {
            if (d.get("field").asText().equals("circuit")) {
                movedTo.add(d.get("from").asText() + ">" + d.get("to").asText());
            }
        }));
        assertThat(movedTo).containsExactly("0>0");

        JsonNode updated = json(send(post(update), fran, Map.of("version", changes.get("version").asInt()))
                .andExpect(status().isOk()));
        assertThat(circuits(updated)).containsExactly(0, 0, 1, 2);
        assertThat(updated.get("circuits").get(0).get("id").asLong()).isEqualTo(core);
        assertThat(updated.get("circuits").get(0).get("rounds").asInt()).isEqualTo(5);
    }

    @Test
    @DisplayName("changing only a circuit is a new version of a shared routine; saving it unchanged is not")
    void versions() throws Exception {
        JsonNode routine = twoCircuits();
        int before = version(routine);
        long a = routine.get("circuits").get(0).get("id").asLong();
        long b = routine.get("circuits").get(1).get("id").asLong();
        Object[] steps = {step(id(routine, 0), 0, "main", 0), step(id(routine, 1), 1, "main", 0),
                step(id(routine, 2), 2, "main", 1)};
        save(routine, body(List.of(circuit(a, null, 3, false, 30, 60), circuit(b, "Core", 4, false, null, null)), steps));
        assertThat(version(routine)).isEqualTo(before);
        save(routine, older(routine, (Object[]) steps));
        assertThat(version(routine)).isEqualTo(before);
        save(routine, body(List.of(circuit(a, null, 3, false, 30, 60), circuit(b, "Abs", 4, false, null, null)), steps));
        assertThat(version(routine)).isEqualTo(before + 1);
    }

    // ── What a start remembers, and deleting ────────────────────────────────────────────────

    @Test
    @DisplayName("a start remembers each step's own rounds")
    void runPlans() throws Exception {
        JsonNode routine = twoCircuits();
        send(post("/api/people/" + personId + "/sessions/live/start"), token, Map.of("routineRun", Map.of(
                "key", UUID.randomUUID().toString(), "routineId", routine.get("id").asLong(), "routineName", "Two")))
                .andExpect(status().is2xxSuccessful());
        assertThat(jdbc.queryForList("SELECT s.rounds FROM routine_run_plan_steps s JOIN routine_run_plans p "
                + "ON p.id = s.plan_id WHERE p.person_id = ? ORDER BY s.position", Integer.class, personId))
                .containsExactly(3, 3, 4);
    }

    @Test
    @DisplayName("deleting a routine, or the person whose it is, takes its circuits with it")
    void deleting() throws Exception {
        JsonNode routine = twoCircuits();
        mockMvc.perform(delete(path(personId) + "/" + routine.get("id").asLong())
                .header("Authorization", "Bearer " + token)).andExpect(status().is2xxSuccessful());
        assertThat(rows(routine)).isZero();

        JsonNode another = twoCircuits();
        // As a 2.4 server deletes one: it knows its steps and the routine, and the database does the rest.
        jdbc.update("DELETE FROM routine_exercises WHERE routine_id = ?", another.get("id").asLong());
        jdbc.update("DELETE FROM routines WHERE id = ?", another.get("id").asLong());
        assertThat(rows(another)).isZero();

        JsonNode last = twoCircuits();
        jdbc.update("DELETE FROM routines WHERE person_id = ?", personId);
        assertThat(rows(last)).isZero();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    /** Exercises 0 and 1 for 3 rounds with rests, then 2 for 4 rounds as "Core". */
    private JsonNode twoCircuits() throws Exception {
        return create(body(List.of(circuit(null, null, 3, false, 30, 60), circuit(null, "Core", 4, false, null, null)),
                step(null, 0, "main", 0), step(null, 1, "main", 0), step(null, 2, "main", 1)));
    }

    /** Two circuits, the first of 3 rounds with a heavier target each round. */
    private JsonNode plannedRounds() throws Exception {
        Map<String, Object> planned = step(null, 0, "main", 0);
        planned.putAll(target(20, 12));
        planned.put("targetSets", List.of(target(20, 12), target(25, 10), target(30, 8)));
        JsonNode routine = create(body(List.of(circuit(null, null, 3, false, 30, 60), circuit(null, "Core", 4, false, null, null)),
                planned, step(null, 1, "main", 1)));
        assertThat(routine.get("exercises").get(0).get("targetSets")).hasSize(3);
        return listed(token, personId).get(0);
    }

    /** Each round's target of the first step, as the list has it now. */
    private String eachRound() throws Exception {
        return listed(token, personId).get(0).get("exercises").get(0).get("targetSets").toString();
    }

    private static Map<String, Object> target(int weight, int reps) {
        return Map.of("targetWeight", weight, "targetReps", reps, "targetUnit", "lb");
    }

    private JsonNode saveTargets(JsonNode routine, Map<String, Object> target) throws Exception {
        return json(send(put(path(personId) + "/" + routine.get("id").asLong() + "/targets"), token,
                Map.of("targets", List.of(target))).andExpect(status().isOk()));
    }

    private static Map<String, Object> circuit(Long id, String name, int rounds, boolean oneAtATime, Integer rest,
                                               Integer after) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("name", name);
        out.put("rounds", rounds);
        out.put("oneAtATime", oneAtATime);
        out.put("roundRestSeconds", rest);
        out.put("roundRestUntilReady", false);
        out.put("restAfterSeconds", after);
        out.put("restAfterUntilReady", false);
        return out;
    }

    private Map<String, Object> step(Long id, int exercise, String section, Integer circuit) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("exerciseId", exerciseIds.get(exercise));
        out.put("section", section);
        out.put("circuit", circuit);
        return out;
    }

    private static Map<String, Object> body(List<Map<String, Object>> circuits, Object... steps) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("name", "Two");
        out.put("routineType", "timed");
        out.put("exercises", List.of(steps));
        out.put("rounds", 1);
        out.put("circuits", circuits);
        return out;
    }

    /** What 2.4 sends: everything it was shown but the circuits, which it doesn't know. */
    private static Map<String, Object> older(JsonNode shown, Object... steps) {
        Map<String, Object> out = body(null, steps);
        out.remove("circuits");
        out.put("rounds", shown.get("rounds").asInt());
        out.put("roundRestSeconds", shown.get("roundRestSeconds").asInt(0));
        out.put("roundRestUntilReady", shown.get("roundRestUntilReady").asBoolean());
        return out;
    }

    private String register(String name) throws Exception {
        String email = "circuits-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String theirs = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, name)
                .get("token").asText();
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                .param("email", email).param("plan", "PLUS")).andExpect(status().isNoContent());
        return theirs;
    }

    private long person(String theirs) throws Exception {
        return json(mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + theirs)))
                .get("people").get(0).get("id").asLong();
    }

    private static String path(long person) {
        return "/api/people/" + person + "/routines";
    }

    private ResultActions send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,
                               String theirs, Object body) throws Exception {
        request.header("Authorization", "Bearer " + theirs).contentType(MediaType.APPLICATION_JSON);
        return mockMvc.perform(body == null ? request : request.content(objectMapper.writeValueAsString(body)));
    }

    private JsonNode create(Map<String, Object> body) throws Exception {
        return json(send(post(path(personId)), token, body).andExpect(status().isOk()));
    }

    private void refuse(Map<String, Object> body) throws Exception {
        send(post(path(personId)), token, body).andExpect(status().isBadRequest());
    }

    private JsonNode save(JsonNode routine, Map<String, Object> body) throws Exception {
        return json(send(put(path(personId) + "/" + routine.get("id").asLong()), token, body).andExpect(status().isOk()));
    }

    private JsonNode listed(String theirs, long person) throws Exception {
        return json(mockMvc.perform(get(path(person)).header("Authorization", "Bearer " + theirs)));
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private static long id(JsonNode routine, int index) {
        return routine.get("exercises").get(index).get("id").asLong();
    }

    /** Which of the exercises each step is, in order. */
    private List<Integer> exercises(JsonNode routine) {
        List<Integer> out = new ArrayList<>();
        routine.get("exercises").forEach(s -> out.add(exerciseIds.indexOf(s.get("exerciseId").asLong())));
        return out;
    }

    /** Which circuit each Workout step is in, from 0. */
    private static List<Integer> circuits(JsonNode routine) {
        List<Long> ids = new ArrayList<>();
        routine.get("circuits").forEach(c -> ids.add(c.get("id").asLong()));
        List<Integer> out = new ArrayList<>();
        routine.get("exercises").forEach(s -> {
            if (s.get("section").asText().equals("main")) {
                out.add(ids.indexOf(s.get("circuitId").asLong()));
            }
        });
        return out;
    }

    private int rows(JsonNode routine) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM routine_circuits WHERE routine_id = ?", Integer.class,
                routine.get("id").asLong());
    }

    private int version(JsonNode routine) {
        return jdbc.queryForObject("SELECT version FROM routines WHERE id = ?", Integer.class, routine.get("id").asLong());
    }
}
