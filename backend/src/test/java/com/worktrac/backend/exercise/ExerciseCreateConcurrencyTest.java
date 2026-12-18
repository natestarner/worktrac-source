package com.worktrac.backend.exercise;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

// The same exercise create sent twice at once -- a lie-fi request the client gave up on while the
// server was still working, then retried -- both pass the "already created?" check, and the second
// insert hits UX_exercises_client_key. That answered 503 ("having trouble reaching your data"): the
// outbox retried until the dedup found the row, so nothing was lost, but the exercise WAS saved and
// every set queued behind its temp id waited on a lie. The regression test found it on lower.
// Every concurrent copy must now answer 200 with the one exercise (SetReplayConcurrencyTest is the
// same rule for sets).
@AutoConfigureMockMvc
class ExerciseCreateConcurrencyTest extends AbstractIntegrationTest {

    private static final int COPIES = 8;

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ExerciseCreateConcurrencyTest.class);
    }

    @MockitoBean
    private EmailService emailService;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void concurrentCopiesOfOneCreateAllAnswerWithTheSameExercise() throws Exception {
        String email = "ex-race-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String token = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate")
                .get("token").asText();
        String key = UUID.randomUUID().toString();
        String body = objectMapper.writeValueAsString(Map.of("name", "Zorp Race Row", "idempotencyKey", key));

        ExecutorService pool = Executors.newFixedThreadPool(COPIES);
        CountDownLatch start = new CountDownLatch(1);
        Set<Long> ids = new HashSet<>();
        try {
            List<Future<MockHttpServletResponse>> results = new ArrayList<>();
            for (int i = 0; i < COPIES; i++) {
                results.add(pool.submit(() -> {
                    start.await();
                    return mockMvc.perform(post("/api/exercises")
                                    .header("Authorization", "Bearer " + token)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(body))
                            .andReturn().getResponse();
                }));
            }
            start.countDown();
            for (Future<MockHttpServletResponse> result : results) {
                MockHttpServletResponse response = result.get(60, TimeUnit.SECONDS);
                assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
                ids.add(objectMapper.readTree(response.getContentAsString()).get("id").asLong());
            }
        } finally {
            pool.shutdownNow();
        }

        assertThat(ids).as("every copy must succeed and name the one stored exercise").hasSize(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM exercises WHERE client_key = ?", Integer.class, key))
                .isEqualTo(1);
    }
}
