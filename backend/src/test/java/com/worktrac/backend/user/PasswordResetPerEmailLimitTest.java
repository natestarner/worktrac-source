package com.worktrac.backend.user;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.support.RegistrationTestSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mockingDetails;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The per-address allowance for password-reset codes (PasswordResetRateLimiter). The local profile
 * lifts it, so this class sets it back to small numbers, in its own context: 3 an hour, 5 a day.
 */
@SpringBootTest(properties = {
        "app.rate-limit.password-reset-per-email-per-hour=3",
        "app.rate-limit.password-reset-per-email-per-day=5",
        // Room for every test here; the one about the per-IP bucket uses it up from its own IP.
        "app.rate-limit.per-ip-per-hour=8"
})
@AutoConfigureMockMvc
@DisplayName("the per-email password reset limit")
class PasswordResetPerEmailLimitTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, PasswordResetPerEmailLimitTest.class);
    }

    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private MutableClock clock;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    @MockitoSpyBean
    private PasswordEncoder passwordEncoder;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private ResultActions call(String path, String email, String fromIp) throws Exception {
        return mockMvc.perform(post(path)
                .header("X-Forwarded-For", fromIp)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email))));
    }

    private ResultActions request(String email, String fromIp) throws Exception {
        return call("/api/auth/forgot-password", email, fromIp);
    }

    private String unique(String label) {
        return label + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    private String registered(String label) throws Exception {
        String email = unique(label);
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        return email;
    }

    // Per address, whatever IP each request comes from.
    @Test
    void anAddressGetsItsHourlyAllowanceHoweverManyIpsAsk() throws Exception {
        String email = registered("hourly");
        for (int i = 1; i <= 3; i++) {
            request(email, "10.1.0." + i).andExpect(status().isOk());
        }
        request(email, "10.1.0.4").andExpect(status().isTooManyRequests());

        // Somebody else on that same IP is unaffected.
        request(unique("other"), "10.1.0.4").andExpect(status().isOk());
    }

    // ⚠️ Same count, status and body with and without an account, or the refusal says who has one.
    @Test
    void anUnknownAddressIsRefusedExactlyLikeARegisteredOne() throws Exception {
        String known = registered("known");
        String unknown = unique("unknown");
        for (int i = 0; i < 3; i++) {
            request(known, "10.2.0.1").andExpect(status().isOk());
            request(unknown, "10.2.0.2").andExpect(status().isOk());
        }
        String forKnown = message(request(known, "10.2.0.1").andExpect(status().isTooManyRequests()));
        String forUnknown = message(request(unknown, "10.2.0.2").andExpect(status().isTooManyRequests()));
        assertThat(forKnown).isEqualTo(forUnknown).doesNotContain(known);
    }

    // The reset page's two other answers: "Send a new code", tapped at once and until it is refused, and a code that is
    // wrong, tried too often or too old. An address without an account gets the same, word for word.
    @Test
    void sendingAgainAndAWrongCodeSayTheSameForAnUnknownAddress() throws Exception {
        List<String> answers = new ArrayList<>();
        for (String email : List.of(registered("again"), unique("again-unknown"))) {
            StringBuilder seen = new StringBuilder();
            request(email, "10.6.0.1").andExpect(status().isOk());
            for (int i = 0; i < 6; i++) seen.append(said(tryCode(email)));
            clock.advance(Duration.ofMinutes(16));
            seen.append(said(tryCode(email)));
            for (int i = 0; i < 4; i++) seen.append(said(call("/api/auth/resend-reset-code", email, "10.6.0.1")));
            answers.add(seen.toString());
            clock.advance(Duration.ofDays(1));
        }
        assertThat(answers.get(0)).isEqualTo(answers.get(1)).contains("401").contains("429");
    }

    // ⚠️ And takes as long: each of the three answers does the one slow thing there is once, account or not.
    @Test
    void anUnknownAddressTakesAsLongAsARegisteredOne() throws Exception {
        for (String email : List.of(registered("slow"), unique("slow-unknown"))) {
            assertThat(hashesDuring(() -> request(email, "10.8.0.1"))).as("asking, " + email).isEqualTo(1);
            assertThat(hashesDuring(() -> tryCode(email))).as("a wrong code, " + email).isEqualTo(1);
            assertThat(hashesDuring(() -> call("/api/auth/resend-reset-code", email, "10.8.0.1"))).as("a resend too soon, " + email).isEqualTo(1);
            clock.advance(Duration.ofMinutes(16));
            assertThat(hashesDuring(() -> tryCode(email))).as("a code run out, " + email).isEqualTo(1);
            assertThat(hashesDuring(() -> call("/api/auth/resend-reset-code", email, "10.8.0.1"))).as("a resend, " + email).isEqualTo(1);
        }
    }

    private interface Step {
        void run() throws Exception;
    }

    private int hashesDuring(Step step) throws Exception {
        long before = hashes();
        step.run();
        return (int) (hashes() - before);
    }

    // By name: Spring's encoder calls itself on the way.
    private long hashes() {
        return mockingDetails(passwordEncoder).getInvocations().stream()
                .filter(call -> Set.of("encode", "matches").contains(call.getMethod().getName()))
                .count();
    }

    private ResultActions tryCode(String email) throws Exception {
        return mockMvc.perform(post("/api/auth/reset-password")
                .header("X-Forwarded-For", "10.6.0.1")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email, "code", "123450", "password", "newpassword456"))));
    }

    // Status and words, without the time an error carries.
    private String said(ResultActions result) throws Exception {
        var response = result.andReturn().getResponse();
        String body = response.getContentAsString();
        return response.getStatus() + (body.isBlank() ? "" : " " + objectMapper.readTree(body).path("message").asText()) + "; ";
    }

    @Test
    void theDailyAllowanceHoldsAfterTheHourlyOneRefills() throws Exception {
        String email = registered("daily");
        for (int i = 0; i < 3; i++) {
            request(email, "10.3.0.1").andExpect(status().isOk());
        }
        clock.advance(Duration.ofHours(1));
        request(email, "10.3.0.2").andExpect(status().isOk());
        request(email, "10.3.0.2").andExpect(status().isOk());
        // A third would fit the hour, not the day.
        request(email, "10.3.0.2").andExpect(status().isTooManyRequests());

        clock.advance(Duration.ofDays(1));
        request(email, "10.3.0.3").andExpect(status().isOk());
        assertThat(testCodeCache.get(email)).isNotBlank();
    }

    @Test
    void aResendDrawsOnTheSameAllowance() throws Exception {
        String email = registered("resend");
        request(email, "10.4.0.1").andExpect(status().isOk());
        for (int i = 0; i < 2; i++) {
            clock.advance(Duration.ofSeconds(61));
            call("/api/auth/resend-reset-code", email, "10.4.0.1").andExpect(status().isOk());
        }
        clock.advance(Duration.ofSeconds(61));
        call("/api/auth/resend-reset-code", email, "10.4.0.1").andExpect(status().isTooManyRequests());
        request(email, "10.4.0.1").andExpect(status().isTooManyRequests());
    }

    @Test
    void casingAndSpacesShareOneAllowance() throws Exception {
        String email = unique("casing");
        request(email.toUpperCase(), "10.5.0.1").andExpect(status().isOk());
        request("C" + email.substring(1), "10.5.0.1").andExpect(status().isOk());
        request(email, "10.5.0.1").andExpect(status().isOk());
        request(email.toUpperCase(), "10.5.0.1").andExpect(status().isTooManyRequests());
    }

    // The per-IP refusal comes first and must not spend the address's allowance.
    @Test
    void aCallerRefusedByItsIpCannotUseUpSomebodysAllowance() throws Exception {
        for (int i = 0; i < 8; i++) {
            request(unique("filler"), "10.6.0.1").andExpect(status().isOk());
        }
        String email = registered("owner");
        for (int i = 0; i < 5; i++) {
            request(email, "10.6.0.1").andExpect(status().isTooManyRequests());
        }
        for (int i = 0; i < 3; i++) {
            request(email, "10.6.0.2").andExpect(status().isOk());
        }
    }

    // The codes still work: the last one allowed resets the password.
    @Test
    void theLastAllowedCodeStillWorks() throws Exception {
        String email = registered("works");
        for (int i = 0; i < 3; i++) {
            request(email, "10.7.0.1").andExpect(status().isOk());
        }
        request(email, "10.7.0.1").andExpect(status().isTooManyRequests());
        mockMvc.perform(post("/api/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email, "code", testCodeCache.get(email), "password", "newpassword456"))))
                .andExpect(status().isOk());
    }

    private String message(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString()).get("message").asText();
    }
}
