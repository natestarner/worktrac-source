package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.SQLTransientConnectionException;
import java.util.ArrayList;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// A saturated pool must answer an honest 503 on every route (.claude/rules/resilience.md, axis B).
// Which exception a pool timeout surfaces as depends on where the connection was asked for, so this
// takes every connection for real rather than throwing one exception type we thought of: #645 was a
// type nobody had, answering 500 on registration.
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
class PoolExhaustedErrorResponseTest extends AbstractIntegrationTest {

    private static final String BUSY = "Huddle is having trouble reaching your data right now. Try again in a moment.";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, PoolExhaustedErrorResponseTest.class);
        // A small pool, quick to use up, and a second rather than ten for each refused request.
        registry.add("spring.datasource.hikari.maximum-pool-size", () -> "5");
        registry.add("spring.datasource.hikari.minimum-idle", () -> "5");
        registry.add("spring.datasource.hikari.connection-timeout", () -> "1000");
    }

    @LocalServerPort
    private int port;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private HikariDataSource dataSource;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final List<Connection> taken = new ArrayList<>();

    @AfterEach
    void giveTheConnectionsBack() throws Exception {
        for (Connection connection : taken) connection.close();
    }

    // Keeps asking until every connection is held: on a busy CI runner opening one can outlast the short
    // timeout above, which is the pool still filling, not the pool exhausted.
    private void exhaustThePool() throws Exception {
        Instant giveUp = Instant.now().plusSeconds(30);
        while (taken.size() < dataSource.getMaximumPoolSize()) {
            try {
                taken.add(dataSource.getConnection());
            } catch (SQLTransientConnectionException stillFilling) {
                if (Instant.now().isAfter(giveUp)) throw stillFilling;
            }
        }
    }

    @Test
    void registeringAnswers503() throws Exception {
        String body = objectMapper.writeValueAsString(
                Map.of("email", "pool-exhausted@example.com", "password", "correct-horse-battery", "personName", "Nate"));
        exhaustThePool();

        mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.message").value(BUSY));
    }

    // Over real HTTP, because the failure is one MockMvc cannot show: the token check runs in a filter,
    // before any @ExceptionHandler, and an exception escaping a filter is re-dispatched by the container
    // to /error as an anonymous request. That answered 401, which the app reads as "signed out", for
    // anyone whose cached access had expired while the database was busy.
    @Test
    void aSignedInRequestAnswers503AndNot401() throws Exception {
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, "pool-read@example.com", "Nate");
        exhaustThePool();

        HttpResponse<String> response = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/exercises"))
                        .header("Authorization", "Bearer " + registered.get("token").asText()).build(),
                HttpResponse.BodyHandlers.ofString());

        assertEquals(503, response.statusCode());
        assertEquals(BUSY, objectMapper.readTree(response.body()).get("message").asText());
    }
}
