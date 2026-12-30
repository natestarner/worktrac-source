package com.worktrac.backend.cover;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.worktrac.backend.explore.ExploreService;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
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
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * A creator's cover photos, through the real endpoints. Decided by Nate, December 28: each photo is framed once,
 * and kept so that a place could later have a framing of its own with no new upload or database change; a copy
 * keeps the photo, and a new one arrives with "Update my copy".
 */
@AutoConfigureMockMvc
class CoverTest extends AbstractIntegrationTest {

    @TempDir
    static Path folder;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registerDatasource(registry, CoverTest.class);
        registry.add("app.photos.folder", folder::toString);
        registry.add("app.photos.folder-url", () -> "/photos");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ExploreService exploreService;

    @Autowired
    private CreatorPhotoRepository photos;

    @Autowired
    private UnusedPhotos unusedPhotos;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String huddle;
    private String fran;
    private long huddleId;
    private long franId;
    private long press;
    private JsonNode legs;
    private JsonNode program;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String huddleEmail = "cover-huddle-" + suffix + "@example.com";
        String franEmail = "cover-fran-" + suffix + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, huddleEmail, "Hal");
        huddle = registered.get("token").asText();
        huddleId = registered.get("person").get("id").asLong();
        JsonNode other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, franEmail, "Fran");
        fran = other.get("token").asText();
        franId = other.get("person").get("id").asLong();
        press = id(ok(send(HttpMethod.POST, huddle, "/api/exercises",
                Map.of("name", "Zorp Press", "idempotencyKey", UUID.randomUUID().toString()))));
        legs = routine("Legs");
        program = ok(send(HttpMethod.POST, huddle, "/api/people/" + huddleId + "/programs", Map.of("name", "Strong at Home",
                "timesAround", 1, "workouts", List.of(Map.of("week", 1, "routineId", id(legs))))));
        exploreService.setLogin(huddleEmail);
    }

    @AfterEach
    void noHuddleLogin() {
        exploreService.setLogin(null);
    }

    // ── Adding one ──────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("the photo is kept whole, in two sizes, with its framing beside it and nothing else from the file")
    void keepsTheWholePhoto() throws Exception {
        addCover(routinePath(legs), jpeg(2400, 1800, Color.RED), 0.25, 0.75, 1.5);

        JsonNode cover = mine().get("cover");
        assertThat(cover.get("width").asInt()).isEqualTo(2000);
        assertThat(cover.get("height").asInt()).isEqualTo(1500);
        assertFraming(cover, "ALL", 0.25, 0.75, 1.5);
        assertThat(cover.get("framings")).hasSize(1);
        BufferedImage large = file(cover, "large");
        BufferedImage small = file(cover, "small");
        // The local stand-in for Azure's address gives it to anybody, signed in or not.
        String name = cover.get("large").asText().replace("/photos/", "");
        mockMvc.perform(request(HttpMethod.GET, "/api/dev/photos/" + name)).andExpect(status().isOk());
        assertThat(List.of(large.getWidth(), large.getHeight())).containsExactly(2000, 1500);
        assertThat(List.of(small.getWidth(), small.getHeight())).containsExactly(600, 450);
    }

    @Test
    @DisplayName("a place can have a framing of its own later with no new upload or column, and a new ALL leaves it alone")
    void roomForMorePlaces() throws Exception {
        addCover(routinePath(legs), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1);
        UUID photo = photoOf(mine());
        jdbc.update("INSERT INTO creator_photo_framings (photo_id, place, focus_x, focus_y, zoom) VALUES (?, 'CARD', 0.1, 0.2, 2)", photo);
        assertFraming(mine().get("cover"), "CARD", 0.1, 0.2, 2);

        send(HttpMethod.PUT, huddle, routinePath(legs), framing(0.9, 0.9, 1.2)).andExpect(status().isNoContent());

        assertFraming(mine().get("cover"), "ALL", 0.9, 0.9, 1.2);
        assertFraming(mine().get("cover"), "CARD", 0.1, 0.2, 2);
    }

    @Test
    @DisplayName("only the creator, and only on their own: anyone else is refused and isn't offered it")
    void onlyTheCreator() throws Exception {
        JsonNode frans = ok(send(HttpMethod.POST, fran, "/api/people/" + franId + "/routines", steps("Mine", id(ok(send(HttpMethod.GET, fran, "/api/exercises", null)).get(0)))));
        assertThat(frans.get("canAddCover").asBoolean()).isFalse();
        assertThat(mine().get("canAddCover").asBoolean()).isTrue();

        upload(fran, "/api/people/" + franId + "/routines/" + id(frans) + "/cover", jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1)
                .andExpect(status().isForbidden());
        upload(fran, routinePath(legs), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1).andExpect(status().isNotFound());
        upload(fran, programPath(), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1).andExpect(status().isNotFound());
        send(HttpMethod.PUT, fran, routinePath(legs), framing(0.5, 0.5, 1)).andExpect(status().isNotFound());
        send(HttpMethod.DELETE, fran, routinePath(legs), null).andExpect(status().isNotFound());
        assertThat(mine().get("cover").isNull()).isTrue();
    }

    @Test
    @DisplayName("something that isn't a photo, one too small, too large, or not a JPEG is turned away in words")
    void turnedAway() throws Exception {
        long before = photos.count();
        byte[] pretending = "\u00FF\u00D8\u00FF<script>".getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
        for (byte[] bad : List.of("hello".getBytes(), pretending, jpeg(1199, 1000, Color.RED), jpeg(1600, 799, Color.RED),
                jpeg(3001, 1000, Color.RED))) {
            assertThat(upload(huddle, routinePath(legs), bad, 0.5, 0.5, 1).andExpect(status().isBadRequest())
                    .andReturn().getResponse().getContentAsString()).contains("photo");
        }
        mockMvc.perform(post(routinePath(legs)).queryParam("x", "0.5").queryParam("y", "0.5").queryParam("zoom", "1")
                .header("Authorization", "Bearer " + huddle).contentType(MediaType.IMAGE_PNG).content(new byte[] {1}))
                .andExpect(status().isUnsupportedMediaType());
        send(HttpMethod.PUT, huddle, routinePath(legs), framing(0.5, 0.5, 1)).andExpect(status().isNotFound());
        assertThat(photos.count()).isEqualTo(before);
    }

    // ── Explore and links ───────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("Explore and the link show it at once, a program its own and each routine's own, and Remove takes it away")
    void exploreAndLinks() throws Exception {
        addCover(routinePath(legs), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1);
        exploreService.setShown(id(legs), true);
        exploreService.setProgramShown(id(program), true);
        assertThat(gallery().get("programs").get(0).get("cover").isNull()).isTrue();
        addCover(programPath(), jpeg(1600, 1000, Color.BLUE), 0.5, 0.5, 2);
        // The program has its own Legs (Nate, 2026-12-30), so its photo is put there.
        addCover(insidePath(), jpeg(1600, 1000, Color.GREEN), 0.5, 0.5, 1);

        JsonNode shown = gallery();
        assertThat(shown.get("routines").get(0).get("cover")).isEqualTo(mine().get("cover"));
        assertFraming(shown.get("programs").get(0).get("cover"), "ALL", 0.5, 0.5, 2);
        JsonNode link = ok(send(HttpMethod.GET, fran, "/api/shared/" + shown.get("routines").get(0).get("code").asText(), null));
        assertThat(link.get("cover")).isEqualTo(mine().get("cover"));
        JsonNode programLink = ok(send(HttpMethod.GET, fran, "/api/shared-programs/" + shown.get("programs").get(0).get("code").asText(), null));
        assertThat(programLink.get("cover")).isEqualTo(shown.get("programs").get(0).get("cover"));
        assertThat(programLink.get("routines").get(0).get("cover")).isEqualTo(inside().get("cover")).isNotEqualTo(mine().get("cover"));

        send(HttpMethod.DELETE, huddle, routinePath(legs), null).andExpect(status().isNoContent());
        assertThat(gallery().get("routines").get(0).get("cover").isNull()).isTrue();
    }

    // ── A copy ──────────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a copy keeps the photo; a new one is offered once and taken, and taking it off is offered to nobody")
    void copyAndUpdate() throws Exception {
        addCover(routinePath(legs), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1);
        JsonNode copy = addRoutine(shareCode());
        assertThat(copy.get("cover")).isEqualTo(mine().get("cover"));
        assertThat(copy.get("canAddCover").asBoolean()).isFalse();
        assertThat(copy.get("updateAvailable").asBoolean()).isFalse();
        // A copy's photo is Fran's to look at, not to put in Explore.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_gallery WHERE shown = 1 AND routine_id IN (?, ?)",
                Integer.class, id(copy), id(legs))).isZero();

        send(HttpMethod.PUT, huddle, routinePath(legs), framing(0.2, 0.3, 1.4)).andExpect(status().isNoContent());
        JsonNode offered = routineOf(fran, franId, id(copy));
        assertThat(offered.get("updateAvailable").asBoolean()).isTrue();
        assertThat(offered.get("cover")).isEqualTo(copy.get("cover"));
        JsonNode changes = ok(send(HttpMethod.GET, fran, updatePath(copy), null));
        assertThat(changes.get("routine")).singleElement().satisfies(detail -> assertThat(detail.get("field").asText()).isEqualTo("cover"));
        ok(send(HttpMethod.POST, fran, updatePath(copy), Map.of("version", changes.get("version").asInt())));
        assertThat(routineOf(fran, franId, id(copy)).get("cover")).isEqualTo(mine().get("cover"));

        send(HttpMethod.DELETE, huddle, routinePath(legs), null).andExpect(status().isNoContent());
        JsonNode after = routineOf(fran, franId, id(copy));
        assertThat(after.get("updateAvailable").asBoolean()).isFalse();
        assertFraming(after.get("cover"), "ALL", 0.2, 0.3, 1.4);
    }

    @Test
    @DisplayName("a program's own copy of a routine starts with the photo the routine has")
    void takenIntoAProgram() throws Exception {
        addCover(routinePath(legs), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1);
        program = ok(send(HttpMethod.POST, huddle, "/api/people/" + huddleId + "/programs", Map.of("name", "With a photo",
                "timesAround", 1, "workouts", List.of(Map.of("week", 1, "routineId", id(legs))))));
        assertThat(inside().get("id")).isNotEqualTo(legs.get("id"));
        assertThat(inside().get("cover")).isEqualTo(mine().get("cover"));
        assertThat(inside().get("canAddCover").asBoolean()).isTrue();
    }

    @Test
    @DisplayName("a program brings its own photo and its routines' own, and updates carry both")
    void programCopyAndUpdate() throws Exception {
        addCover(insidePath(), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1);
        addCover(programPath(), jpeg(1600, 1000, Color.BLUE), 0.5, 0.5, 1);
        String code = ok(send(HttpMethod.POST, huddle, "/api/people/" + huddleId + "/programs/" + id(program) + "/share", null)).get("code").asText();
        JsonNode copy = ok(send(HttpMethod.POST, fran, "/api/shared-programs/" + code + "/add", Map.of("personId", franId))).get("program");
        long legsCopy = copy.get("workouts").get(0).get("routineId").asLong();
        assertThat(copy.get("cover")).isEqualTo(programOf(huddle, huddleId, id(program)).get("cover"));
        assertThat(inPrograms(legsCopy).get("cover")).isEqualTo(inside().get("cover"));

        send(HttpMethod.PUT, huddle, programPath(), framing(0.1, 0.1, 2)).andExpect(status().isNoContent());
        addCover(insidePath(), jpeg(1800, 1200, Color.GREEN), 0.5, 0.5, 1);
        assertThat(programOf(fran, franId, id(copy)).get("updateAvailable").asBoolean()).isTrue();
        String update = "/api/people/" + franId + "/programs/" + id(copy) + "/update";
        JsonNode changes = ok(send(HttpMethod.GET, fran, update, null));
        assertThat(changes.get("coverChanged").asBoolean()).isTrue();
        assertThat(changes.toString()).contains("\"cover\":true");
        ok(send(HttpMethod.POST, fran, update, Map.of("version", changes.get("version").asInt())));

        assertThat(programOf(fran, franId, id(copy)).get("cover")).isEqualTo(programOf(huddle, huddleId, id(program)).get("cover"));
        assertThat(inPrograms(programOf(fran, franId, id(copy)).get("workouts").get(0).get("routineId").asLong()).get("cover"))
                .isEqualTo(inside().get("cover"));
        assertThat(programOf(fran, franId, id(copy)).get("updateAvailable").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("a copy keeps its photo when the original is deleted, and a link of that copy gives out no photo")
    void copyOnItsOwn() throws Exception {
        addCover(routinePath(legs), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1);
        JsonNode copy = addRoutine(shareCode());
        send(HttpMethod.DELETE, huddle, "/api/people/" + huddleId + "/programs/" + id(program), null).andExpect(status().is2xxSuccessful());
        send(HttpMethod.DELETE, huddle, "/api/people/" + huddleId + "/routines/" + id(legs), null).andExpect(status().is2xxSuccessful());

        assertThat(routineOf(fran, franId, id(copy)).get("cover")).isEqualTo(copy.get("cover"));
        assertThat(file(copy.get("cover"), "large")).isNotNull();
        String code = ok(send(HttpMethod.POST, fran, "/api/people/" + franId + "/routines/" + id(copy) + "/share", null)).get("code").asText();
        assertThat(ok(send(HttpMethod.GET, huddle, "/api/shared/" + code, null)).get("cover").isNull()).isTrue();
    }

    // ── Clearing up ─────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a photo is deleted a day after the last routine showing it moves on, and never before")
    void clearsUp() throws Exception {
        addCover(routinePath(legs), jpeg(1600, 1000, Color.RED), 0.5, 0.5, 1);
        UUID first = photoOf(mine());
        JsonNode copy = addRoutine(shareCode());
        addCover(routinePath(legs), jpeg(1600, 1000, Color.BLUE), 0.5, 0.5, 1);
        jdbc.update("UPDATE creator_photos SET uploaded_at = DATEADD(day, -2, uploaded_at)");
        unusedPhotos.delete();
        assertThat(folder.resolve(first + ".jpg")).exists();

        int version = ok(send(HttpMethod.GET, fran, updatePath(copy), null)).get("version").asInt();
        ok(send(HttpMethod.POST, fran, updatePath(copy), Map.of("version", version)));
        unusedPhotos.delete();
        assertThat(photos.existsById(first)).isFalse();
        assertThat(folder.resolve(first + ".jpg")).doesNotExist();
        assertThat(folder.resolve(first + "-600.jpg")).doesNotExist();
        assertThat(file(mine().get("cover"), "large")).isNotNull();

        UUID second = photoOf(mine());
        jdbc.update("UPDATE creator_photos SET uploaded_at = SYSUTCDATETIME() WHERE id = ?", second);
        send(HttpMethod.DELETE, huddle, routinePath(legs), null).andExpect(status().isNoContent());
        jdbc.update("UPDATE routine_gallery SET cover_photo_id = NULL");
        unusedPhotos.delete();
        assertThat(photos.existsById(second)).isTrue();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private void addCover(String path, byte[] jpeg, double x, double y, double zoom) throws Exception {
        upload(huddle, path, jpeg, x, y, zoom).andExpect(status().isNoContent());
    }

    private ResultActions upload(String token, String path, byte[] jpeg, double x, double y, double zoom) throws Exception {
        return mockMvc.perform(post(path).queryParam("x", "" + x).queryParam("y", "" + y).queryParam("zoom", "" + zoom)
                .header("Authorization", "Bearer " + token).contentType(MediaType.IMAGE_JPEG).content(jpeg));
    }

    private static Map<String, Object> framing(double x, double y, double zoom) {
        return Map.of("x", x, "y", y, "zoom", zoom);
    }

    private static byte[] jpeg(int width, int height, Color color) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        g.setColor(color);
        g.fillRect(0, 0, width, height);
        g.dispose();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "jpg", out);
        return out.toByteArray();
    }

    private static BufferedImage file(JsonNode cover, String size) throws IOException {
        String url = cover.get(size).asText();
        assertThat(url).startsWith("/photos/");
        return ImageIO.read(new ByteArrayInputStream(Files.readAllBytes(folder.resolve(url.substring("/photos/".length())))));
    }

    private static UUID photoOf(JsonNode covered) {
        return UUID.fromString(covered.get("cover").get("large").asText().substring("/photos/".length()).replace(".jpg", ""));
    }

    private static void assertFraming(JsonNode cover, String place, double x, double y, double zoom) {
        JsonNode framing = cover.get("framings").get(place);
        assertThat(framing.get("x").asDouble()).isCloseTo(x, within(1e-9));
        assertThat(framing.get("y").asDouble()).isCloseTo(y, within(1e-9));
        assertThat(framing.get("zoom").asDouble()).isCloseTo(zoom, within(1e-9));
    }

    private String shareCode() throws Exception {
        return ok(send(HttpMethod.POST, huddle, "/api/people/" + huddleId + "/routines/" + id(legs) + "/share", null)).get("code").asText();
    }

    private JsonNode addRoutine(String code) throws Exception {
        return ok(send(HttpMethod.POST, fran, "/api/shared/" + code + "/add", Map.of("personId", franId))).get("routine");
    }

    /** The program's own Legs: made from the one on the Routines tab when the program was saved. */
    private JsonNode inside() throws Exception {
        long own = program.get("workouts").get(0).get("routineId").asLong();
        return byId(ok(send(HttpMethod.GET, huddle, "/api/people/" + huddleId + "/routines?programs=true", null)), own);
    }

    private String insidePath() throws Exception {
        return routinePath(inside());
    }

    private JsonNode mine() throws Exception {
        return routineOf(huddle, huddleId, id(legs));
    }

    private JsonNode gallery() throws Exception {
        return ok(send(HttpMethod.GET, fran, "/api/gallery", null));
    }

    private JsonNode routineOf(String token, long personId, long routineId) throws Exception {
        return byId(ok(send(HttpMethod.GET, token, "/api/people/" + personId + "/routines", null)), routineId);
    }

    private JsonNode inPrograms(long routineId) throws Exception {
        return byId(ok(send(HttpMethod.GET, fran, "/api/people/" + franId + "/routines?programs=true", null)), routineId);
    }

    private JsonNode programOf(String token, long personId, long programId) throws Exception {
        return byId(ok(send(HttpMethod.GET, token, "/api/people/" + personId + "/programs", null)), programId);
    }

    private static JsonNode byId(JsonNode list, long id) {
        return StreamSupport.stream(list.spliterator(), false).filter(node -> id(node) == id).findFirst().orElseThrow();
    }

    private JsonNode routine(String name) throws Exception {
        return ok(send(HttpMethod.POST, huddle, "/api/people/" + huddleId + "/routines", steps(name, press)));
    }

    private Map<String, Object> steps(String name, long exerciseId) {
        Map<String, Object> out = new HashMap<>(Map.of("name", name));
        out.put("exercises", List.of(Map.of("exerciseId", exerciseId)));
        return out;
    }

    private String routinePath(JsonNode routine) {
        return "/api/people/" + huddleId + "/routines/" + id(routine) + "/cover";
    }

    private String programPath() {
        return "/api/people/" + huddleId + "/programs/" + id(program) + "/cover";
    }

    private String updatePath(JsonNode copy) {
        return "/api/people/" + franId + "/routines/" + id(copy) + "/update";
    }

    private static long id(JsonNode node) {
        return node.get("id").asLong();
    }

    private JsonNode ok(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private ResultActions send(HttpMethod method, String token, String path, Object body) throws Exception {
        MockHttpServletRequestBuilder call = request(method, path).header("Authorization", "Bearer " + token);
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(call);
    }
}
