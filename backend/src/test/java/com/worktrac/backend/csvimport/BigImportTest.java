package com.worktrac.backend.csvimport;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.BillingTestSupport;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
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

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

// Years of workouts in one file. A nightly run on lower (2026-12-27) sent 1,200 sets one trip to the
// database at a time, ran past the 60 seconds the app waits, and the person's second try while the first
// was still saving would have stored every set twice.
@AutoConfigureMockMvc
class BigImportTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, BigImportTest.class);
        // Off by default: without it both counts below are 0 and the test passes against anything.
        registry.add("spring.jpa.properties.hibernate.generate_statistics", () -> "true");
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private SubscriptionRepository subscriptionRepository;
    @Autowired private EntityManagerFactory entityManagerFactory;
    @Autowired private JdbcTemplate jdbc;

    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long personId;

    @BeforeEach
    void setUp() throws Exception {
        String email = "big-import-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registered.get("token").asText();
        personId = registered.get("person").get("id").asLong();
        BillingTestSupport.makePlus(subscriptionRepository, registered.get("account").get("id").asLong());
    }

    @Test
    void aBigFileCostsNoMoreStatementsThanASmallOne() throws Exception {
        // The first import also creates the exercise, so it isn't one of the two compared.
        commit(file(LocalDate.of(2020, 1, 1), 1, 1));

        long small = statementsFor(file(LocalDate.of(2021, 1, 1), 2, 2));
        long big = statementsFor(file(LocalDate.of(2022, 1, 1), 60, 20));

        assertThat(small).as("statistics are on, so an import prepares some statements").isPositive();
        assertThat(big).as("4 sets prepared " + small + " statements, 1,200 prepared " + big).isEqualTo(small);
        assertThat(count("workout_sets")).isEqualTo(1 + 4 + 1200);
        assertThat(count("workout_sessions")).isEqualTo(1 + 2 + 60);
        // Every set is in the workout of its own day: the ids came back in the order the workouts went in.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM workout_sets s JOIN workout_sessions w "
                + "ON w.id = s.session_id WHERE s.person_id = ? AND CAST(s.created_at AS DATE) <> CAST(w.started_at AS DATE)",
                Integer.class, personId)).isZero();
    }

    @Test
    void theSameFileSentTwiceAtOnceIsSavedOnce() throws Exception {
        String csv = file(LocalDate.of(2024, 1, 1), 30, 10);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            List<Future<JsonNode>> results = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                results.add(pool.submit(() -> {
                    start.await();
                    return commit(csv);
                }));
            }
            start.countDown();
            List<Integer> added = new ArrayList<>();
            for (Future<JsonNode> result : results) {
                added.add(result.get(60, TimeUnit.SECONDS).get("setCount").asInt());
            }
            assertThat(added).containsExactlyInAnyOrder(300, 0);
        } finally {
            pool.shutdownNow();
        }
        assertThat(count("workout_sets")).isEqualTo(300);
    }

    // Two of the file's workouts rejoin one that is already there, each with a note for the same exercise.
    @Test
    void twoWorkoutsRejoiningOneLeaveItOneNote() throws Exception {
        commit("""
                Exercise,Date,Time,Session Start,Reps
                Prowler Drive,2026-08-20,09:00:00,2026-08-20 09:00:00,8
                Prowler Drive,2026-08-20,10:00:00,2026-08-20 09:00:00,8
                """);
        JsonNode second = commit("""
                Exercise,Date,Time,Session Start,Reps,Session Note
                Prowler Drive,2026-08-20,09:00:00,2026-08-20 09:00:00,8,First
                Prowler Drive,2026-08-20,09:05:00,2026-08-20 09:00:00,8,First
                Prowler Drive,2026-08-20,10:00:00,2026-08-20 10:00:00,8,Second
                Prowler Drive,2026-08-20,10:05:00,2026-08-20 10:00:00,8,Second
                """);

        assertThat(second.get("setCount").asInt()).isEqualTo(2);
        assertThat(second.get("sessionNotesApplied").asInt()).isEqualTo(1);
        assertThat(count("workout_sessions")).isEqualTo(1);
    }

    private static String file(LocalDate first, int days, int setsADay) {
        StringBuilder csv = new StringBuilder("Exercise,Date,Reps,Session Note\n");
        for (int day = 0; day < days; day++) {
            for (int set = 0; set < setsADay; set++) {
                csv.append("Prowler Drive,").append(first.plusDays(day)).append(',').append(5 + set).append(",Day ")
                        .append(day).append('\n');
            }
        }
        return csv.toString();
    }

    private long statementsFor(String csv) throws Exception {
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        commit(csv);
        return statistics.getPrepareStatementCount();
    }

    private JsonNode commit(String csv) throws Exception {
        MockHttpServletResponse response = mockMvc.perform(post("/api/people/" + personId + "/import")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("csv", csv, "filename", "years.csv"))))
                .andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
        return objectMapper.readTree(response.getContentAsString());
    }

    private int count(String table) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE person_id = ?", Integer.class, personId);
    }
}
