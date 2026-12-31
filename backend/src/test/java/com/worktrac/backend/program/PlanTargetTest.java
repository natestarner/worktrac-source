package com.worktrac.backend.program;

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
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

/**
 * A plan keeps its sets and reps for everyone doing it (V226, V227; Nate, 2026-12-28: "Yes, show them as the
 * target"): a family, whoever adds it from a link, and a creator's followers. Never a weight, never in place of
 * anyone's own, and never in a link sent before it.
 *
 * <p>Nate plans; Sam is in the same household; Fran, in another, adds from links.
 */
@AutoConfigureMockMvc
class PlanTargetTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, PlanTargetTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String nateToken;
    private String franToken;
    private long nate;
    private long sam;
    private long fran;
    private long bench;
    private long row;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        JsonNode one = household("plan-nate-" + suffix + "@example.com", "Nate");
        nateToken = one.get("token").asText();
        nate = one.get("person").get("id").asLong();
        sam = send(nateToken, HttpMethod.POST, "/api/people", Map.of("name", "Sam")).get("id").asLong();
        JsonNode other = household("plan-fran-" + suffix + "@example.com", "Fran");
        franToken = other.get("token").asText();
        fran = other.get("person").get("id").asLong();
        JsonNode catalog = send(nateToken, HttpMethod.GET, "/api/exercises", null);
        bench = catalog.get(0).get("id").asLong();
        row = catalog.get(1).get("id").asLong();
    }

    // ── A family's ──────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a family sees the planned sets and reps, apart from anyone's own, and only a save of the routine moves them")
    void family() throws Exception {
        JsonNode made = send(nateToken, HttpMethod.POST, routines(nate), routine(true, step(bench, 135, 6, 8, 4), ladder(row)));
        assertThat(plans(sams())).containsExactly("4: 6-8", "3: 12, 10, 8");
        // What an app from before this reads: the first set's reps, as it always did, and never a weight.
        JsonNode first = sams().get("exercises").get(0);
        assertThat(first.get("ownTarget").asBoolean()).isFalse();
        assertThat(first.get("targetReps").asInt()).isEqualTo(6);
        assertThat(first.get("targetWeight").isNull()).isTrue();
        assertThat(first.get("targetSetCount").isNull()).isTrue();

        // Nate takes "Try one more rep", and Sam sets their own. Neither is a change to the plan.
        long stepId = first.get("id").asLong();
        send(nateToken, HttpMethod.PUT, routines(nate) + "/" + id(made) + "/steps/" + stepId + "/target", Map.of("exerciseId", bench,
                "from", Map.of("weight", 135, "reps", 6, "unit", "lb"), "to", Map.of("weight", 135, "reps", 7, "unit", "lb")));
        send(nateToken, HttpMethod.PUT, routines(sam) + "/" + id(made) + "/targets",
                Map.of("targets", List.of(Map.of("stepId", stepId, "targetWeight", 45, "targetUnit", "lb", "targetReps", 15))));
        assertThat(mine(nateToken, nate).get("exercises").get(0).get("targetReps").asInt()).isEqualTo(7);
        assertThat(sams().get("exercises").get(0).get("targetReps").asInt()).isEqualTo(15);
        assertThat(plans(sams())).containsExactly("4: 6-8", "3: 12, 10, 8");

        // Saved, with other numbers at one step and none at the other.
        save(nateToken, nate, made, routine(true, step(bench, 135, 5, 0, 5), step(row, null, null, null, 0)));
        assertThat(plans(sams())).containsExactly("5: 5", "none");
    }

    // ── A link's ────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a new link shows and carries them, the weight stays behind, and a copy keeps them under its own")
    void link() throws Exception {
        JsonNode made = send(nateToken, HttpMethod.POST, routines(nate), routine(false, step(bench, 135, 6, 8, 4), ladder(row)));
        JsonNode link = share(made, true);
        assertThat(link.get("targets").asBoolean()).isTrue();
        JsonNode page = send(null, HttpMethod.GET, "/api/shared/" + link.get("code").asText(), null);
        assertThat(plans(page)).containsExactly("4: 6-8", "3: 12, 10, 8");
        assertThat(page.toString()).doesNotContain("135", "Weight");

        JsonNode copy = add(link);
        assertThat(plans(copy)).containsExactly("4: 6-8", "3: 12, 10, 8");
        // They are nobody's own, and an app from before this shows none of them.
        assertThat(copy.get("exercises").get(0).get("ownTarget").asBoolean()).isFalse();
        assertThat(copy.get("exercises").get(0).get("targetReps").isNull()).isTrue();

        // Fran's own go over the creator's, which come back when they are cleared.
        assertThat(plans(save(franToken, fran, copy, routine(false, step(bench, 95, 10, 0, 3), step(row, null, null, null, 0)))))
                .containsExactly("4: 6-8", "3: 12, 10, 8");
        JsonNode cleared = save(franToken, fran, copy, routine(false, step(bench, null, null, null, 0), step(row, null, null, null, 0)));
        assertThat(cleared.get("exercises").get(0).get("ownTarget").asBoolean()).isFalse();
        assertThat(plans(cleared)).containsExactly("4: 6-8", "3: 12, 10, 8");
        // Their own copy is as it came, so an update has nothing of theirs to replace.
        assertThat(update(cleared).get("edited").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("a link sent before this, or by an app that says they stay behind, shows and carries none")
    void olderLink() throws Exception {
        JsonNode made = send(nateToken, HttpMethod.POST, routines(nate), routine(false, step(bench, 135, 6, 8, 4), ladder(row)));
        JsonNode link = share(made, false);
        assertThat(link.get("targets").asBoolean()).isFalse();
        // The sheet opened again by an app that would show them: it is the link that was sent.
        assertThat(share(made, true).get("targets").asBoolean()).isFalse();
        assertThat(plans(send(null, HttpMethod.GET, "/api/shared/" + link.get("code").asText(), null))).containsExactly("none", "none");
        JsonNode copy = add(link);
        assertThat(plans(copy)).containsExactly("none", "none");

        // Nor is anybody told of a change in them.
        save(nateToken, nate, made, routine(false, step(bench, 135, 5, 0, 5), ladder(row)));
        assertThat(mine(franToken, fran).get("updateAvailable").asBoolean()).isFalse();
        // A new link does, and offers them to whoever has a copy already.
        send(nateToken, HttpMethod.DELETE, routines(nate) + "/" + id(made) + "/share", null);
        assertThat(share(made, true).get("targets").asBoolean()).isTrue();
        assertThat(mine(franToken, fran).get("updateAvailable").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("a creator changes only the numbers: a follower is offered them, and keeps their own")
    void update() throws Exception {
        JsonNode made = send(nateToken, HttpMethod.POST, routines(nate), routine(false, step(bench, 135, 6, 8, 4), ladder(row)));
        JsonNode copy = add(share(made, true));
        save(franToken, fran, copy, routine(false, step(bench, 95, 10, 0, 3), step(row, null, null, null, 0)));

        // A new weight of the creator's own is no change to the plan.
        save(nateToken, nate, made, routine(false, step(bench, 140, 6, 8, 4), ladder(row)));
        assertThat(mine(franToken, fran).get("updateAvailable").asBoolean()).isFalse();
        save(nateToken, nate, made, routine(false, step(bench, 140, 4, 6, 5), step(row, null, null, null, 0)));
        assertThat(mine(franToken, fran).get("updateAvailable").asBoolean()).isTrue();
        JsonNode changes = update(copy);
        assertThat(changes.get("edited").asBoolean()).isFalse();
        assertThat(changes.get("steps").get(0).get("details").toString()).isEqualTo("[{\"field\":\"targets\",\"from\":\"4x6-8\",\"to\":\"5x4-6\"}]");
        assertThat(changes.get("steps").get(1).get("details").toString()).isEqualTo("[{\"field\":\"targets\",\"from\":\"3x12,10,8\",\"to\":null}]");

        JsonNode updated = send(franToken, HttpMethod.POST, routines(fran) + "/" + id(copy) + "/update", Map.of("version", changes.get("version").asInt()));
        assertThat(plans(updated)).containsExactly("5: 4-6", "none");
        assertThat(updated.get("exercises").get(0).get("targetReps").asInt()).isEqualTo(10);
        assertThat(updated.get("exercises").get(0).get("targetWeight").asInt()).isEqualTo(95);
    }

    // ── A program's weeks ───────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a program's link carries each week's sets and reps, and a creator's change to one week is offered")
    void program() throws Exception {
        JsonNode upper = send(nateToken, HttpMethod.POST, routines(nate), routine(false, step(bench, 135, 8, 0, 3), step(row, null, 10, 0, 3)));
        long stepId = upper.get("exercises").get(0).get("id").asLong();
        JsonNode made = send(nateToken, HttpMethod.POST, programs(nate), weeks(workout(null, 1, id(upper)), workout(null, 2, id(upper), at(stepId, 95, 6, 8, 2))));
        // The program's own copy from here on.
        upper = own(made);
        stepId = upper.get("exercises").get(0).get("id").asLong();
        JsonNode link = send(nateToken, HttpMethod.POST, programs(nate) + "/" + id(made) + "/share", null);
        JsonNode page = send(null, HttpMethod.GET, "/api/shared-programs/" + link.get("code").asText(), null);
        assertThat(plans(page.get("routines").get(0))).containsExactly("3: 8", "3: 10");
        assertThat(page.get("workouts").get(0).get("plan").isNull()).isTrue();
        assertThat(page.get("workouts").get(1).get("plan").toString()).isEqualTo("[{\"step\":0,\"setCount\":2,\"sets\":[{\"reps\":6,\"repsMax\":8}]}]");
        assertThat(page.toString()).doesNotContain("135", "95", "stepId");

        JsonNode copy = send(franToken, HttpMethod.POST, "/api/shared-programs/" + link.get("code").asText() + "/add", Map.of("personId", fran)).get("program");
        assertThat(week(copy, 1)).isEqualTo("2: 6-8");
        assertThat(copy.get("workouts").get(1).get("targets").isNull()).isTrue();
        long franStep = copy.get("workouts").get(1).get("plan").get(0).get("stepId").asLong();
        assertThat(franStep).isNotEqualTo(stepId);

        // Fran duplicates week 2, and puts numbers of their own in the first of the two.
        long second = copy.get("workouts").get(1).get("id").asLong();
        long routineId = copy.get("workouts").get(1).get("routineId").asLong();
        Map<String, Object> duplicate = workout(null, 3, routineId);
        duplicate.put("plan", List.of(Map.of("stepId", franStep, "setCount", 2, "sets", List.of(Map.of("reps", 6, "repsMax", 8)))));
        copy = send(franToken, HttpMethod.PUT, programs(fran) + "/" + id(copy), weeks(
                workout(copy.get("workouts").get(0).get("id").asLong(), 1, routineId), workout(second, 2, routineId, at(franStep, 45, 12, 0, 2)), duplicate));
        assertThat(week(copy, 1)).isEqualTo("2: 6-8");
        assertThat(copy.get("workouts").get(1).get("targets").get(0).get("targetReps").asInt()).isEqualTo(12);
        assertThat(week(copy, 2)).isEqualTo("2: 6-8");

        long theirs = made.get("workouts").get(1).get("id").asLong();
        send(nateToken, HttpMethod.PUT, programs(nate) + "/" + id(made), weeks(
                workout(made.get("workouts").get(0).get("id").asLong(), 1, id(upper)), workout(theirs, 2, id(upper), at(stepId, 95, 4, 6, 3))));
        assertThat(send(franToken, HttpMethod.GET, programs(fran), null).get(0).get("updateAvailable").asBoolean()).isTrue();
        JsonNode changes = send(franToken, HttpMethod.GET, programs(fran) + "/" + id(copy) + "/update", null);
        assertThat(changes.get("targetWeeks").toString()).isEqualTo("[2]");
        assertThat(changes.get("routines")).isEmpty();
        JsonNode updated = send(franToken, HttpMethod.POST, programs(fran) + "/" + id(copy) + "/update", Map.of("version", changes.get("version").asInt()));
        assertThat(week(updated, 1)).isEqualTo("3: 4-6");
        assertThat(updated.get("workouts").get(1).get("targets").get(0).get("targetReps").asInt()).isEqualTo(12);
    }

    @Test
    @DisplayName("a creator changes only a routine's numbers in a shared program: its followers are offered them")
    void routineInProgram() throws Exception {
        JsonNode upper = send(nateToken, HttpMethod.POST, routines(nate), routine(false, step(bench, 135, 8, 0, 3), step(row, null, 10, 0, 3)));
        JsonNode made = send(nateToken, HttpMethod.POST, programs(nate), weeks(workout(null, 1, id(upper))));
        upper = own(made);
        JsonNode link = send(nateToken, HttpMethod.POST, programs(nate) + "/" + id(made) + "/share", null);
        JsonNode copy = send(franToken, HttpMethod.POST, "/api/shared-programs/" + link.get("code").asText() + "/add", Map.of("personId", fran)).get("program");

        save(nateToken, nate, upper, routine(false, step(bench, 135, 10, 12, 3), step(row, null, 10, 0, 3)));
        JsonNode changes = send(franToken, HttpMethod.GET, programs(fran) + "/" + id(copy) + "/update", null);
        assertThat(changes.get("routines").get(0).get("changes").get("changed").asInt()).isEqualTo(1);
        send(franToken, HttpMethod.POST, programs(fran) + "/" + id(copy) + "/update", Map.of("version", changes.get("version").asInt()));
        assertThat(plans(send(franToken, HttpMethod.GET, routines(fran) + "?programs=true", null).get(0))).containsExactly("3: 10-12", "3: 10");
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    /** The program's own copy of the routine its first workout is. */
    private JsonNode own(JsonNode program) throws Exception {
        for (JsonNode routine : send(nateToken, HttpMethod.GET, routines(nate) + "?programs=true", null)) {
            if (routine.get("id").equals(program.get("workouts").get(0).get("routineId"))) {
                return routine;
            }
        }
        throw new AssertionError("The program has no copy.");
    }

    private JsonNode sams() throws Exception {
        return mine(nateToken, sam);
    }

    private JsonNode mine(String token, long person) throws Exception {
        return send(token, HttpMethod.GET, routines(person), null).get(0);
    }

    /** "4: 6-8" for each step: the number of sets, then the reps. */
    private static List<String> plans(JsonNode routine) {
        List<String> out = new ArrayList<>();
        routine.get("exercises").forEach(step -> out.add(plan(step.get("plan"))));
        return out;
    }

    private static String plan(JsonNode plan) {
        if (plan == null || plan.isNull()) {
            return "none";
        }
        List<String> sets = new ArrayList<>();
        plan.get("sets").forEach(set -> sets.add(set.get("reps").asText() + (set.get("repsMax").isNull() ? "" : "-" + set.get("repsMax").asText())));
        return plan.get("setCount").asText() + ": " + String.join(", ", sets);
    }

    private static String week(JsonNode program, int workout) {
        return plan(program.get("workouts").get(workout).get("plan").get(0));
    }

    private JsonNode share(JsonNode routine, boolean targets) throws Exception {
        return send(nateToken, HttpMethod.POST, routines(nate) + "/" + id(routine) + "/share" + (targets ? "?targets=true" : ""), null);
    }

    private JsonNode add(JsonNode link) throws Exception {
        return send(franToken, HttpMethod.POST, "/api/shared/" + link.get("code").asText() + "/add", Map.of("personId", fran)).get("routine");
    }

    private JsonNode update(JsonNode copy) throws Exception {
        return send(franToken, HttpMethod.GET, routines(fran) + "/" + id(copy) + "/update", null);
    }

    private JsonNode save(String token, long person, JsonNode routine, Map<String, Object> request) throws Exception {
        return send(token, HttpMethod.PUT, routines(person) + "/" + id(routine), request);
    }

    private static long id(JsonNode node) {
        return node.get("id").asLong();
    }

    private static String routines(long person) {
        return "/api/people/" + person + "/routines";
    }

    private static String programs(long person) {
        return "/api/people/" + person + "/programs";
    }

    @SafeVarargs
    private static Map<String, Object> routine(boolean family, Map<String, Object>... steps) {
        return Map.of("name", "Upper", "family", family, "routineType", "standard", "exercises", List.of(steps));
    }

    private static Map<String, Object> step(long exerciseId, Integer weight, Integer reps, Integer repsMax, Integer sets) {
        Map<String, Object> step = target(weight, reps, repsMax, sets);
        step.put("exerciseId", exerciseId);
        step.put("targetSets", List.of());
        return step;
    }

    /** 12, 10 and 8 reps, going up in weight. */
    private static Map<String, Object> ladder(long exerciseId) {
        Map<String, Object> step = step(exerciseId, 45, 12, 0, 3);
        step.put("targetSets", List.of(target(45, 12, 0, null), target(55, 10, 0, null), target(65, 8, 0, null)));
        return step;
    }

    private static Map<String, Object> target(Integer weight, Integer reps, Integer repsMax, Integer sets) {
        Map<String, Object> target = new LinkedHashMap<>();
        target.put("targetWeight", weight);
        target.put("targetUnit", weight == null ? null : "lb");
        target.put("targetReps", reps);
        target.put("targetRepsMax", repsMax);
        if (sets != null) {
            target.put("targetSetCount", sets);
        }
        return target;
    }

    private static Map<String, Object> at(long stepId, Integer weight, Integer reps, Integer repsMax, Integer sets) {
        Map<String, Object> target = target(weight, reps, repsMax, sets);
        target.put("stepId", stepId);
        return target;
    }

    @SafeVarargs
    private static Map<String, Object> workout(Long id, int week, long routineId, Map<String, Object>... targets) {
        Map<String, Object> workout = new LinkedHashMap<>(Map.of("week", week, "routineId", routineId));
        workout.put("id", id);
        workout.put("targets", targets.length == 0 ? null : List.of(targets));
        return workout;
    }

    @SafeVarargs
    private static Map<String, Object> weeks(Map<String, Object>... workouts) {
        return Map.of("name", "Plan", "timesAround", 1, "workouts", List.of(workouts));
    }

    private JsonNode household(String email, String name) throws Exception {
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, name);
        testSupport("/api/auth/test/billing-plan", "email", email, "plan", "PLUS");
        return registered;
    }

    private void testSupport(String path, String... params) throws Exception {
        MockHttpServletRequestBuilder call = post(path).header("X-E2E-Test-Key", TEST_KEY);
        for (int i = 0; i < params.length; i += 2) {
            call.param(params[i], params[i + 1]);
        }
        assertThat(mockMvc.perform(call).andReturn().getResponse().getStatus()).as(path + List.of(params)).isEqualTo(204);
    }

    private JsonNode send(String token, HttpMethod method, String path, Object body) throws Exception {
        MockHttpServletRequestBuilder call = request(method, path);
        if (token != null) {
            call.header("Authorization", "Bearer " + token);
        }
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        var response = mockMvc.perform(call).andReturn().getResponse();
        assertThat(response.getStatus()).as(method + " " + path + ": " + response.getContentAsString()).isBetween(200, 204);
        return response.getContentAsString().isEmpty() ? null : objectMapper.readTree(response.getContentAsString());
    }
}
