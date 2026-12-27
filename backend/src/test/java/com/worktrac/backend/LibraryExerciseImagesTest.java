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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Drawn thumbnails on library exercises (V110/V111). V111 itself throws on a misspelt exercise name,
// so a typo there fails every backend test; these pin what the catalogue sends, that the library is
// fully drawn, and that every key the database names is a file the app actually ships.
@AutoConfigureMockMvc
class LibraryExerciseImagesTest extends AbstractIntegrationTest {

    // The app's bundle, relative to backend/ (where Maven runs the tests, locally and in CI).
    private static final Path IMAGE_DIR = Path.of("..", "frontend", "public", "exercise-images");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, LibraryExerciseImagesTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;

    @BeforeEach
    void setUp() throws Exception {
        String email = "images-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registerJson = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registerJson.get("token").asText();
    }

    private JsonNode catalogRow(String name) throws Exception {
        String body = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (JsonNode row : objectMapper.readTree(body)) {
            if (row.get("name").asText().equals(name)) {
                return row;
            }
        }
        throw new AssertionError("no catalogue row named " + name);
    }

    @Test
    void aLibraryExerciseCarriesItsImageKey() throws Exception {
        assertEquals("barbell-bench-press", catalogRow("Barbell Bench Press").get("imageKey").asText());
        // An apostrophe in the name: the key drops it like any other non a-z0-9 run.
        assertEquals("farmer-s-carry", catalogRow("Farmer's Carry").get("imageKey").asText());
    }

    @Test
    void aHouseholdsOwnExerciseCarriesNoImage() throws Exception {
        String body = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Zorp Press\",\"trackingType\":\"strength\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertTrue(objectMapper.readTree(body).get("imageKey").isNull());
        assertTrue(catalogRow("Zorp Press").get("imageKey").isNull());
    }

    // Every library exercise is drawn, so a library exercise added by a later migration must come
    // with its image in the same change (like its muscles: LibraryExerciseMusclesTest).
    @Test
    void everyLibraryExerciseHasAnImage() {
        List<String> undrawn = jdbcTemplate.queryForList("""
                SELECT e.name FROM exercises e
                WHERE e.account_id IS NULL
                  AND NOT EXISTS (SELECT 1 FROM exercise_images i WHERE i.exercise_id = e.id)
                ORDER BY e.name
                """, String.class);
        assertTrue(undrawn.isEmpty(), "library exercises with no image: " + undrawn);
        Integer drawn = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM exercise_images", Integer.class);
        // 213 from V111 (Nov 29, 2026), 103 from V118 (Nov 30, 2026), 144 from V131 (Dec 4, 2026), and
        // 34 from V162, 49 from V167 and 173 from V172 (all Dec 23, 2026), and
        // 34 from V193 and 38 from V213 (both Dec 27, 2026).
        assertEquals(788, drawn);
    }

    // A key with no file draws the placeholder in the app; a file with no key ships bytes in every
    // App Store build for nothing. Both directions, against the real bundle.
    @Test
    void everyKeyIsAShippedFileAndEveryFileIsAKey() throws IOException {
        Set<String> keys = new TreeSet<>(jdbcTemplate.queryForList(
                "SELECT DISTINCT image_key FROM exercise_images", String.class));
        Set<String> files;
        try (Stream<Path> listing = Files.list(IMAGE_DIR)) {
            files = listing.map(p -> p.getFileName().toString())
                    .filter(f -> f.endsWith(".webp"))
                    .map(f -> f.substring(0, f.length() - ".webp".length()))
                    .collect(Collectors.toCollection(TreeSet::new));
        }
        Set<String> missing = new TreeSet<>(keys);
        missing.removeAll(files);
        Set<String> orphans = new TreeSet<>(files);
        orphans.removeAll(keys);
        assertTrue(missing.isEmpty(), "image keys with no file in " + IMAGE_DIR + ": " + missing);
        assertTrue(orphans.isEmpty(), "files in " + IMAGE_DIR + " no exercise uses: " + orphans);
    }
}
