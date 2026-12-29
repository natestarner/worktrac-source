package com.worktrac.backend.exercise;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.exercise.VideoAvailabilityProbe.Availability;
import com.worktrac.backend.exercise.VideoAvailabilityProbe.Details;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import java.time.Instant;
import java.util.Collections;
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

/** A YouTube link on a household's own exercise: who may add one, what is kept of it, and when nobody sees it. */
@AutoConfigureMockMvc
class OwnExerciseVideoTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";
    private static final String VIDEO = "aqz-KE-bpKQ";
    private static final String LINK = "https://youtu.be/" + VIDEO + "?si=tracking&t=12";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, OwnExerciseVideoTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ExerciseVideoChecker checker;

    @Autowired
    private TurnedOffVideoRepository turnedOff;

    @MockitoBean
    private EmailService emailService;

    // Never the real YouTube from a test.
    @MockitoBean
    private VideoAvailabilityProbe probe;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String owner;
    private String member;
    private long press;

    @BeforeEach
    void setUp() throws Exception {
        jdbc.update("DELETE FROM exercise_videos");
        jdbc.update("DELETE FROM turned_off_videos");
        when(probe.lookUp(anyString())).thenReturn(new Details(Availability.AVAILABLE, "Jess Moreno", false));
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String ownerEmail = "video-owner-" + suffix + "@example.com";
        String memberEmail = "video-member-" + suffix + "@example.com";
        owner = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate")
                .get("token").asText();
        ok(send(HttpMethod.POST, owner, "/api/people", Map.of("name", "Sam")));
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                .param("email", ownerEmail).param("plan", "PLUS")).andExpect(status().isNoContent());
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                        .param("ownerEmail", ownerEmail).param("personName", "Sam")
                        .param("memberEmail", memberEmail).param("password", "password123"))
                .andExpect(status().isNoContent());
        member = ok(send(HttpMethod.POST, null, "/api/auth/login", Map.of("email", memberEmail, "password", "password123")))
                .get("token").asText();
        press = ok(send(HttpMethod.POST, owner, "/api/exercises", Map.of("name", "Zorp Press"))).get("id").asLong();
    }

    @Test
    @DisplayName("a link is looked up, saved as an id, and seen by everyone who has the exercise")
    void addingOne() throws Exception {
        JsonNode found = ok(lookUp(owner, LINK));
        assertThat(found.toString()).isEqualTo("{\"provider\":\"youtube\",\"videoId\":\"" + VIDEO
                + "\",\"startSeconds\":12,\"sourceLabel\":\"Jess Moreno\",\"tall\":false,\"shared\":false}");
        assertThat(rows()).isZero();

        assertThat(ok(save(owner, press, LINK)).get("video")).isEqualTo(found);

        assertThat(inCatalogue(owner, press).get("video")).isEqualTo(found);
        assertThat(inCatalogue(member, press).get("video")).isEqualTo(found);
        // Nothing of the link but the id is kept anywhere.
        assertThat(jdbc.queryForMap("SELECT * FROM exercise_videos").values().toString()).doesNotContain("youtu.be", "tracking");
    }

    @Test
    @DisplayName("a Short is tall, a second link replaces the first, and no link takes it off")
    void changingAndRemoving() throws Exception {
        ok(save(owner, press, LINK));
        when(probe.lookUp("jNQXAC9IVRw")).thenReturn(new Details(Availability.AVAILABLE, "J".repeat(120), true));

        JsonNode video = ok(save(owner, press, "https://youtube.com/shorts/jNQXAC9IVRw")).get("video");
        assertThat(video.get("videoId").asText()).isEqualTo("jNQXAC9IVRw");
        assertThat(video.get("tall").asBoolean()).isTrue();
        assertThat(video.get("startSeconds").isNull()).isTrue();
        assertThat(video.get("sourceLabel").asText()).hasSize(100);
        assertThat(rows()).isEqualTo(1);

        assertThat(ok(save(owner, press, null)).get("video").isNull()).isTrue();
        assertThat(rows()).isZero();
    }

    @Test
    @DisplayName("only whoever manages the household's exercises may, not a member, even on one they added")
    void whoMay() throws Exception {
        long sams = ok(send(HttpMethod.POST, member, "/api/exercises", Map.of("name", "Zorp Sled"))).get("id").asLong();

        lookUp(member, LINK).andExpect(status().isForbidden());
        save(member, press, LINK).andExpect(status().isForbidden());
        save(member, sams, LINK).andExpect(status().isForbidden());
        ok(save(owner, sams, LINK));
        save(member, sams, null).andExpect(status().isForbidden());
        // They may still choose its picture.
        ok(send(HttpMethod.PUT, member, "/api/exercises/" + sams + "/picture", Map.of("imageKey", "icon-timer")));

        long library = StreamSupport.stream(ok(send(HttpMethod.GET, owner, "/api/exercises", null)).spliterator(), false)
                .filter(e -> e.get("isGlobal").asBoolean()).findFirst().orElseThrow().get("id").asLong();
        save(owner, library, LINK).andExpect(status().isForbidden());
        // Another household's isn't there to be found.
        String stranger = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "video-stranger-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Fran").get("token").asText();
        save(stranger, press, LINK).andExpect(status().isNotFound());
        assertThat(jdbc.queryForList("SELECT exercise_id FROM exercise_videos", Long.class)).containsExactly(sams);
    }

    @Test
    @DisplayName("a video YouTube refuses, and no answer from YouTube, each say so and save nothing")
    void refusals() throws Exception {
        assertThat(message(save(owner, press, "https://vimeo.com/123456789"), 400)).isEqualTo("That isn't a YouTube video link.");
        assertThat(message(lookUp(owner, null), 400)).isEqualTo("That isn't a YouTube video link.");
        verify(probe, never()).lookUp(anyString());

        when(probe.lookUp(VIDEO)).thenReturn(new Details(Availability.UNAVAILABLE, null, false));
        assertThat(message(save(owner, press, LINK), 400)).startsWith("Huddle can't play this video.");
        when(probe.lookUp(VIDEO)).thenReturn(new Details(Availability.UNKNOWN, null, false));
        assertThat(message(save(owner, press, LINK), 503)).isEqualTo("Couldn't reach YouTube. Try again.");
        assertThat(rows()).isZero();
    }

    @Test
    @DisplayName("the daily check covers it, asks once for each video, and tells only whoever can change it")
    void theDailyCheck() throws Exception {
        long sled = ok(send(HttpMethod.POST, owner, "/api/exercises", Map.of("name", "Zorp Sled"))).get("id").asLong();
        ok(save(owner, press, LINK));
        ok(save(owner, sled, LINK));
        when(probe.check(VIDEO)).thenReturn(Availability.UNAVAILABLE);

        ExerciseVideoChecker.Summary summary = checker.checkAll();

        verify(probe, times(1)).check(VIDEO);
        assertThat(summary).isEqualTo(new ExerciseVideoChecker.Summary(0, 1, 0, 2));
        assertThat(inCatalogue(owner, press).get("video").isNull()).isTrue();
        assertThat(inCatalogue(owner, press).get("videoUnavailable").asBoolean()).isTrue();
        assertThat(inCatalogue(member, press).get("video").isNull()).isTrue();
        assertThat(inCatalogue(member, press).get("videoUnavailable").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("one turned off goes from every exercise, the library's too, and can't be added again until it's back")
    void turnedOff() throws Exception {
        ok(save(owner, press, LINK));
        Long library = jdbc.queryForObject("SELECT TOP(1) id FROM exercises WHERE account_id IS NULL AND is_deleted = 0", Long.class);
        jdbc.update("INSERT INTO exercise_videos (exercise_id, video_id, source_label) VALUES (?, ?, 'x')", library, VIDEO);
        // The same letters in another case are another video.
        long other = ok(send(HttpMethod.POST, owner, "/api/exercises", Map.of("name", "Zorp Row"))).get("id").asLong();
        ok(save(owner, other, "https://youtu.be/AQZ-ke-BPkq"));

        turnedOff.turnOff(VIDEO, Instant.now(), "admin@example.com");

        assertThat(inCatalogue(owner, press).get("video").isNull()).isTrue();
        assertThat(inCatalogue(owner, press).get("videoUnavailable").asBoolean()).isTrue();
        assertThat(inCatalogue(owner, library).get("video").isNull()).isTrue();
        assertThat(inCatalogue(owner, library).get("videoUnavailable").asBoolean()).isFalse();
        assertThat(inCatalogue(owner, other).get("video").isNull()).isFalse();
        assertThat(message(save(owner, other, LINK), 400)).isEqualTo("This video can't be used in Huddle.");
        assertThat(turnedOff.all()).extracting(TurnedOffVideoRepository.TurnedOffVideo::exercises).isEqualTo(List.of(2));

        turnedOff.turnOn(VIDEO);
        assertThat(inCatalogue(owner, press).get("video").isNull()).isFalse();
    }

    // ── Requests ────────────────────────────────────────────────────────────────────────────

    private int rows() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM exercise_videos", Integer.class);
    }

    private JsonNode inCatalogue(String token, long exerciseId) throws Exception {
        return StreamSupport.stream(ok(send(HttpMethod.GET, token, "/api/exercises", null)).spliterator(), false)
                .filter(e -> e.get("id").asLong() == exerciseId).findFirst().orElseThrow();
    }

    private ResultActions lookUp(String token, String link) throws Exception {
        return send(HttpMethod.POST, token, "/api/exercises/video-lookup", Collections.singletonMap("link", link));
    }

    private ResultActions save(String token, long exerciseId, String link) throws Exception {
        return send(HttpMethod.PUT, token, "/api/exercises/" + exerciseId + "/video", Collections.singletonMap("link", link));
    }

    private String message(ResultActions actions, int status) throws Exception {
        return objectMapper.readTree(actions.andExpect(status().is(status)).andReturn().getResponse().getContentAsString())
                .get("message").asText();
    }

    private JsonNode ok(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private ResultActions send(HttpMethod method, String token, String path, Object body) throws Exception {
        var call = request(method, path);
        if (token != null) {
            call.header("Authorization", "Bearer " + token);
        }
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(call);
    }
}
