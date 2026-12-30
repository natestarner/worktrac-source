package com.worktrac.backend.routine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.exercise.VideoAvailabilityProbe;
import com.worktrac.backend.exercise.VideoAvailabilityProbe.Availability;
import com.worktrac.backend.exercise.VideoAvailabilityProbe.Details;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;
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

/**
 * What of a creator's own exercise travels with a routine or a program they share: its how-to video, picture, muscles
 * and type, at Add and when they change later. Jess makes and shares; Fran, another household, adds; Zoe adds Fran's.
 */
@AutoConfigureMockMvc
class SharedExercisesTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";
    private static final String WALK = "Zorp Crab Walk";
    private static final String ROW = "Zorp Row";
    private static final String FIRST = "aqz-KE-bpKQ";
    private static final String SECOND = "jNQXAC9IVRw";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, SharedExercisesTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private EmailService emailService;

    // Never the real YouTube from a test.
    @MockitoBean
    private VideoAvailabilityProbe probe;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private record Login(String token, long personId) {
    }

    private Login jess;
    private Login fran;
    private long walk;
    private long row;
    private JsonNode legs;

    @BeforeEach
    void setUp() throws Exception {
        when(probe.lookUp(anyString())).thenReturn(new Details(Availability.AVAILABLE, "Jess Moreno", false));
        when(probe.lookUp(SECOND)).thenReturn(new Details(Availability.AVAILABLE, "Jess Moreno", true));
        jess = login("Jess");
        fran = login("Fran");
        walk = exercise(jess, WALK, "icon-dumbbell");
        row = exercise(jess, ROW, null);
        video(jess, walk, FIRST);
        legs = routine(jess, "Legs", step(walk), step(row));
    }

    @Test
    @DisplayName("Add brings the video, marked as shared, with the picture and the muscles")
    void add() throws Exception {
        added(fran, legs);

        JsonNode hers = one(fran, WALK);
        assertThat(videoOf(hers)).isEqualTo(FIRST);
        assertThat(hers.get("video").get("shared").asBoolean()).isTrue();
        assertThat(hers.get("imageKey").asText()).isEqualTo("icon-dumbbell");
        assertThat(hers.get("primaryMuscles").toString()).isEqualTo("[\"quads\"]");
        assertThat(one(fran, ROW).get("video").isNull()).isTrue();
        assertThat(one(jess, WALK).get("video").get("shared").asBoolean()).isFalse();
        // Before Add, the link names the channel and the video to nobody.
        assertThat(ok(send(HttpMethod.GET, null, "/api/shared/" + share(jess, legs), null)).toString()).doesNotContain(FIRST);
    }

    @Test
    @DisplayName("what the creator changes is offered once, by name, and Update my copy takes it")
    void theUpdate() throws Exception {
        JsonNode copy = added(fran, legs);
        assertThat(offered(fran, copy)).isFalse();

        video(jess, walk, SECOND);
        picture(jess, walk, "icon-kettlebell");
        put(jess, "/api/exercises/" + walk + "/muscles", Map.of("primaryMuscles", List.of("abductors"), "secondaryMuscles", List.of("quads")));
        put(jess, "/api/exercises/" + walk + "/load-type", Map.of("loadType", "bodyweight"));
        assertThat(offered(fran, copy)).isTrue();

        JsonNode changes = get(fran, update(fran, copy));
        assertThat(told(changes)).containsExactly("changed " + WALK + ": video, picture, muscles, loadType");
        assertThat(changes.get("edited").asBoolean()).isFalse();
        assertThat(videoOf(one(fran, WALK))).isEqualTo(FIRST);

        take(fran, copy);
        JsonNode hers = one(fran, WALK);
        assertThat(videoOf(hers)).isEqualTo(SECOND);
        assertThat(hers.get("video").get("tall").asBoolean()).isTrue();
        assertThat(hers.get("imageKey").asText()).isEqualTo("icon-kettlebell");
        assertThat(hers.get("primaryMuscles").toString()).isEqualTo("[\"abductors\"]");
        assertThat(hers.get("loadType").asText()).isEqualTo("bodyweight");
        assertThat(offered(fran, copy)).isFalse();
        assertThat(told(get(fran, update(fran, copy)))).isEmpty();

        // Taking the video off is a change like any other.
        video(jess, walk, null);
        assertThat(told(get(fran, update(fran, copy)))).containsExactly("changed " + WALK + ": video");
        take(fran, copy);
        assertThat(one(fran, WALK).get("video").isNull()).isTrue();
    }

    @Test
    @DisplayName("saving the same thing again offers nothing")
    void nothingChanged() throws Exception {
        JsonNode copy = added(fran, legs);
        video(jess, walk, FIRST);
        picture(jess, walk, "icon-dumbbell");
        put(jess, "/api/exercises/" + walk + "/muscles", Map.of("primaryMuscles", List.of("quads"), "secondaryMuscles", List.of()));
        assertThat(offered(fran, copy)).isFalse();
    }

    @Test
    @DisplayName("once Fran changes the exercise it is hers, and the creator's changes leave it alone")
    void hersNow() throws Exception {
        JsonNode copy = added(fran, legs);
        picture(fran, id(one(fran, WALK)), "icon-timer");
        video(jess, walk, SECOND);

        assertThat(told(get(fran, update(fran, copy)))).isEmpty();
        take(fran, copy);
        assertThat(videoOf(one(fran, WALK))).isEqualTo(FIRST);
        assertThat(one(fran, WALK).get("imageKey").asText()).isEqualTo("icon-timer");

        video(fran, id(one(fran, WALK)), "abcdefghijk");
        assertThat(one(fran, WALK).get("video").get("shared").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("a video Fran takes off stays off, whatever the creator does next")
    void takenOff() throws Exception {
        JsonNode copy = added(fran, legs);
        video(fran, id(one(fran, WALK)), null);
        video(jess, walk, SECOND);

        assertThat(told(get(fran, update(fran, copy)))).isEmpty();
        take(fran, copy);
        assertThat(one(fran, WALK).get("video").isNull()).isTrue();
    }

    @Test
    @DisplayName("an exercise Fran already had keeps what it has, and only an empty picture or video is filled")
    void sheAlreadyHadIt() throws Exception {
        picture(jess, row, "icon-barbell");
        long hersWalk = exercise(fran, WALK.toUpperCase(), "icon-timer");
        long hersRow = exercise(fran, ROW, null);
        video(fran, hersRow, "abcdefghijk");
        put(fran, "/api/exercises/" + hersWalk + "/muscles", Map.of("primaryMuscles", List.of("abs"), "secondaryMuscles", List.of()));

        JsonNode copy = added(fran, legs);

        assertThat(copy.get("exercises").get(0).get("exerciseId").asLong()).isEqualTo(hersWalk);
        JsonNode walkNow = one(fran, WALK);
        assertThat(videoOf(walkNow)).isEqualTo(FIRST);
        assertThat(walkNow.get("video").get("shared").asBoolean()).isTrue();
        assertThat(walkNow.get("imageKey").asText()).isEqualTo("icon-timer");
        assertThat(walkNow.get("primaryMuscles").toString()).isEqualTo("[\"abs\"]");
        assertThat(videoOf(one(fran, ROW))).isEqualTo("abcdefghijk");
        assertThat(one(fran, ROW).get("imageKey").asText()).isEqualTo("icon-barbell");

        // It was hers first, so a later change isn't offered for it.
        video(jess, walk, SECOND);
        picture(jess, walk, "icon-machine");
        assertThat(told(get(fran, update(fran, copy)))).isEmpty();
    }

    @Test
    @DisplayName("a copy from before videos travelled is given the creator's first one")
    void anOldCopy() throws Exception {
        video(jess, walk, null);
        JsonNode copy = added(fran, legs);
        jdbc.update("DELETE FROM exercise_sources WHERE exercise_id = ?", id(one(fran, WALK)));

        video(jess, walk, FIRST);
        assertThat(told(get(fran, update(fran, copy)))).containsExactly("changed " + WALK + ": video");
        take(fran, copy);
        assertThat(one(fran, WALK).get("video").get("shared").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("renamed by its creator and shared again, it is still the one exercise")
    void renamed() throws Exception {
        added(fran, legs);
        JsonNode push = routine(jess, "Push", step(walk));
        put(jess, "/api/exercises/" + walk, Map.of("name", "Zorp Side Steps"));

        JsonNode second = added(fran, push);

        assertThat(second.get("exercises").get(0).get("exerciseId").asLong()).isEqualTo(id(one(fran, WALK)));
        assertThat(named(fran, "Zorp Side Steps")).isEmpty();
    }

    @Test
    @DisplayName("a creator's dead or turned-off video isn't handed on, and doesn't take a copy's away")
    void aDeadOne() throws Exception {
        JsonNode copy = added(fran, legs);
        jdbc.update("UPDATE exercise_videos SET status = 'unavailable' WHERE exercise_id = ?", walk);
        put(jess, "/api/exercises/" + walk + "/load-type", Map.of("loadType", "bodyweight"));
        assertThat(told(get(fran, update(fran, copy)))).containsExactly("changed " + WALK + ": loadType");

        Login zoe = login("Zoe");
        added(zoe, legs);
        assertThat(one(zoe, WALK).get("video").isNull()).isTrue();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM exercise_videos WHERE exercise_id = ?", Integer.class,
                id(one(zoe, WALK)))).isZero();
    }

    @Test
    @DisplayName("an alternative's exercise follows too, and its line says which one it is")
    void anAlternative() throws Exception {
        Map<String, Object> step = step(row);
        step.put("alternatives", List.of(Map.of("exerciseId", walk)));
        JsonNode push = routine(jess, "Push", step);
        JsonNode copy = added(fran, push);
        assertThat(videoOf(one(fran, WALK))).isEqualTo(FIRST);

        video(jess, walk, SECOND);
        JsonNode detail = get(fran, update(fran, copy)).get("steps").get(0).get("details").get(0);
        assertThat(detail.toString()).isEqualTo("{\"field\":\"alternativeExercise\",\"from\":\"" + WALK + "\",\"to\":\"video\"}");
        take(fran, copy);
        assertThat(videoOf(one(fran, WALK))).isEqualTo(SECOND);
    }

    @Test
    @DisplayName("a copy of a copy is offered it once Fran has taken it")
    void aCopyOfACopy() throws Exception {
        JsonNode frans = added(fran, legs);
        Login zoe = login("Zoe");
        JsonNode zoes = added(zoe, frans);
        assertThat(videoOf(one(zoe, WALK))).isEqualTo(FIRST);

        video(jess, walk, SECOND);
        assertThat(offered(zoe, zoes)).isFalse();
        take(fran, frans);
        assertThat(offered(zoe, zoes)).isTrue();
        take(zoe, zoes);
        assertThat(videoOf(one(zoe, WALK))).isEqualTo(SECOND);
    }

    @Test
    @DisplayName("a program carries it, counts it as a change, and one update reaches every routine with the exercise")
    void aProgram() throws Exception {
        JsonNode push = routine(jess, "Push", step(walk));
        JsonNode program = post(jess, person(jess) + "/programs", Map.of("name", "Eight Weeks", "timesAround", 1, "workouts",
                List.of(Map.of("week", 1, "routineId", id(legs)), Map.of("week", 1, "routineId", id(push)))));
        String code = post(jess, person(jess) + "/programs/" + id(program) + "/share", null).get("code").asText();
        JsonNode copy = post(fran, "/api/shared-programs/" + code + "/add", Map.of("personId", fran.personId())).get("program");
        JsonNode alone = added(fran, legs);
        assertThat(named(fran, WALK)).hasSize(1);
        assertThat(videoOf(one(fran, WALK))).isEqualTo(FIRST);

        video(jess, walk, SECOND);
        String path = person(fran) + "/programs/" + id(copy) + "/update";
        JsonNode changes = get(fran, path);
        assertThat(changes.get("routines").toString()).contains("\"name\":\"Legs\"", "\"name\":\"Push\"", "\"changed\":1");
        JsonNode updated = post(fran, path, Map.of("version", changes.get("version").asInt()));

        assertThat(updated.get("updateAvailable").asBoolean()).isFalse();
        assertThat(videoOf(one(fran, WALK))).isEqualTo(SECOND);
        // The routine she also added by itself is offered an update with nothing left to change in it.
        assertThat(told(get(fran, update(fran, alone)))).isEmpty();
    }

    @Test
    @DisplayName("with sharing off, the links, the updates and sharing itself all stop, and come back with it on")
    void sharingOff() throws Exception {
        JsonNode copy = added(fran, legs);
        String code = share(jess, legs);
        video(jess, walk, SECOND);
        sharing(jess, true);

        send(HttpMethod.GET, null, "/api/shared/" + code, null).andExpect(status().isNotFound());
        assertThat(offered(fran, copy)).isFalse();
        send(HttpMethod.POST, jess, person(jess) + "/routines/" + id(legs) + "/share", null).andExpect(status().isForbidden());
        assertThat(get(jess, person(jess) + "/routines").get(0).get("canShare").asBoolean()).isFalse();
        // What she added stays hers, video and all.
        assertThat(videoOf(one(fran, WALK))).isEqualTo(FIRST);

        sharing(jess, false);
        send(HttpMethod.GET, null, "/api/shared/" + code, null).andExpect(status().isOk());
        assertThat(offered(fran, copy)).isTrue();
    }

    // ── Requests ────────────────────────────────────────────────────────────────────────────

    /** Each step of the change list: its kind, its exercise, and the fields that changed. */
    private static List<String> told(JsonNode changes) {
        List<String> out = new ArrayList<>();
        changes.get("steps").forEach(step -> {
            List<String> fields = new ArrayList<>();
            step.get("details").forEach(detail -> fields.add(detail.get("field").asText()));
            out.add(step.get("kind").asText() + " " + step.get("exerciseName").asText() + ": " + String.join(", ", fields));
        });
        return out;
    }

    private void sharing(Login who, boolean off) {
        jdbc.update("UPDATE accounts SET sharing_off = ? WHERE id = (SELECT account_id FROM people WHERE id = ?)", off, who.personId());
    }

    private void video(Login who, long exerciseId, String videoId) throws Exception {
        put(who, "/api/exercises/" + exerciseId + "/video",
                Collections.singletonMap("link", videoId == null ? null : "https://youtu.be/" + videoId));
    }

    private void picture(Login who, long exerciseId, String key) throws Exception {
        put(who, "/api/exercises/" + exerciseId + "/picture", Map.of("imageKey", key));
    }

    private static String videoOf(JsonNode exercise) {
        return exercise.get("video").get("videoId").asText();
    }

    private String share(Login who, JsonNode routine) throws Exception {
        return post(who, person(who) + "/routines/" + id(routine) + "/share", null).get("code").asText();
    }

    /** Whoever made the routine shares it, and {@code who} adds it. */
    private JsonNode added(Login who, JsonNode routine) throws Exception {
        long maker = jdbc.queryForObject("SELECT person_id FROM routines WHERE id = ?", Long.class, id(routine));
        String code = share(maker == jess.personId() ? jess : fran, routine);
        return post(who, "/api/shared/" + code + "/add", Map.of("personId", who.personId())).get("routine");
    }

    private boolean offered(Login who, JsonNode copy) throws Exception {
        return StreamSupport.stream(get(who, person(who) + "/routines").spliterator(), false)
                .filter(routine -> id(routine) == id(copy)).findFirst().orElseThrow().get("updateAvailable").asBoolean();
    }

    private static String update(Login who, JsonNode copy) {
        return person(who) + "/routines/" + id(copy) + "/update";
    }

    private void take(Login who, JsonNode copy) throws Exception {
        post(who, update(who, copy), Map.of("version", get(who, update(who, copy)).get("version").asInt()));
    }

    private JsonNode one(Login who, String name) throws Exception {
        List<JsonNode> found = named(who, name);
        assertThat(found).hasSize(1);
        return found.getFirst();
    }

    private List<JsonNode> named(Login who, String name) throws Exception {
        return StreamSupport.stream(get(who, "/api/exercises").spliterator(), false)
                .filter(e -> e.get("name").asText().equalsIgnoreCase(name)).toList();
    }

    private long exercise(Login who, String name, String imageKey) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("name", name, "primaryMuscles", List.of("quads")));
        body.put("imageKey", imageKey);
        return id(post(who, "/api/exercises", body));
    }

    private static Map<String, Object> step(long exerciseId) {
        return new HashMap<>(Map.of("exerciseId", exerciseId));
    }

    private JsonNode routine(Login who, String name, Object... steps) throws Exception {
        return post(who, person(who) + "/routines", Map.of("name", name, "routineType", "standard", "exercises", List.of(steps)));
    }

    private static long id(JsonNode node) {
        return node.get("id").asLong();
    }

    private static String person(Login who) {
        return "/api/people/" + who.personId();
    }

    private Login login(String name) throws Exception {
        String email = "shared-exercise-" + name.toLowerCase() + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, name);
        mockMvc.perform(request(HttpMethod.POST, "/api/auth/test/early-access").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("feature", "programs").param("enabled", "true"))
                .andExpect(status().isNoContent());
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
        var call = request(method, path);
        if (who != null) {
            call.header("Authorization", "Bearer " + who.token());
        }
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(call);
    }
}
