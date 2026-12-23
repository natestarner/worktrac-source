package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.explore.ExploreService;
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
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.Iterator;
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
 * Sharing a routine by link, Add, and Explore (Duet loop 2), through the real endpoints.
 *
 * <p>Two households: Nate's (owner Nate, member Sam with their own login, on Plus) shares; Fran's
 * (owner Fran) adds. Names a person sees of the sharer are "Nate" / "Fran" (one-word names show as
 * typed, SharedByNameTest).
 */
@AutoConfigureMockMvc
class RoutineShareTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineShareTest.class);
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

    private String suffix;
    private String ownerEmail;
    private String ownerToken;
    private String memberToken;
    private long ownerPersonId;
    private long memberPersonId;
    private String franEmail;
    private String franToken;
    private long franPersonId;
    private long libraryExerciseId;

    @BeforeEach
    void setUp() throws Exception {
        suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerEmail = "share-owner-" + suffix + "@example.com";
        String memberEmail = "share-member-" + suffix + "@example.com";
        ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate")
                .get("token").asText();
        ownerPersonId = me(ownerToken).get("people").get(0).get("id").asLong();
        memberPersonId = json(mockMvc.perform(post("/api/people")
                .header("Authorization", bearer(ownerToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", "Sam")))))
                .get("id").asLong();
        plan(ownerEmail, "PLUS");
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                        .param("ownerEmail", ownerEmail).param("personName", "Sam")
                        .param("memberEmail", memberEmail).param("password", "password123"))
                .andExpect(status().isNoContent());
        memberToken = json(mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", memberEmail, "password", "password123")))))
                .get("token").asText();

        franEmail = "share-fran-" + suffix + "@example.com";
        franToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, franEmail, "Fran")
                .get("token").asText();
        franPersonId = me(franToken).get("people").get(0).get("id").asLong();

        libraryExerciseId = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(ownerToken))))
                .get(0).get("id").asLong();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private JsonNode me(String token) throws Exception {
        return json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(token))));
    }

    private void plan(String email, String plan) throws Exception {
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("plan", plan))
                .andExpect(status().isNoContent());
    }

    private long exercise(String token, String name) throws Exception {
        return json(mockMvc.perform(post("/api/exercises")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", name, "idempotencyKey", UUID.randomUUID().toString())))))
                .get("id").asLong();
    }

    private JsonNode routine(String token, long personId, String name, long... exerciseIds) throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (long id : exerciseIds) {
            rows.add(Map.of("exerciseId", id, "note", "Knees out"));
        }
        return json(mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", rows,
                                "routineType", "timed"))))
                .andExpect(status().isOk()));
    }

    private ResultActions share(String token, long personId, long routineId) throws Exception {
        return mockMvc.perform(post("/api/people/" + personId + "/routines/" + routineId + "/share")
                .header("Authorization", bearer(token)));
    }

    private String shareCode(String token, long personId, long routineId) throws Exception {
        return json(share(token, personId, routineId).andExpect(status().isOk())).get("code").asText();
    }

    private ResultActions open(String code) throws Exception {
        return mockMvc.perform(get("/api/shared/" + code));
    }

    private ResultActions add(String token, String code, long personId) throws Exception {
        return mockMvc.perform(post("/api/shared/" + code + "/add")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("personId", personId))));
    }

    private List<JsonNode> list(String token, long personId) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        json(mockMvc.perform(get("/api/people/" + personId + "/routines").header("Authorization", bearer(token))))
                .forEach(out::add);
        return out;
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        if (node.isObject()) {
            Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> field = fields.next();
                names.add(field.getKey());
                names.addAll(fieldNames(field.getValue()));
            }
        } else if (node.isArray()) {
            node.forEach(child -> names.addAll(fieldNames(child)));
        }
        return names;
    }

    // ── sharing ─────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("sharing gives one link, the page shows the routine and nothing of the sharer, and Stop turns it off for good")
    void shareOpenStop() throws Exception {
        long id = routine(ownerToken, ownerPersonId, "Zorp Push", libraryExerciseId).get("id").asLong();
        JsonNode link = json(share(ownerToken, ownerPersonId, id).andExpect(status().isOk()));
        String code = link.get("code").asText();
        assertThat(code).matches("[A-Za-z0-9]{10}");
        assertThat(link.get("url").asText()).endsWith("/r/" + code);
        // Sharing again keeps the same link.
        assertThat(shareCode(ownerToken, ownerPersonId, id)).isEqualTo(code);

        JsonNode page = json(open(code).andExpect(status().isOk()));
        assertThat(page.get("name").asText()).isEqualTo("Zorp Push");
        assertThat(page.get("sharedBy").asText()).isEqualTo("Nate");
        assertThat(page.get("exercises").get(0).get("note").asText()).isEqualTo("Knees out");
        // No ids of anything in the sharer's household, no targets, no counts.
        assertThat(fieldNames(page)).doesNotContain("id", "routineId", "personId", "accountId", "exerciseId",
                "targetWeight", "targetReps", "timesDone");

        // The owner's list shows the link; the page is no-store.
        assertThat(list(ownerToken, ownerPersonId).get(0).get("shareCode").asText()).isEqualTo(code);
        assertThat(open(code).andReturn().getResponse().getHeader("Cache-Control")).contains("no-store");

        mockMvc.perform(delete("/api/people/" + ownerPersonId + "/routines/" + id + "/share")
                .header("Authorization", bearer(ownerToken))).andExpect(status().isNoContent());
        open(code).andExpect(status().isNotFound());
        String again = shareCode(ownerToken, ownerPersonId, id);
        assertThat(again).isNotEqualTo(code);
        open(code).andExpect(status().isNotFound());
        open(again).andExpect(status().isOk());
    }

    @Test
    @DisplayName("shares sent at once (the sheet opening twice, a double tap) all get the one link that works")
    void concurrentShares() throws Exception {
        long id = routine(ownerToken, ownerPersonId, "Zorp Race", libraryExerciseId).get("id").asLong();
        int n = 6;
        ExecutorService pool = Executors.newFixedThreadPool(n);
        try {
            CountDownLatch start = new CountDownLatch(1);
            List<Future<String>> answers = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                answers.add(pool.submit(() -> {
                    start.await();
                    return shareCode(ownerToken, ownerPersonId, id);
                }));
            }
            start.countDown();
            Set<String> codes = new HashSet<>();
            for (Future<String> answer : answers) {
                codes.add(answer.get());
            }
            assertThat(codes).hasSize(1);
            open(codes.iterator().next()).andExpect(status().isOk());
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("an unknown code, a malformed one and a deleted routine's are all not found")
    void notFound() throws Exception {
        open("AAAAAAAAAA").andExpect(status().isNotFound());
        open("short").andExpect(status().isNotFound());
        long id = routine(ownerToken, ownerPersonId, "Zorp Gone", libraryExerciseId).get("id").asLong();
        String code = shareCode(ownerToken, ownerPersonId, id);
        mockMvc.perform(delete("/api/people/" + ownerPersonId + "/routines/" + id)
                .header("Authorization", bearer(ownerToken))).andExpect(status().is2xxSuccessful());
        open(code).andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("a paused member's links are off, and come back when the plan does")
    void pausedSharer() throws Exception {
        long id = routine(memberToken, memberPersonId, "Zorp Sam", libraryExerciseId).get("id").asLong();
        String code = shareCode(memberToken, memberPersonId, id);
        JsonNode page = json(open(code).andExpect(status().isOk()));
        assertThat(page.get("sharedBy").asText()).isEqualTo("Sam");
        plan(ownerEmail, "FREE");
        open(code).andExpect(status().isNotFound());
        plan(ownerEmail, "PLUS");
        open(code).andExpect(status().isOk());
    }

    @Test
    @DisplayName("only your own list: a member can't share someone else's routine, and nobody can share one a trainer assigned")
    void whoMayShare() throws Exception {
        long ownerRoutine = routine(ownerToken, ownerPersonId, "Zorp Owner", libraryExerciseId).get("id").asLong();
        assertThat(share(memberToken, ownerPersonId, ownerRoutine).andReturn().getResponse().getStatus())
                .isBetween(400, 499);
        // The owner may write Sam, but Sam's list is not the owner's own: no Share there either.
        long samRoutine = routine(memberToken, memberPersonId, "Zorp Own", libraryExerciseId).get("id").asLong();
        share(ownerToken, memberPersonId, samRoutine).andExpect(status().isForbidden());

        // Copy to Sam from the owner: assigned, so Sam can't share it (Q6).
        JsonNode copy = json(mockMvc.perform(post("/api/people/" + ownerPersonId + "/routines/" + ownerRoutine + "/copy")
                        .header("Authorization", bearer(ownerToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("targetPersonIds", List.of(memberPersonId)))))
                .andExpect(status().isOk())).get(0);
        JsonNode asSamSees = list(memberToken, memberPersonId).stream()
                .filter(r -> r.get("id").asLong() == copy.get("id").asLong()).findFirst().orElseThrow();
        assertThat(asSamSees.get("canShare").asBoolean()).isFalse();
        share(memberToken, memberPersonId, copy.get("id").asLong()).andExpect(status().isForbidden());

        // Sam's own routine: shareable, and the DTO says so.
        assertThat(list(memberToken, memberPersonId).stream()
                .filter(r -> r.get("id").asLong() == samRoutine).findFirst().orElseThrow()
                .get("canShare").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("a picture chosen for your own exercise shows on the shared page and comes with the copy")
    void aChosenPictureIsShared() throws Exception {
        long sled = exercise(ownerToken, "Zorp Pictured Sled");
        long rope = exercise(ownerToken, "Zorp Plain Rope");
        mockMvc.perform(put("/api/exercises/" + sled + "/picture")
                .header("Authorization", bearer(ownerToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"imageKey\":\"icon-kettlebell\"}")).andExpect(status().isOk());
        String code = shareCode(ownerToken, ownerPersonId,
                routine(ownerToken, ownerPersonId, "Zorp Pictures", sled, rope, libraryExerciseId).get("id").asLong());

        JsonNode shown = json(open(code).andExpect(status().isOk())).get("exercises");
        assertThat(shown.get(0).get("imageKey").asText()).isEqualTo("icon-kettlebell");
        assertThat(shown.get(1).get("imageKey").isNull()).isTrue();
        assertThat(shown.get(2).get("imageKey").isNull()).isFalse();

        json(add(franToken, code, franPersonId).andExpect(status().isOk()));
        for (JsonNode e : json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(franToken))))) {
            if (e.get("name").asText().equals("Zorp Pictured Sled")) {
                assertThat(e.get("imageKey").asText()).isEqualTo("icon-kettlebell");
                return;
            }
        }
        throw new AssertionError("Fran has no copy of the sled");
    }

    // ── Add ─────────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("Add makes the adder's own copy with their own exercises, and a second Add opens it")
    void addMakesACopy() throws Exception {
        long nateSled = exercise(ownerToken, "Zorp Sled");
        long nateRope = exercise(ownerToken, "Zorp Rope");
        // Fran already has a Sled of her own (another case), and no Rope.
        long franSled = exercise(franToken, "zorp sled");
        JsonNode original = routine(ownerToken, ownerPersonId, "Zorp Day", libraryExerciseId, nateSled, nateRope);
        String code = shareCode(ownerToken, ownerPersonId, original.get("id").asLong());

        JsonNode result = json(add(franToken, code, franPersonId).andExpect(status().isOk()));
        assertThat(result.get("alreadyHad").asBoolean()).isFalse();
        JsonNode copy = result.get("routine");
        assertThat(copy.get("name").asText()).isEqualTo("Zorp Day");
        assertThat(copy.get("sourceName").asText()).isEqualTo("Nate");
        assertThat(copy.get("routineType").asText()).isEqualTo("timed");
        JsonNode steps = copy.get("exercises");
        assertThat(steps.get(0).get("exerciseId").asLong()).isEqualTo(libraryExerciseId);
        assertThat(steps.get(1).get("exerciseId").asLong()).isEqualTo(franSled);
        long franRope = steps.get(2).get("exerciseId").asLong();
        assertThat(franRope).isNotEqualTo(nateRope);
        assertThat(steps.get(2).get("note").asText()).isEqualTo("Knees out");

        // Her catalogue: one Sled (her own), and a Rope of her own now.
        JsonNode catalog = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(franToken))));
        long sleds = 0;
        boolean ropeIsHers = false;
        for (JsonNode e : catalog) {
            if (e.get("name").asText().equalsIgnoreCase("Zorp Sled")) {
                sleds++;
            }
            if (e.get("id").asLong() == franRope) {
                ropeIsHers = true;
            }
        }
        assertThat(sleds).isEqualTo(1);
        assertThat(ropeIsHers).isTrue();
        // Nate's Rope is not visible to Fran.
        for (JsonNode e : catalog) {
            assertThat(e.get("id").asLong()).isNotEqualTo(nateRope);
        }

        // Where it came from, for loop 3.
        Map<String, Object> stored = jdbc.queryForMap(
                "SELECT source_routine_id, source_version FROM routines WHERE id = ?", copy.get("id").asLong());
        assertThat(((Number) stored.get("source_routine_id")).longValue()).isEqualTo(original.get("id").asLong());
        assertThat(((Number) stored.get("source_version")).intValue()).isEqualTo(1);
        assertThat(jdbc.queryForObject(
                "SELECT COUNT(*) FROM routine_exercises WHERE routine_id = ? AND source_step_id IS NOT NULL",
                Integer.class, copy.get("id").asLong())).isEqualTo(3);

        // A second Add opens the same copy.
        JsonNode again = json(add(franToken, code, franPersonId).andExpect(status().isOk()));
        assertThat(again.get("alreadyHad").asBoolean()).isTrue();
        assertThat(again.get("routine").get("id").asLong()).isEqualTo(copy.get("id").asLong());
        assertThat(list(franToken, franPersonId).stream().filter(r -> r.get("name").asText().equals("Zorp Day")))
                .hasSize(1);
    }

    @Test
    @DisplayName("adding your own link opens your routine; Add for someone you can't write is refused")
    void addOwnAndNotYours() throws Exception {
        long id = routine(ownerToken, ownerPersonId, "Zorp Mine", libraryExerciseId).get("id").asLong();
        String code = shareCode(ownerToken, ownerPersonId, id);
        JsonNode result = json(add(ownerToken, code, ownerPersonId).andExpect(status().isOk()));
        assertThat(result.get("alreadyHad").asBoolean()).isTrue();
        assertThat(result.get("routine").get("id").asLong()).isEqualTo(id);
        assertThat(add(franToken, code, ownerPersonId).andReturn().getResponse().getStatus()).isBetween(400, 499);
        mockMvc.perform(post("/api/shared/" + code + "/add")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("personId", franPersonId))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("a copy from a link can be shared on, and names its new sharer")
    void reshareACopy() throws Exception {
        long id = routine(ownerToken, ownerPersonId, "Zorp Pass", libraryExerciseId).get("id").asLong();
        String code = shareCode(ownerToken, ownerPersonId, id);
        JsonNode copy = json(add(franToken, code, franPersonId).andExpect(status().isOk())).get("routine");
        assertThat(copy.get("canShare").asBoolean()).isTrue();
        String franCode = shareCode(franToken, franPersonId, copy.get("id").asLong());
        assertThat(json(open(franCode).andExpect(status().isOk())).get("sharedBy").asText()).isEqualTo("Fran");
    }

    // ── what moves a routine's version ──────────────────────────────────────────────────────

    @Test
    @DisplayName("a routine's version moves when its content changes, never on a reorder or a favourite")
    void version() throws Exception {
        JsonNode created = routine(ownerToken, ownerPersonId, "Zorp V", libraryExerciseId);
        long id = created.get("id").asLong();
        routine(ownerToken, ownerPersonId, "Zorp Other", libraryExerciseId);
        assertThat(version(id)).isEqualTo(1);

        mockMvc.perform(put("/api/people/" + ownerPersonId + "/routines/order")
                        .header("Authorization", bearer(ownerToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("routineIds",
                                list(ownerToken, ownerPersonId).stream().map(r -> r.get("id").asLong()).toList().reversed()))))
                .andExpect(status().is2xxSuccessful());
        assertThat(version(id)).isEqualTo(1);

        mockMvc.perform(put("/api/people/" + ownerPersonId + "/routines/" + id)
                        .header("Authorization", bearer(ownerToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Zorp V2",
                                "exercises", List.of(Map.of("exerciseId", libraryExerciseId, "note", "Knees out")),
                                "routineType", "timed"))))
                .andExpect(status().isOk());
        assertThat(version(id)).isEqualTo(2);
    }

    private int version(long routineId) {
        return jdbc.queryForObject("SELECT version FROM routines WHERE id = ?", Integer.class, routineId);
    }

    // ── Explore ─────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("Explore is empty with no Huddle login, shows only the routines switched on, and turns their links on")
    void explore() throws Exception {
        exploreService.setLogin(null);
        assertThat(json(mockMvc.perform(get("/api/gallery").header("Authorization", bearer(franToken))))
                .get("routines")).isEmpty();

        long shown = routine(ownerToken, ownerPersonId, "Zorp Shown", libraryExerciseId).get("id").asLong();
        routine(ownerToken, ownerPersonId, "Zorp Hidden", libraryExerciseId);
        exploreService.setLogin(ownerEmail);
        exploreService.setShown(shown, true);

        JsonNode gallery = json(mockMvc.perform(get("/api/gallery").header("Authorization", bearer(franToken))));
        assertThat(gallery.get("creator").get("name").asText()).isEqualTo("Huddle");
        assertThat(gallery.get("routines")).hasSize(1);
        JsonNode card = gallery.get("routines").get(0);
        assertThat(card.get("name").asText()).isEqualTo("Zorp Shown");
        assertThat(card.get("sharedBy").asText()).isEqualTo("Huddle");
        open(card.get("code").asText()).andExpect(status().isOk());

        // Added from Explore: the copy is marked as Huddle's.
        JsonNode copy = json(add(franToken, card.get("code").asText(), franPersonId).andExpect(status().isOk()))
                .get("routine");
        assertThat(copy.get("sourceName").asText()).isEqualTo("Huddle");

        exploreService.setShown(shown, false);
        assertThat(json(mockMvc.perform(get("/api/gallery").header("Authorization", bearer(franToken))))
                .get("routines")).isEmpty();
        exploreService.setLogin(null);
    }
}
