package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.membership.AccountAccessService;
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

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Tags on a routine (V203, V204), through the real endpoints: what a save writes and leaves alone, what a copy
 * and a link carry, who may rename or delete a tag a routine uses, and that nothing holding one can't be deleted.
 *
 * <p>Nate owns a household with Sam, who has their own login; Fran's is another household.
 */
@AutoConfigureMockMvc
class RoutineTagsTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineTagsTest.class);
        // Unlimited on the local profile; low here so a household can be full.
        registry.add("app.quota.tags-per-account", () -> 20);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AccountAccessService accountAccessService;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String nate;
    private String sam;
    private String fran;
    private long accountId;
    private long natePersonId;
    private long samPersonId;
    private long franPersonId;
    private long exerciseId;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String nateEmail = "tags-nate-" + suffix + "@example.com";
        String samEmail = "tags-sam-" + suffix + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, nateEmail, "Nate");
        nate = registered.get("token").asText();
        accountId = registered.get("account").get("id").asLong();
        natePersonId = registered.get("person").get("id").asLong();
        samPersonId = json(send(HttpMethod.POST, nate, "/api/people", Map.of("name", "Sam"))).get("id").asLong();
        testSupport("/api/auth/test/billing-plan", "email", nateEmail, "plan", "PLUS");
        testSupport("/api/auth/test/early-access", "email", nateEmail, "feature", "family_routines", "enabled", "true");
        testSupport("/api/auth/test/member", "ownerEmail", nateEmail, "personName", "Sam", "memberEmail", samEmail,
                "password", "password123");
        sam = json(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", samEmail, "password", "password123")))))
                .get("token").asText();
        JsonNode other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "tags-fran-" + suffix + "@example.com", "Fran");
        fran = other.get("token").asText();
        franPersonId = other.get("person").get("id").asLong();
        exerciseId = json(send(HttpMethod.GET, nate, "/api/exercises", null)).get(0).get("id").asLong();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private void testSupport(String path, String... params) throws Exception {
        MockHttpServletRequestBuilder call = post(path).header("X-E2E-Test-Key", TEST_KEY);
        for (int i = 0; i < params.length; i += 2) {
            call.param(params[i], params[i + 1]);
        }
        mockMvc.perform(call).andExpect(status().isNoContent());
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

    /** A save as the builder sends it, with only the tag fields given: none is what 2.4 sends. */
    private Map<String, Object> save(String name, Object... more) {
        Map<String, Object> body = new HashMap<>(Map.of("name", name, "exercises", List.of(Map.of("exerciseId", exerciseId))));
        for (int i = 0; i < more.length; i += 2) {
            body.put((String) more[i], more[i + 1]);
        }
        return body;
    }

    private JsonNode create(String token, long personId, Object... more) throws Exception {
        return json(send(HttpMethod.POST, token, "/api/people/" + personId + "/routines", save("Zorp", more))
                .andExpect(status().isOk()));
    }

    private JsonNode update(String token, long personId, long routineId, Object... more) throws Exception {
        return json(send(HttpMethod.PUT, token, "/api/people/" + personId + "/routines/" + routineId, save("Zorp 2", more))
                .andExpect(status().isOk()));
    }

    private JsonNode listed(String token, long personId, long routineId) throws Exception {
        for (JsonNode routine : json(send(HttpMethod.GET, token, "/api/people/" + personId + "/routines", null))) {
            if (routine.get("id").asLong() == routineId) {
                return routine;
            }
        }
        return null;
    }

    private JsonNode copyTo(long personId, long routineId, long targetPersonId) throws Exception {
        return json(send(HttpMethod.POST, nate, "/api/people/" + personId + "/routines/" + routineId + "/copy",
                Map.of("targetPersonIds", List.of(targetPersonId))).andExpect(status().isOk())).get(0);
    }

    private String link(long routineId) throws Exception {
        return json(send(HttpMethod.POST, nate, "/api/people/" + natePersonId + "/routines/" + routineId + "/share", null)
                .andExpect(status().isOk())).get("code").asText();
    }

    private static List<String> tags(JsonNode routine) {
        List<String> names = new ArrayList<>();
        routine.get("tags").forEach(tag -> names.add(tag.asText()));
        return names;
    }

    private List<String> tagList(String token) throws Exception {
        List<String> names = new ArrayList<>();
        json(send(HttpMethod.GET, token, "/api/tags", null)).forEach(tag -> names.add(tag.get("name").asText()));
        return names;
    }

    private long tagId(String name) {
        return jdbc.queryForObject("SELECT id FROM tags WHERE account_id = ? AND name = ?", Long.class, accountId, name);
    }

    private int links() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM routine_tags rt JOIN tags t ON t.id = rt.tag_id WHERE t.account_id = ?",
                Integer.class, accountId);
    }

    private void membersSeeEachOther(boolean on) {
        jdbc.update("UPDATE accounts SET members_see_everyone = ? WHERE id = ?", on, accountId);
        accountAccessService.invalidateAccount(accountId);
    }

    // ── a save ──────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("tags are saved with the routine, replaced as a whole, and join the household's one list")
    void savesTags() throws Exception {
        long id = create(nate, natePersonId, "tags", List.of("Leg day", " Hotel ", "leg DAY", "")).get("id").asLong();
        assertThat(tags(listed(nate, natePersonId, id))).containsExactly("Hotel", "Leg day");
        assertThat(tagList(nate)).contains("Hotel", "Leg day");

        // A name already there in another case is that tag, as on an exercise.
        assertThat(tags(update(nate, natePersonId, id, "tags", List.of("HOTEL", "HIIT"))))
                .containsExactly("HIIT", "Hotel");
        assertThat(tags(update(nate, natePersonId, id, "tags", List.of()))).isEmpty();
        assertThat(tagList(nate)).contains("Leg day");
    }

    @Test
    @DisplayName("the suggested type stays off until it is put back")
    void suggestionOff() throws Exception {
        JsonNode made = create(nate, natePersonId);
        assertThat(made.get("suggestedTagOff").asBoolean()).isFalse();
        long id = made.get("id").asLong();
        assertThat(update(nate, natePersonId, id, "suggestedTagOff", true).get("suggestedTagOff").asBoolean()).isTrue();
        assertThat(update(nate, natePersonId, id).get("suggestedTagOff").asBoolean()).isTrue();
        assertThat(update(nate, natePersonId, id, "suggestedTagOff", false).get("suggestedTagOff").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("a save from an app that doesn't know about tags leaves them alone")
    void olderAppKeepsTags() throws Exception {
        long id = create(nate, natePersonId, "tags", List.of("Leg day", "Core"), "suggestedTagOff", true).get("id").asLong();
        // 2.4's web app: a type, rounds and sections, and nothing about tags. And the oldest shape there is.
        JsonNode saved = update(nate, natePersonId, id, "family", false, "routineType", "standard", "rounds", 1);
        assertThat(saved.get("name").asText()).isEqualTo("Zorp 2");
        assertThat(tags(saved)).containsExactly("Core", "Leg day");
        assertThat(saved.get("suggestedTagOff").asBoolean()).isTrue();
        assertThat(tags(update(nate, natePersonId, id))).containsExactly("Core", "Leg day");
    }

    @Test
    @DisplayName("the 2.4 server's own insert, which doesn't name the new column, still works")
    void olderServerInserts() {
        jdbc.update("INSERT INTO routines (person_id, name, created_at, sort_order) VALUES (?, 'Older', GETDATE(), 0)", natePersonId);
        assertThat(jdbc.queryForObject("SELECT suggested_tag_off FROM routines WHERE person_id = ? AND name = 'Older'",
                Boolean.class, natePersonId)).isFalse();
    }

    @Test
    @DisplayName("more than 50 tags, or a name too long for one, is refused and changes nothing")
    void limits() throws Exception {
        long id = create(nate, natePersonId, "tags", List.of("Hotel")).get("id").asLong();
        String path = "/api/people/" + natePersonId + "/routines/" + id;
        send(HttpMethod.PUT, nate, path, save("Zorp", "tags", IntStream.range(0, 51).mapToObj(i -> "T" + i).toList()))
                .andExpect(status().isBadRequest());
        send(HttpMethod.PUT, nate, path, save("Zorp", "tags", List.of("x".repeat(101)))).andExpect(status().isBadRequest());
        assertThat(tags(listed(nate, natePersonId, id))).containsExactly("Hotel");
    }

    @Test
    @DisplayName("changing only tags is not an update to offer people who added the routine")
    void tagsAreNotAnUpdate() throws Exception {
        long id = create(nate, natePersonId).get("id").asLong();
        String versionSql = "SELECT version FROM routines WHERE id = ?";
        send(HttpMethod.PUT, nate, "/api/people/" + natePersonId + "/routines/" + id, save("Zorp",
                "tags", List.of("Core"), "suggestedTagOff", true,
                "exercises", List.of(Map.of("id", listed(nate, natePersonId, id).get("exercises").get(0).get("id").asLong(),
                        "exerciseId", exerciseId)))).andExpect(status().isOk());
        assertThat(jdbc.queryForObject(versionSql, Integer.class, id)).isEqualTo(1);
    }

    @Test
    @DisplayName("a family routine's tags are the same for everyone, and only who may change it changes them")
    void familyRoutine() throws Exception {
        long id = create(nate, natePersonId, "family", true, "tags", List.of("Leg day")).get("id").asLong();
        assertThat(tags(listed(sam, samPersonId, id))).containsExactly("Leg day");
        send(HttpMethod.PUT, sam, "/api/people/" + samPersonId + "/routines/" + id, save("Zorp", "tags", List.of()))
                .andExpect(status().isForbidden());
        assertThat(tags(listed(nate, natePersonId, id))).containsExactly("Leg day");
    }

    @Test
    @DisplayName("a private client is offered the tags on their own routines and the workout types, and no others")
    void privateClientsList() throws Exception {
        membersSeeEachOther(false);
        create(nate, natePersonId, "tags", List.of("On my own", "HIIT"));
        assertThat(tagList(sam)).containsExactly("HIIT");

        // Written for them by the trainer.
        long theirs = create(nate, samPersonId, "tags", List.of("Leg day")).get("id").asLong();
        assertThat(tags(listed(sam, samPersonId, theirs))).containsExactly("Leg day");
        assertThat(tagList(sam)).containsExactly("HIIT", "Leg day");
        assertThat(tagList(nate)).containsExactly("HIIT", "Leg day", "On my own");

        // Off the routine again: off their list, and still on the trainer's.
        update(nate, samPersonId, theirs, "tags", List.of());
        assertThat(tagList(sam)).containsExactly("HIIT");
        assertThat(tagList(nate)).contains("Leg day");
    }

    // ── copies and links ────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a copy inside a household keeps every tag; a private client's gets only the workout types")
    void copies() throws Exception {
        long id = create(nate, natePersonId, "tags", List.of("Difficult client", "hiit"), "suggestedTagOff", true).get("id").asLong();
        JsonNode shared = copyTo(natePersonId, id, samPersonId);
        assertThat(tags(shared)).containsExactly("Difficult client", "hiit");
        assertThat(shared.get("suggestedTagOff").asBoolean()).isTrue();

        membersSeeEachOther(false);
        assertThat(tags(copyTo(natePersonId, id, samPersonId))).containsExactly("hiit");
        // Their own second copy of their own routine is still theirs.
        assertThat(tags(copyTo(natePersonId, id, natePersonId))).containsExactly("Difficult client", "hiit");
    }

    @Test
    @DisplayName("a link carries only Huddle's workout types and what one is suggested from, and so does a copy added from it")
    void linkAndAdd() throws Exception {
        long id = create(nate, natePersonId, "tags", List.of("Nate's own words", "mobility", "HIIT"), "suggestedTagOff", true)
                .get("id").asLong();
        String code = link(id);
        String page = mockMvc.perform(request(HttpMethod.GET, "/api/shared/" + code)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(page).doesNotContain("own words");
        JsonNode shared = objectMapper.readTree(page);
        assertThat(tags(shared)).containsExactly("HIIT", "Mobility");
        assertThat(shared.get("suggestedTagOff").asBoolean()).isTrue();
        JsonNode exercise = json(send(HttpMethod.GET, nate, "/api/exercises", null)).get(0);
        JsonNode step = shared.get("exercises").get(0);
        assertThat(step.get("primaryMuscles")).isEqualTo(exercise.get("primaryMuscles"));
        assertThat(step.get("countsTowardMuscles")).isEqualTo(exercise.get("countsTowardMuscles"));
        assertThat(step.get("distanceStyle")).isEqualTo(exercise.get("distanceStyle"));
        assertThat(step.get("loadType")).isEqualTo(exercise.get("loadType"));

        JsonNode copy = json(send(HttpMethod.POST, fran, "/api/shared/" + code + "/add", Map.of("personId", franPersonId))
                .andExpect(status().isOk())).get("routine");
        assertThat(tags(copy)).containsExactly("HIIT", "Mobility");
        assertThat(copy.get("suggestedTagOff").asBoolean()).isTrue();
        assertThat(tagList(fran)).containsExactlyInAnyOrder("HIIT", "Mobility");
    }

    @Test
    @DisplayName("a household with no room for another tag still gets the routine from a link, without the tag")
    void addWithNoRoomForTags() throws Exception {
        String code = link(create(nate, natePersonId, "tags", List.of("HIIT")).get("id").asLong());
        Long franAccount = jdbc.queryForObject("SELECT account_id FROM people WHERE id = ?", Long.class, franPersonId);
        jdbc.update("INSERT INTO tags (account_id, name, created_at) SELECT TOP (20) ?, "
                + "CONCAT('t', object_id), GETDATE() FROM sys.all_objects", franAccount);
        JsonNode copy = json(send(HttpMethod.POST, fran, "/api/shared/" + code + "/add", Map.of("personId", franPersonId))
                .andExpect(status().isOk())).get("routine");
        assertThat(tags(copy)).isEmpty();
    }

    @Test
    @DisplayName("Huddle's workout types are the same list here and in the app")
    void sameWorkoutTypesAsTheApp() throws Exception {
        String app = Files.readString(Path.of("../frontend/src/utils/workoutType.js"));
        String list = app.substring(app.indexOf("export const WORKOUT_TYPES"));
        list = list.substring(0, list.indexOf("];"));
        List<String> names = new ArrayList<>();
        Matcher name = Pattern.compile("name: '([^']+)'").matcher(list);
        while (name.find()) {
            names.add(name.group(1));
        }
        assertThat(names).isEqualTo(RoutineTags.WORKOUT_TYPES);
    }

    // ── who may rename, delete and see a tag a routine uses ───────────────────────────────────

    @Test
    @DisplayName("a tag of your own on your own routine is yours to rename and delete; on somebody else's it isn't")
    void tagOnAnothersRoutine() throws Exception {
        long samRoutine = create(sam, samPersonId, "tags", List.of("Sam's")).get("id").asLong();
        send(HttpMethod.PUT, sam, "/api/tags/" + tagId("Sam's"), Map.of("name", "Sam's own")).andExpect(status().isOk());
        assertThat(tags(listed(sam, samPersonId, samRoutine))).containsExactly("Sam's own");

        long id = create(nate, natePersonId, "tags", List.of("Sam's own")).get("id").asLong();
        String path = "/api/tags/" + tagId("Sam's own");
        send(HttpMethod.PUT, sam, path, Map.of("name", "Else")).andExpect(status().isConflict());
        send(HttpMethod.DELETE, sam, path, null).andExpect(status().isConflict());

        update(nate, natePersonId, id, "tags", List.of());
        send(HttpMethod.DELETE, sam, path, null).andExpect(status().isNoContent());
        assertThat(tags(listed(sam, samPersonId, samRoutine))).isEmpty();
    }

    @Test
    @DisplayName("a member's tag on their own family routine is everyone's: only the owner deletes it")
    void tagOnAFamilyRoutine() throws Exception {
        create(sam, samPersonId, "family", true, "tags", List.of("Sam's"));
        String path = "/api/tags/" + tagId("Sam's");
        send(HttpMethod.DELETE, sam, path, null).andExpect(status().isConflict());
        send(HttpMethod.DELETE, nate, path, null).andExpect(status().isNoContent());
        assertThat(links()).isZero();
    }

    @Test
    @DisplayName("a private client sees a tag on their own routine whoever made it, and never one on another client's")
    void privateClientsSee() throws Exception {
        long lily = json(send(HttpMethod.POST, nate, "/api/people", Map.of("name", "Lily"))).get("id").asLong();
        String lilyEmail = "tags-lily-" + UUID.randomUUID() + "@example.com";
        String nateEmail = json(send(HttpMethod.GET, nate, "/api/auth/me", null)).get("user").get("email").asText();
        testSupport("/api/auth/test/member", "ownerEmail", nateEmail, "personName", "Lily", "memberEmail", lilyEmail,
                "password", "password123");
        String lilyToken = json(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", lilyEmail, "password", "password123")))))
                .get("token").asText();
        membersSeeEachOther(false);
        create(lilyToken, lily, "tags", List.of("Lily knee", "Shared word"));
        assertThat(tagList(sam)).doesNotContain("Lily knee", "Shared word");
        create(sam, samPersonId, "tags", List.of("Shared word"));
        assertThat(tagList(sam)).contains("Shared word").doesNotContain("Lily knee");
    }

    // ── deleting what holds one ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a tagged routine, a person with one, and a household with them can all be deleted")
    void deletes() throws Exception {
        long id = create(nate, natePersonId, "tags", List.of("Core", "Leg day")).get("id").asLong();
        send(HttpMethod.DELETE, nate, "/api/people/" + natePersonId + "/routines/" + id, null).andExpect(status().is2xxSuccessful());
        assertThat(links()).isZero();

        long lily = json(send(HttpMethod.POST, nate, "/api/people", Map.of("name", "Lily"))).get("id").asLong();
        create(nate, lily, "tags", List.of("Core"));
        create(nate, lily, "family", true, "tags", List.of("Core"));
        assertThat(links()).isEqualTo(2);
        send(HttpMethod.DELETE, nate, "/api/people/" + lily, null).andExpect(status().is2xxSuccessful());
        // Hers goes; the family routine belongs to the household and keeps its tag.
        assertThat(links()).isEqualTo(1);

        create(sam, samPersonId, "tags", List.of("Sam's", "Core"));
        send(HttpMethod.DELETE, nate, "/api/account", Map.of("confirmationText", "DELETE", "password", "password123"))
                .andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM tags WHERE account_id = ?", Integer.class, accountId)).isZero();
    }
}
