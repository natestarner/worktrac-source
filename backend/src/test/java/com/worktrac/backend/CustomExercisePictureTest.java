package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// The picture of a household's OWN exercise: chosen when it is created (a durable offline write) and
// changed later (an online-only write). Who may change it is pinned in MemberPermissionsTest, and that
// it travels with a shared routine in RoutineShareTest.
@AutoConfigureMockMvc
class CustomExercisePictureTest extends AbstractIntegrationTest {

    private static final Path SHARED_ICONS = Path.of("..", "shared", "exercise-pictures", "icons.json");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, CustomExercisePictureTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;

    @BeforeEach
    void setUp() throws Exception {
        token = register("Nate");
    }

    private String register(String name) throws Exception {
        String email = "custom-picture-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        return RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, name)
                .get("token").asText();
    }

    private JsonNode create(String name, String key, String idempotencyKey) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("idempotencyKey", idempotencyKey);
        body.put("imageKey", key);
        return objectMapper.readTree(mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private String pictureAfterCreate(String name, String key) throws Exception {
        return text(create(name, key, UUID.randomUUID().toString()));
    }

    private static String text(JsonNode row) {
        return row.get("imageKey").isNull() ? null : row.get("imageKey").asText();
    }

    private JsonNode catalogRow(long id) throws Exception {
        for (JsonNode row : objectMapper.readTree(mockMvc.perform(get("/api/exercises")
                .header("Authorization", "Bearer " + token)).andReturn().getResponse().getContentAsString())) {
            if (row.get("id").asLong() == id) {
                return row;
            }
        }
        throw new AssertionError("no catalogue row " + id);
    }

    private org.springframework.test.web.servlet.ResultActions change(long id, String key) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("imageKey", key);
        return mockMvc.perform(put("/api/exercises/" + id + "/picture")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    @Test
    void theIconsAreTheSharedList() throws Exception {
        TreeSet<String> expected = new TreeSet<>();
        objectMapper.readTree(Files.readString(SHARED_ICONS)).get("icons").forEach(i -> expected.add(i.get("key").asText()));
        assertTrue(expected.size() > 5, "the shared icon list is empty or unreadable");
        for (String key : expected) {
            assertEquals(key, pictureAfterCreate("Zorp " + key, key));
        }
        assertEquals(expected, new TreeSet<>(com.worktrac.backend.exercise.ExercisePictures.iconKeys()));
    }

    @Test
    void aCreateKeepsTheDrawingChosenAndTheCatalogueSendsIt() throws Exception {
        JsonNode created = create("Strict form barbell squat", "barbell-back-squat", UUID.randomUUID().toString());
        assertEquals("barbell-back-squat", text(created));
        assertEquals("barbell-back-squat", text(catalogRow(created.get("id").asLong())));
    }

    // The load-bearing case: a create is replayed from the outbox, possibly by a newer app than this
    // server, and any refusal would discard it with every set behind its temp id. The trailing space is
    // its own case: SQL Server's = ignores it, and the column's CHECK does not.
    @Test
    void aCreateIgnoresAPictureItDoesNotKnow() throws Exception {
        assertNull(pictureAfterCreate("Zorp A", "icon-from-the-future"));
        assertNull(pictureAfterCreate("Zorp B", "barbell-back-squat "));
        assertNull(pictureAfterCreate("Zorp C", "Barbell-Back-Squat"));
        assertNull(pictureAfterCreate("Zorp D", "https://example.com/a.webp"));
        assertNull(pictureAfterCreate("Zorp E", ""));
        assertNull(pictureAfterCreate("Zorp F", "x".repeat(5000)));
    }

    @Test
    void aCreateThatResolvesToAnExistingRowLeavesItsPictureAlone() throws Exception {
        String key = UUID.randomUUID().toString();
        create("Zorp Curl", "hammer-curl", key);
        assertEquals("hammer-curl", text(create("Zorp Curl", "air-squat", key)));
        // A library exercise's name resolves to the library's row, whose drawing is the app's.
        assertEquals("hammer-curl", pictureAfterCreate("Hammer Curl", "air-squat"));
    }

    @Test
    void thePictureCanBeAddedChangedAndTakenOffLater() throws Exception {
        long id = create("Zorp Squat", null, UUID.randomUUID().toString()).get("id").asLong();
        for (String key : new String[] {"air-squat", "icon-kettlebell"}) {
            JsonNode updated = objectMapper.readTree(change(id, key).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString());
            assertEquals(key, text(updated));
            assertEquals(key, text(catalogRow(id)));
        }
        change(id, "no-such-picture").andExpect(status().isBadRequest());
        assertEquals("icon-kettlebell", text(catalogRow(id)));
        change(id, null).andExpect(status().isOk());
        assertNull(text(catalogRow(id)));
    }

    @Test
    void aLibraryExerciseAndAnotherHouseholdsAreOutOfReach() throws Exception {
        long library = create("Hammer Curl", null, UUID.randomUUID().toString()).get("id").asLong();
        change(library, "air-squat").andExpect(status().isForbidden());
        long nates = create("Zorp Squat", "air-squat", UUID.randomUUID().toString()).get("id").asLong();
        token = register("Fran");
        change(nates, "icon-timer").andExpect(status().isNotFound());
    }
}
