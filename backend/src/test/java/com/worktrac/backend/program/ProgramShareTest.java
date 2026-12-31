package com.worktrac.backend.program;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.LongStream;
import java.util.stream.StreamSupport;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import com.worktrac.backend.explore.ExploreService;

/**
 * A program shared by link, through the real endpoints: what the link shows, what Add makes, Explore, and what
 * its creator's later changes do to a copy, for somebody partway through it too.
 *
 * <p>Nate shares; Fran, another household, adds.
 */
@AutoConfigureMockMvc
class ProgramShareTest extends AbstractIntegrationTest {


    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ProgramShareTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ExploreService exploreService;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String nate;
    private String fran;
    private String nateEmail;
    private long nateId;
    private long franId;
    private long press;
    private long row;
    private JsonNode legs;
    private JsonNode push;
    private JsonNode original;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        nateEmail = "program-share-nate-" + suffix + "@example.com";
        String franEmail = "program-share-fran-" + suffix + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, nateEmail, "Nate");
        nate = registered.get("token").asText();
        nateId = registered.get("person").get("id").asLong();
        JsonNode other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, franEmail, "Fran");
        fran = other.get("token").asText();
        franId = other.get("person").get("id").asLong();
        press = exercise("Zorp Press");
        row = exercise("Zorp Row");
        legs = routine("Legs", press, row);
        push = routine("Push", press);
        // Week 1: Legs, Push. Week 2: Legs. Twice.
        original = ok(send(HttpMethod.POST, nate, programs(nateId), program("Strong at Home", 2,
                workout(1, id(legs), null), workout(1, id(push), null), workout(2, id(legs), null))));
        // From here on they are the program's own copies, which is what its link shows.
        legs = original.get("workouts").get(0).deepCopy();
        push = original.get("workouts").get(1).deepCopy();
        for (JsonNode own : List.of(legs, push)) {
            ((ObjectNode) own).set("id", own.get("routineId"));
        }
    }

    // ── The link ────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a program's link shows it and its routines and nothing of the sharer, and Stop turns it off for good")
    void shareOpenStop() throws Exception {
        ok(send(HttpMethod.POST, nate, "/api/people/" + nateId + "/routines/" + id(legs) + "/share", null));
        JsonNode link = ok(send(HttpMethod.POST, nate, path(nateId, original) + "/share", null));
        String code = link.get("code").asText();
        assertThat(link.get("url").asText()).endsWith("/p/" + code);
        assertThat(share()).isEqualTo(code);
        assertThat(open(nate, nateId, original).get("shareCode").asText()).isEqualTo(code);

        JsonNode page = ok(send(HttpMethod.GET, null, shared(code), null));
        assertThat(page.get("name").asText()).isEqualTo("Strong at Home");
        assertThat(page.get("sharedBy").asText()).isEqualTo("Nate");
        assertThat(page.get("timesAround").asInt()).isEqualTo(2);
        // Each routine once, however often it comes up.
        assertThat(texts(page.get("routines"), "name")).containsExactly("Legs", "Push");
        assertThat(texts(page.get("workouts"), "routine")).containsExactly("0", "1", "0");
        assertThat(texts(page.get("workouts"), "week")).containsExactly("1", "1", "2");
        // Nor the link one of its routines has of its own.
        assertThat(texts(page.get("routines"), "code")).containsOnly("null");
        assertThat(page.toString()).doesNotContain("routineId", "exerciseId", "personId", "\"id\"");
        send(HttpMethod.GET, null, shared(code) + "/preview", null).andExpect(status().isOk());
        // Its own picture, even where no drawing can be read, and not the plain one it falls back to.
        send(HttpMethod.GET, null, shared(code) + "/preview.jpg", null).andExpect(status().isOk())
                .andExpect(content().contentType("image/jpeg"));

        send(HttpMethod.DELETE, nate, path(nateId, original) + "/share", null).andExpect(status().isNoContent());
        for (String gone : List.of(code, "0000000000", "not-a-code")) {
            send(HttpMethod.GET, null, shared(gone), null).andExpect(status().isNotFound());
        }
        assertThat(share()).isNotEqualTo(code);
    }

    @Test
    @DisplayName("only your own program can be shared, and not one with a trainer's routine in it")
    void mayShare() throws Exception {
        send(HttpMethod.POST, fran, path(franId, original) + "/share", null).andExpect(status().isNotFound());
        jdbc.update("UPDATE routines SET assigned_by_user_id = created_by_user_id WHERE id = ?", id(push));
        assertThat(send(HttpMethod.POST, nate, path(nateId, original) + "/share", null).andExpect(status().isConflict())
                .andReturn().getResponse().getContentAsString()).contains("Push");
    }

    // ── Add ─────────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("Add makes one copy with the routines inside it, off the Routines list, and a second Add opens it")
    void add() throws Exception {
        String code = share();
        JsonNode added = add(code);
        assertThat(added.get("alreadyHad").asBoolean()).isFalse();
        JsonNode copy = added.get("program");
        assertThat(texts(copy.get("workouts"), "name")).containsExactly("Legs", "Push", "Legs");
        assertThat(texts(copy.get("workouts"), "own")).containsOnly("true");
        assertThat(copy.get("workouts").get(0).get("routineId")).isEqualTo(copy.get("workouts").get(2).get("routineId"));
        assertThat(copy.get("timesAround").asInt()).isEqualTo(2);
        assertThat(copy.get("sourceName").asText()).isEqualTo("Nate");
        assertThat(copy.get("mine").isNull()).isTrue();
        assertThat(ok(send(HttpMethod.GET, fran, "/api/people/" + franId + "/routines", null))).isEmpty();
        // An exercise in both routines was made once.
        assertThat(jdbc.queryForObject("SELECT COUNT(DISTINCT re.exercise_id) FROM routine_exercises re "
                + "JOIN routines r ON r.id = re.routine_id WHERE r.program_id = ?", Integer.class, id(copy))).isEqualTo(2);

        JsonNode again = add(code);
        assertThat(again.get("alreadyHad").asBoolean()).isTrue();
        assertThat(id(again.get("program"))).isEqualTo(id(copy));
        assertThat(open(fran, franId, copy).get("sourceShareCode").asText()).isEqualTo(code);
        // Your own link opens your own program.
        JsonNode own = ok(send(HttpMethod.POST, nate, shared(code) + "/add", Map.of("personId", nateId)));
        assertThat(id(own.get("program"))).isEqualTo(id(original));
        send(HttpMethod.POST, fran, shared(code) + "/add", Map.of("personId", nateId)).andExpect(status().isNotFound());
        send(HttpMethod.POST, null, shared(code) + "/add", Map.of("personId", nateId)).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("a copy that can't be made leaves nothing behind")
    void addIsAllOrNothing() throws Exception {
        String code = share();
        // As many programs as one person may have (QuotaProperties), so the copy is one too many.
        long own = id(ok(send(HttpMethod.POST, fran, "/api/people/" + franId + "/routines",
                Map.of("name", "Mine", "exercises", List.of(Map.of("exerciseId", libraryExercise()))))));
        for (int i = 0; i < 20; i++) {
            ok(send(HttpMethod.POST, fran, programs(franId), program("Mine " + i, 1, workout(1, own, null))));
        }
        send(HttpMethod.POST, fran, shared(code) + "/add", Map.of("personId", franId)).andExpect(status().isForbidden());
        assertThat(texts(ok(send(HttpMethod.GET, fran, programs(franId), null)), "name")).hasSize(20).doesNotContain("Strong at Home");
    }

    // ── The creator's updates ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a change to the program or to a routine in it is offered, listed, and taken only when asked")
    void update() throws Exception {
        JsonNode copy = add(share()).get("program");
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isFalse();

        JsonNode core = routine("Core", row);
        save(legs, "Legs", row, press);
        ok(send(HttpMethod.PUT, nate, path(nateId, original), program("Stronger at Home", 3,
                workout(1, id(push), workoutId(original, 1)), workout(1, id(core), null),
                workout(3, id(legs), workoutId(original, 0)))));

        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isTrue();
        // Nothing has reached the copy.
        assertThat(texts(open(fran, franId, copy).get("workouts"), "name")).containsExactly("Legs", "Push", "Legs");

        JsonNode changes = changes(copy);
        assertThat(changes.get("nameTo").asText()).isEqualTo("Stronger at Home");
        assertThat(changes.get("timesTo").asInt()).isEqualTo(3);
        assertThat(texts(changes.get("workouts"), "kind")).containsExactly("added", "moved", "removed");
        assertThat(texts(changes.get("workouts"), "name")).containsExactly("Core", "Legs", "Legs");
        JsonNode legsChange = changes.get("routines").get(0);
        assertThat(legsChange.get("name").asText()).isEqualTo("Legs");
        assertThat(legsChange.get("edited").asBoolean()).isFalse();
        assertThat(legsChange.get("changes").get("moved").asInt()).isEqualTo(1);

        send(HttpMethod.POST, fran, path(franId, copy) + "/update", Map.of("version", version(changes) - 1))
                .andExpect(status().isConflict());
        JsonNode updated = take(copy, changes);
        assertThat(updated.get("name").asText()).isEqualTo("Stronger at Home");
        assertThat(updated.get("timesAround").asInt()).isEqualTo(3);
        assertThat(texts(updated.get("workouts"), "name")).containsExactly("Push", "Core", "Legs");
        assertThat(texts(updated.get("workouts"), "week")).containsExactly("1", "1", "2");
        assertThat(texts(updated.get("workouts"), "own")).containsOnly("true");
        assertThat(workoutId(updated, 2)).isEqualTo(workoutId(copy, 0));
        assertThat(stepsOf(updated.get("workouts").get(2))).containsExactly("Zorp Row", "Zorp Press");
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isFalse();
        // Taking it again is nothing new.
        assertThat(take(copy, changes).get("version")).isEqualTo(updated.get("version"));
    }

    @Test
    @DisplayName("what the person made theirs stays: a swapped workout, one they added, and a routine the creator didn't touch")
    void keepsTheirs() throws Exception {
        JsonNode copy = add(share()).get("program");
        long mine = id(ok(send(HttpMethod.POST, fran, "/api/people/" + franId + "/routines",
                Map.of("name", "Mine", "exercises", List.of(Map.of("exerciseId", libraryExercise()))))));
        long theirLegs = routineId(copy, 0);
        ok(send(HttpMethod.PUT, fran, "/api/people/" + franId + "/routines/" + theirLegs,
                Map.of("name", "Leg day", "exercises", List.of(Map.of("exerciseId", libraryExercise())))));
        copy = ok(send(HttpMethod.PUT, fran, path(franId, copy), program("Fran's plan", 2,
                workout(1, theirLegs, workoutId(copy, 0)), workout(1, mine, workoutId(copy, 1)),
                workout(2, theirLegs, workoutId(copy, 2)), workout(2, mine, null))));

        JsonNode core = routine("Core", row);
        ok(send(HttpMethod.PUT, nate, path(nateId, original), program("Strong at Home", 2,
                workout(1, id(legs), workoutId(original, 0)), workout(1, id(push), workoutId(original, 1)),
                workout(2, id(legs), workoutId(original, 2)), workout(2, id(core), null))));

        JsonNode changes = changes(copy);
        assertThat(changes.get("nameTo").isNull()).isTrue();
        assertThat(texts(changes.get("workouts"), "name")).containsExactly("Core");
        assertThat(changes.get("routines")).isEmpty();
        JsonNode updated = take(copy, changes);
        assertThat(updated.get("name").asText()).isEqualTo("Fran's plan");
        assertThat(texts(updated.get("workouts"), "name")).containsExactly("Leg day", "Mine", "Leg day", "Core", "Mine");

        // A change to a routine they have made theirs says it would replace that.
        save(legs, "Legs", row);
        JsonNode next = changes(updated);
        assertThat(next.get("workouts")).isEmpty();
        assertThat(next.get("routines").get(0).get("edited").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("somebody partway through keeps their place: what they did stays, and a new workout behind them is skipped")
    void partway() throws Exception {
        JsonNode copy = add(share()).get("program");
        ok(send(HttpMethod.POST, fran, path(franId, copy) + "/start", Map.of()));
        for (int i = 0; i < 2; i++) {
            send(HttpMethod.POST, fran, path(franId, copy) + "/entries", Map.of("key", UUID.randomUUID().toString(),
                    "kind", "DONE", "lap", 1, "workoutId", workoutId(copy, i))).andExpect(status().isNoContent());
        }
        JsonNode core = routine("Core", row);
        ok(send(HttpMethod.PUT, nate, path(nateId, original), program("Strong at Home", 2,
                workout(1, id(core), null), workout(1, id(push), workoutId(original, 1)),
                workout(2, id(legs), workoutId(original, 2)), workout(2, id(core), null))));

        JsonNode updated = take(copy, changes(copy));
        assertThat(texts(updated.get("workouts"), "name")).containsExactly("Core", "Push", "Legs", "Core");
        JsonNode entries = updated.get("mine").get("entries");
        assertThat(texts(entries, "kind")).containsExactly("DONE", "DONE", "SKIPPED");
        assertThat(entries.get(2).get("workoutId").asLong()).isEqualTo(workoutId(updated, 0));
        assertThat(entries.get(2).get("routineName").asText()).isEqualTo("Core");
    }

    @Test
    @DisplayName("Keep mine hides an update until the next one, and nothing is offered once sharing stops")
    void keepMine() throws Exception {
        JsonNode copy = add(share()).get("program");
        save(legs, "Legs", row);
        send(HttpMethod.POST, fran, path(franId, copy) + "/update/dismiss", Map.of("version", version(changes(copy))))
                .andExpect(status().isNoContent());
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isFalse();
        save(legs, "Legs", press);
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isTrue();
        send(HttpMethod.DELETE, nate, path(nateId, original) + "/share", null).andExpect(status().isNoContent());
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isFalse();
        send(HttpMethod.GET, fran, path(franId, copy) + "/update", null).andExpect(status().isNotFound());
    }

    // A program from before 2026-12-30 named the routines on the Routines list, and so did what its followers have.
    @Test
    @DisplayName("a shared program from before gets its own copies: nothing is offered for that, and the next change is")
    void sharedFromBefore() throws Exception {
        jdbc.update("UPDATE w SET routine_id = r.source_routine_id FROM program_workouts w JOIN routines r ON r.id = w.routine_id "
                + "WHERE w.program_id = ?", id(original));
        jdbc.update("DELETE FROM routines WHERE program_id = ?", id(original));
        long listed = jdbc.queryForObject("SELECT routine_id FROM program_workouts WHERE id = ?", Long.class, workoutId(original, 0));
        long listedPush = jdbc.queryForObject("SELECT routine_id FROM program_workouts WHERE id = ?", Long.class, workoutId(original, 1));
        JsonNode copy = add(share()).get("program");

        JsonNode saved = ok(send(HttpMethod.PUT, nate, path(nateId, original), program("Strong at Home", 2,
                workout(1, listed, workoutId(original, 0)), workout(1, listedPush, workoutId(original, 1)),
                workout(2, listed, workoutId(original, 2)))));
        assertThat(texts(saved.get("workouts"), "own")).containsOnly("true");
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isFalse();

        // The one on the list is no longer the program's.
        ok(send(HttpMethod.PUT, nate, "/api/people/" + nateId + "/routines/" + listed, steps("Mine alone", row)));
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isFalse();
        ok(send(HttpMethod.PUT, nate, "/api/people/" + nateId + "/routines/" + routineId(saved, 0), steps("Legs", row, press)));
        assertThat(open(fran, franId, copy).get("updateAvailable").asBoolean()).isTrue();
        JsonNode changes = changes(copy);
        assertThat(changes.get("workouts")).isEmpty();
        assertThat(changes.get("routines")).hasSize(1);
        assertThat(changes.get("routines").get(0).get("changes").get("moved").asInt()).isEqualTo(1);
        assertThat(changes.get("routines").get(0).get("changes").get("added").asInt()).isZero();
        assertThat(stepsOf(take(copy, changes).get("workouts").get(0))).containsExactly("Zorp Row", "Zorp Press");
    }

    // ── Explore ─────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("Explore shows the Huddle login's programs that are switched on, and a copy from there is Huddle's")
    void explore() throws Exception {
        exploreService.setLogin(nateEmail);
        assertThat(exploreService.adminView().programs()).singleElement().satisfies(listed -> {
            assertThat(listed.name()).isEqualTo("Strong at Home");
            assertThat(listed.weeks()).isEqualTo(4);
            assertThat(listed.workouts()).isEqualTo(6);
            assertThat(listed.shown()).isFalse();
        });
        assertThat(ok(send(HttpMethod.GET, fran, "/api/gallery", null)).get("programs")).isEmpty();
        exploreService.setProgramShown(id(original), true);

        JsonNode gallery = ok(send(HttpMethod.GET, fran, "/api/gallery", null));
        assertThat(gallery.get("creator").get("name").asText()).isEqualTo("Huddle");
        assertThat(gallery.get("routines")).isEmpty();
        assertThat(texts(gallery.get("programs"), "name")).containsExactly("Strong at Home");
        assertThat(add(gallery.get("programs").get(0).get("code").asText()).get("program").get("sourceName").asText())
                .isEqualTo("Huddle");

        exploreService.setProgramShown(id(original), false);
        assertThat(ok(send(HttpMethod.GET, fran, "/api/gallery", null)).get("programs")).isEmpty();
        exploreService.setLogin(null);
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private String share() throws Exception {
        return ok(send(HttpMethod.POST, nate, path(nateId, original) + "/share", null)).get("code").asText();
    }

    private JsonNode add(String code) throws Exception {
        return ok(send(HttpMethod.POST, fran, shared(code) + "/add", Map.of("personId", franId)));
    }

    private JsonNode changes(JsonNode copy) throws Exception {
        return ok(send(HttpMethod.GET, fran, path(franId, copy) + "/update", null));
    }

    private JsonNode take(JsonNode copy, JsonNode changes) throws Exception {
        return ok(send(HttpMethod.POST, fran, path(franId, copy) + "/update", Map.of("version", version(changes))));
    }

    private static int version(JsonNode changes) {
        return changes.get("version").asInt();
    }

    private JsonNode open(String token, long personId, JsonNode made) throws Exception {
        return StreamSupport.stream(ok(send(HttpMethod.GET, token, programs(personId), null)).spliterator(), false)
                .filter(p -> p.get("id").equals(made.get("id"))).findFirst().orElseThrow();
    }

    private long exercise(String name) throws Exception {
        return id(ok(send(HttpMethod.POST, nate, "/api/exercises", Map.of("name", name, "idempotencyKey", UUID.randomUUID().toString()))));
    }

    private long libraryExercise() throws Exception {
        return id(ok(send(HttpMethod.GET, fran, "/api/exercises", null)).get(0));
    }

    private JsonNode routine(String name, long... exerciseIds) throws Exception {
        return ok(send(HttpMethod.POST, nate, "/api/people/" + nateId + "/routines", steps(name, exerciseIds)));
    }

    private void save(JsonNode routine, String name, long... exerciseIds) throws Exception {
        ok(send(HttpMethod.PUT, nate, "/api/people/" + nateId + "/routines/" + id(routine), steps(name, exerciseIds)));
    }

    private static Map<String, Object> steps(String name, long... exerciseIds) {
        return Map.of("name", name, "exercises", LongStream.of(exerciseIds).mapToObj(e -> Map.of("exerciseId", e)).toList());
    }

    private List<String> stepsOf(JsonNode workout) throws Exception {
        JsonNode all = ok(send(HttpMethod.GET, fran, "/api/people/" + franId + "/routines?programs=true", null));
        JsonNode routine = StreamSupport.stream(all.spliterator(), false)
                .filter(r -> r.get("id").equals(workout.get("routineId"))).findFirst().orElseThrow();
        return texts(routine.get("exercises"), "exerciseName");
    }

    private static long id(JsonNode node) {
        return node.get("id").asLong();
    }

    private static long workoutId(JsonNode program, int index) {
        return id(program.get("workouts").get(index));
    }

    private static long routineId(JsonNode program, int index) {
        return program.get("workouts").get(index).get("routineId").asLong();
    }

    private static String programs(long personId) {
        return "/api/people/" + personId + "/programs";
    }

    private static String path(long personId, JsonNode program) {
        return programs(personId) + "/" + id(program);
    }

    private static String shared(String code) {
        return "/api/shared-programs/" + code;
    }

    @SafeVarargs
    private static Map<String, Object> program(String name, int timesAround, Map<String, Object>... workouts) {
        return Map.of("name", name, "timesAround", timesAround, "workouts", List.of(workouts));
    }

    private static Map<String, Object> workout(int week, long routineId, Long id) {
        Map<String, Object> out = new HashMap<>(Map.of("week", week, "routineId", routineId));
        out.put("id", id);
        return out;
    }

    private static List<String> texts(JsonNode array, String field) {
        return new ArrayList<>(StreamSupport.stream(array.spliterator(), false).map(n -> n.get(field).asText()).toList());
    }

    private JsonNode ok(ResultActions actions) throws Exception {
        return json(actions.andExpect(status().isOk()));
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private ResultActions send(HttpMethod method, String token, String path, Object body) throws Exception {
        MockHttpServletRequestBuilder call = request(method, path).header("Authorization", "Bearer " + token);
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(call);
    }
}
