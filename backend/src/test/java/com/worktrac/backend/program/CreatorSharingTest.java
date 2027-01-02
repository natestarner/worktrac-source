package com.worktrac.backend.program;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.exercise.VideoAvailabilityProbe;
import com.worktrac.backend.exercise.VideoAvailabilityProbe.Availability;
import com.worktrac.backend.exercise.VideoAvailabilityProbe.Details;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Everything a creator can put in a program at once, followed through sharing, adding and the creator's next
 * version (asked for by Nate, 2026-12-28): their own exercises with a picked picture and a how-to video, step notes, alternatives, a
 * circuit, tags, sets and reps and a week with its own. {@link ProgramShareTest} holds each rule of a program's
 * link by itself; this one is that they hold together.
 *
 * <p>Riley creates; Fran, another household, adds.
 */
@AutoConfigureMockMvc
class CreatorSharingTest extends AbstractIntegrationTest {

    private static final String FLOW = "Zorp Landmine Flow";
    private static final String WALL = "Zorp Wall Drive";
    private static final String SLED = "Zorp Sled";
    private static final String FIRST = "aqz-KE-bpKQ";
    private static final String SECOND = "jNQXAC9IVRw";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, CreatorSharingTest.class);
    }

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    // Never the real YouTube from a test.
    @MockitoBean
    private VideoAvailabilityProbe probe;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private record Login(String token, long personId) {
    }

    private Login riley;
    private Login fran;
    private long flow;
    private long wall;
    private long library;
    private JsonNode strength;
    private JsonNode engine;
    private JsonNode program;
    private String code;

    @BeforeEach
    void setUp() throws Exception {
        when(probe.lookUp(anyString())).thenReturn(new Details(Availability.AVAILABLE, "Riley Moves", false));
        riley = login("Riley");
        fran = login("Fran");
        flow = exercise(riley, FLOW, "barbell-back-squat");
        wall = exercise(riley, WALL, "icon-bodyweight");
        video(flow, FIRST);
        library = StreamSupport.stream(get(riley, "/api/exercises").spliterator(), false)
                .filter(e -> e.get("name").asText().equals("Barbell Row")).findFirst().orElseThrow().get("id").asLong();
        put(riley, person(riley) + "/exercises/" + flow + "/note", Map.of("note", "MINE: sore knee"));

        strength = post(riley, person(riley) + "/routines", routine("Strength", "standard", List.of("Lower body", "Riley Method"),
                List.of(circuit(null, 1), circuit("Push and pull", 3)),
                step(flow, 0, "Drive through the heel.", Map.of("targetWeight", 95, "targetUnit", "lb", "targetReps", 8,
                        "targetRepsMax", 10, "targetSetCount", 4,
                        "alternatives", List.of(Map.of("exerciseId", wall, "note", "No landmine? Use a wall.")))),
                step(library, 1, null, Map.of("targetReps", 10)),
                step(wall, 1, "Ribs down.", Map.of("targetReps", 12))));
        engine = post(riley, person(riley) + "/routines", routine("Engine", "timed", List.of("HIIT"),
                List.of(circuit("Burner", 4)),
                step(flow, 0, "Half the weight.", Map.of("stepMode", "countdown", "durationSeconds", 45, "restAfterSeconds", 15)),
                step(library, 0, null, Map.of("stepMode", "countdown", "durationSeconds", 30))));
        Map<String, Object> heavier = workout(2, strength, null);
        heavier.put("targets", List.of(Map.of("stepId", stepId(strength, 0), "targetReps", 5, "targetSetCount", 5)));
        program = post(riley, person(riley) + "/programs", Map.of("name", "Eight Weeks", "note", "Rest after Strength.", "timesAround", 2,
                "workouts", List.of(workout(1, strength, null), workout(1, engine, null), heavier),
                "weeks", List.of(Map.of("week", 1, "name", "Base", "note", "Learn it."), Map.of("week", 2, "name", "Build"))));
        code = post(riley, path(riley, program) + "/share", null).get("code").asText();
    }

    @Test
    @DisplayName("the link shows all of it, and nothing that is only the creator's")
    void theLink() throws Exception {
        String page = get(fran, "/api/shared-programs/" + code).toString();

        assertThat(page).contains(FLOW, "barbell-back-squat", "icon-bodyweight", "Drive through the heel.",
                "No landmine? Use a wall.", "Push and pull", "Burner", "Lower body", "HIIT", "Base", "Learn it.");
        // Their own note on the exercise, their own words for a tag, and what they lift; and no video before Add.
        assertThat(page).doesNotContain("sore knee", "Riley Method", "95", FIRST);
    }

    @Test
    @DisplayName("Add makes each own exercise once, picture and all, and every routine as the creator made it")
    void add() throws Exception {
        JsonNode copy = added();
        post(fran, "/api/shared/" + post(riley, person(riley) + "/routines/" + id(strength) + "/share?targets=true", null)
                .get("code").asText() + "/add", Map.of("personId", fran.personId()));

        // In two routines, as an alternative, and in a routine added by itself: still one of each.
        assertThat(named(fran, FLOW)).hasSize(1);
        assertThat(named(fran, WALL)).hasSize(1);
        assertThat(named(fran, FLOW).getFirst().get("imageKey").asText()).isEqualTo("barbell-back-squat");
        assertThat(named(fran, WALL).getFirst().get("imageKey").asText()).isEqualTo("icon-bodyweight");
        assertThat(videoOf(named(fran, FLOW).getFirst())).isEqualTo(FIRST);

        // Spelled out once, so that comparing the two can't pass by reading nothing from either.
        assertThat(shape(copyRoutine(copy, 0))).isEqualTo("""
                Strengthstandard|null1|"Push and pull"3
                0 "Zorp Landmine Flow" "main" "until_done" null null "Drive through the heel." or "Zorp Wall Drive""No landmine? Use a wall."
                1 "Barbell Row" "main" "until_done" null null null
                1 "Zorp Wall Drive" "main" "until_done" null null "Ribs down.\"""");
        for (int i = 0; i < 2; i++) {
            assertThat(shape(copyRoutine(copy, i))).isEqualTo(shape(List.of(strength, engine).get(i)));
        }
        JsonNode first = copyRoutine(copy, 0).get("exercises").get(0);
        assertThat(first.get("targetWeight").isNull()).isTrue();
        assertThat(first.get("plan").toString()).isEqualTo("{\"setCount\":4,\"sets\":[{\"reps\":8,\"repsMax\":10}]}");
        assertThat(copy.get("workouts").get(2).get("plan").get(0).get("setCount").asInt()).isEqualTo(5);
        assertThat(copy.get("weeks")).isEqualTo(program.get("weeks"));
        assertThat(copyRoutine(copy, 0).get("tags").toString()).isEqualTo("[\"Lower body\"]");
    }

    @Test
    @DisplayName("halfway through, the creator's next version arrives whole, and what is Fran's stays hers")
    void theNextVersion() throws Exception {
        JsonNode copy = added();
        post(fran, path(fran, copy) + "/start", Map.of());
        JsonNode done = copy.get("workouts").get(0);
        send(HttpMethod.POST, fran, path(fran, copy) + "/entries", Map.of("key", UUID.randomUUID().toString(), "kind", "DONE",
                "lap", 1, "week", 1, "workoutId", id(done), "routineName", "Strength", "happenedAt", "2026-12-01T10:00:00Z"))
                .andExpect(status().isNoContent());
        JsonNode mine = copyRoutine(copy, 0);
        put(fran, person(fran) + "/routines/" + id(mine) + "/targets",
                Map.of("targets", List.of(Map.of("stepId", stepId(mine, 0), "targetWeight", 65, "targetReps", 9, "targetUnit", "lb"))));

        // The program's own copy is the one its link shows.
        JsonNode strength = routineIn(riley, program, 0);
        // Another note, no alternative, a new own exercise in the circuit, which has another name and one more round. And the
        // exercises themselves: another picture, muscle, video and name for one, a first video for the other.
        put(riley, "/api/exercises/" + flow + "/picture", Map.of("imageKey", "landmine-press"));
        put(riley, "/api/exercises/" + flow + "/muscles", Map.of("primaryMuscles", List.of("shoulders"), "secondaryMuscles", List.of()));
        video(flow, SECOND);
        video(wall, FIRST);
        put(riley, "/api/exercises/" + flow, Map.of("name", FLOW + " Pro"));
        long sled = exercise(riley, SLED, "icon-machine");
        Map<String, Object> flowStep = step(flow, 0, "Drive, then rotate.", Map.of("targetReps", 6, "targetSetCount", 4, "alternatives", List.of()));
        flowStep.put("id", stepId(strength, 0));
        Map<String, Object> wallStep = step(wall, 1, "Ribs down.", Map.of("targetReps", 12));
        wallStep.put("id", stepId(strength, 2));
        JsonNode next = put(riley, person(riley) + "/routines/" + id(strength), routine("Strength", "standard", List.of("Lower body"),
                List.of(circuit(null, 1), circuit("Superset A", 4)), flowStep, step(sled, 1, "Slow.", Map.of("targetReps", 12)), wallStep));

        JsonNode changes = get(fran, path(fran, copy) + "/update");
        assertThat(changes.get("routines").toString()).contains("\"added\":1,\"removed\":1,\"changed\":2");
        JsonNode updated = post(fran, path(fran, copy) + "/update", Map.of("version", changes.get("version").asInt()));

        JsonNode after = copyRoutine(updated, 0);
        assertThat(shape(after)).isEqualTo(shape(next).replace(FLOW + " Pro", FLOW));
        assertThat(after.get("exercises").get(0).get("plan").get("sets").get(0).get("reps").asInt()).isEqualTo(6);
        assertThat(after.get("exercises").get(0).get("targetWeight").asInt()).isEqualTo(65);
        assertThat(after.get("exercises").get(0).get("targetReps").asInt()).isEqualTo(9);
        assertThat(named(fran, SLED)).hasSize(1);
        assertThat(named(fran, SLED).getFirst().get("imageKey").asText()).isEqualTo("icon-machine");
        assertThat(named(fran, FLOW + " Pro")).isEmpty();
        JsonNode hers = named(fran, FLOW).getFirst();
        assertThat(hers.get("imageKey").asText()).isEqualTo("landmine-press");
        assertThat(hers.get("primaryMuscles").toString()).isEqualTo("[\"shoulders\"]");
        assertThat(videoOf(hers)).isEqualTo(SECOND);
        assertThat(videoOf(named(fran, WALL).getFirst())).isEqualTo(FIRST);
        assertThat(updated.get("mine").get("entries").get(0).get("workoutId").asLong()).isEqualTo(id(done));
        assertThat(updated.get("workouts").get(0).get("id").asLong()).isEqualTo(id(done));
        assertThat(updated.get("updateAvailable").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("an own exercise of the same name that Fran already had is used as it is, and gains only the video it lacked")
    void herOwnExercise() throws Exception {
        long hers = exercise(fran, FLOW.toLowerCase(), "icon-timer");

        JsonNode copy = added();

        assertThat(copyRoutine(copy, 0).get("exercises").get(0).get("exerciseId").asLong()).isEqualTo(hers);
        assertThat(named(fran, FLOW)).hasSize(1);
        assertThat(named(fran, FLOW).getFirst().get("imageKey").asText()).isEqualTo("icon-timer");
        assertThat(videoOf(named(fran, FLOW).getFirst())).isEqualTo(FIRST);
    }

    @Test
    @DisplayName("deleting the exercise, then the program, takes nothing from a copy, and adding still makes the exercise")
    void deleted() throws Exception {
        JsonNode copy = added();
        String before = shape(copyRoutine(copy, 0));

        // Not while a routine has it (2.7's end user test, 17). Deleted before that rule, it is still made for whoever adds.
        send(HttpMethod.DELETE, riley, "/api/exercises/" + wall, null).andExpect(status().isConflict());
        jdbc.update("UPDATE exercises SET is_deleted = 1 WHERE id = ?", wall);
        Login zoe = login("Zoe");
        post(zoe, "/api/shared-programs/" + code + "/add", Map.of("personId", zoe.personId()));
        assertThat(named(zoe, WALL)).hasSize(1);

        send(HttpMethod.DELETE, riley, path(riley, program), null).andExpect(status().isNoContent());
        for (JsonNode routine : List.of(strength, engine)) {
            send(HttpMethod.DELETE, riley, person(riley) + "/routines/" + id(routine), null).andExpect(status().isNoContent());
        }
        send(HttpMethod.DELETE, riley, "/api/exercises/" + flow, null).andExpect(status().isNoContent());
        send(HttpMethod.GET, fran, "/api/shared-programs/" + code, null).andExpect(status().isNotFound());
        assertThat(shape(copyRoutine(copy, 0))).isEqualTo(before);
        assertThat(videoOf(named(fran, FLOW).getFirst())).isEqualTo(FIRST);
        assertThat(get(fran, person(fran) + "/programs").get(0).get("updateAvailable").asBoolean()).isFalse();
    }

    // ── Requests ────────────────────────────────────────────────────────────────────────────

    private JsonNode added() throws Exception {
        return post(fran, "/api/shared-programs/" + code + "/add", Map.of("personId", fran.personId())).get("program");
    }

    /** What a creator writes in a routine, without anybody's ids or numbers. */
    private static String shape(JsonNode routine) {
        StringBuilder out = new StringBuilder(routine.get("name").asText() + routine.get("routineType").asText());
        List<Long> circuits = StreamSupport.stream(routine.get("circuits").spliterator(), false).map(CreatorSharingTest::id).toList();
        for (JsonNode circuit : routine.get("circuits")) {
            out.append('|').append(circuit.get("name")).append(circuit.get("rounds"));
        }
        for (JsonNode step : routine.get("exercises")) {
            out.append('\n').append(circuits.indexOf(step.get("circuitId").asLong()));
            for (String field : List.of("exerciseName", "section", "stepMode", "durationSeconds", "restAfterSeconds", "note")) {
                out.append(' ').append(step.get(field));
            }
            step.get("alternatives").forEach(a -> out.append(" or ").append(a.get("exerciseName")).append(a.get("note")));
        }
        return out.toString();
    }

    private JsonNode copyRoutine(JsonNode copy, int workout) throws Exception {
        return routineIn(fran, copy, workout);
    }

    private JsonNode routineIn(Login who, JsonNode copy, int workout) throws Exception {
        long wanted = copy.get("workouts").get(workout).get("routineId").asLong();
        return StreamSupport.stream(get(who, person(who) + "/routines?programs=true").spliterator(), false)
                .filter(r -> id(r) == wanted).findFirst().orElseThrow();
    }

    private List<JsonNode> named(Login who, String name) throws Exception {
        return StreamSupport.stream(get(who, "/api/exercises").spliterator(), false)
                .filter(e -> e.get("name").asText().equalsIgnoreCase(name)).toList();
    }

    private void video(long exerciseId, String videoId) throws Exception {
        put(riley, "/api/exercises/" + exerciseId + "/video", Map.of("link", "https://youtu.be/" + videoId));
    }

    private static String videoOf(JsonNode exercise) {
        return exercise.path("video").path("videoId").asText(null);
    }

    private long exercise(Login who, String name, String imageKey) throws Exception {
        return id(post(who, "/api/exercises", Map.of("name", name, "primaryMuscles", List.of("quads"), "imageKey", imageKey)));
    }

    private static Map<String, Object> routine(String name, String type, List<String> tags, List<Map<String, Object>> circuits,
                                               Object... steps) {
        return Map.of("name", name, "routineType", type, "tags", tags, "circuits", circuits, "exercises", List.of(steps));
    }

    private static Map<String, Object> circuit(String name, int rounds) {
        Map<String, Object> out = new HashMap<>(Map.of("rounds", rounds, "oneAtATime", false, "roundRestUntilReady", false,
                "restAfterUntilReady", false));
        out.put("name", name);
        return out;
    }

    private static Map<String, Object> step(long exerciseId, int circuit, String note, Map<String, Object> more) {
        Map<String, Object> out = new HashMap<>(Map.of("exerciseId", exerciseId, "section", "main", "stepMode", "until_done", "circuit", circuit));
        out.put("note", note);
        out.putAll(more);
        return out;
    }

    private static Map<String, Object> workout(int week, JsonNode routine, Long id) {
        Map<String, Object> out = new HashMap<>(Map.of("week", week, "routineId", id(routine)));
        out.put("id", id);
        return out;
    }

    private static long id(JsonNode node) {
        return node.get("id").asLong();
    }

    private static long stepId(JsonNode routine, int index) {
        return id(routine.get("exercises").get(index));
    }

    private static String person(Login who) {
        return "/api/people/" + who.personId();
    }

    private static String path(Login who, JsonNode program) {
        return person(who) + "/programs/" + id(program);
    }

    private Login login(String name) throws Exception {
        String email = "creator-" + name.toLowerCase() + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, name);
        return new Login(registered.get("token").asText(), id(registered.get("person")));
    }

    private JsonNode get(Login who, String path) throws Exception {
        return ok(send(HttpMethod.GET, who, path, null));
    }

    private JsonNode post(Login who, String path, Object body) throws Exception {
        return ok(send(HttpMethod.POST, who, path, body));
    }

    private JsonNode put(Login who, String path, Object body) throws Exception {
        return ok(send(HttpMethod.PUT, who, path, body));
    }

    private JsonNode ok(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private ResultActions send(HttpMethod method, Login who, String path, Object body) throws Exception {
        MockHttpServletRequestBuilder call = request(method, path).header("Authorization", "Bearer " + who.token());
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(call);
    }
}
