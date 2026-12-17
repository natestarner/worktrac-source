package com.worktrac.backend.user;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.identity.IdentityProvider;
import com.worktrac.backend.identity.UserIdentity;
import com.worktrac.backend.identity.UserIdentityRepository;
import com.worktrac.backend.registrationaudit.RegistrationEventRepository;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.EmailTestSupport;
import com.worktrac.backend.support.RegistrationTestSupport;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Changing the email a login signs in with (EmailChangeService), and the "This wasn't me" link that
 * undoes it.
 */
@AutoConfigureMockMvc
@DisplayName("changing your own email")
class EmailChangeTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, EmailChangeTest.class);
    }

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private UserIdentityRepository identityRepository;

    @Autowired
    private EmailChangeRepository changeRepository;

    @Autowired
    private RegistrationEventRepository eventRepository;

    @Autowired
    private EmailChangeRetention retention;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private EmailService emailService;

    @Autowired
    @Qualifier("emailTaskExecutor")
    private Executor emailTaskExecutor;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private String email;
    private String newEmail;

    @BeforeEach
    void signIn() throws Exception {
        String id = UUID.randomUUID().toString().substring(0, 8);
        email = "old-" + id + "@example.com";
        newEmail = "new-" + id + "@example.com";
        token = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate")
                .get("token").asText();
    }

    @AfterEach
    void drainEmails() {
        // Nothing here stubs EmailService, but a later class's stubbing must not meet this one's sends.
        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
    }

    private ResultActions start(String to, String password, String withToken) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("newEmail", to);
        if (password != null) {
            body.put("currentPassword", password);
        }
        return mockMvc.perform(post("/api/user/email/change")
                .header("Authorization", "Bearer " + withToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions confirm(String code, String withToken) throws Exception {
        return mockMvc.perform(post("/api/user/email/change/confirm")
                .header("Authorization", "Bearer " + withToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("code", code))));
    }

    private ResultActions login(String address, String password) throws Exception {
        return mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", address, "password", password))));
    }

    private ResultActions me(String withToken) throws Exception {
        return mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + withToken));
    }

    private String wrongCode(String right) {
        return right.equals("000000") ? "111111" : "000000";
    }

    /** Starts and confirms a change to {@link #newEmail}; answers the replacement session's token. */
    private String changeEmail() throws Exception {
        start(newEmail, RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());
        String code = testCodeCache.get(newEmail);
        JsonNode session = objectMapper.readTree(confirm(code, token)
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        return session.get("token").asText();
    }

    /** The raw "This wasn't me" token, from the notice actually handed to the email sender. */
    private EmailChangedEvent noticeSent() {
        ArgumentCaptor<EmailChangedEvent> notice = ArgumentCaptor.forClass(EmailChangedEvent.class);
        verify(emailService, timeout(2000)).sendEmailChangedNotice(notice.capture());
        return notice.getValue();
    }

    private ResultActions secure(Long changeId, String rawToken, String newPassword) throws Exception {
        return mockMvc.perform(post("/api/auth/email-change/secure")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(
                        Map.of("changeId", changeId, "token", rawToken, "newPassword", newPassword))));
    }

    @Test
    void theNewAddressSignsInAndTheOldOneNoLongerDoes() throws Exception {
        String replacement = changeEmail();

        login(newEmail, RegistrationTestSupport.PASSWORD).andExpect(status().isOk());
        login(email, RegistrationTestSupport.PASSWORD).andExpect(status().isUnauthorized());
        me(replacement).andExpect(status().isOk()).andExpect(jsonPath("$.user.email").value(newEmail));
    }

    /** Every other device and AI app signs out: the change bumps token_version, like a password change. */
    @Test
    void everyOtherSessionIsSignedOutButTheCallerGetsAWorkingOne() throws Exception {
        String other = login(email, RegistrationTestSupport.PASSWORD)
                .andReturn().getResponse().getContentAsString();
        String otherToken = objectMapper.readTree(other).get("token").asText();

        String replacement = changeEmail();

        me(otherToken).andExpect(status().isUnauthorized());
        me(token).andExpect(status().isUnauthorized());
        me(replacement).andExpect(status().isOk());
    }

    /** Until the code is entered nothing changes, so a typo cannot lock anybody out. */
    @Test
    void nothingChangesUntilTheCodeIsEntered() throws Exception {
        start(newEmail, RegistrationTestSupport.PASSWORD, token)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.newEmail").value(newEmail));

        login(email, RegistrationTestSupport.PASSWORD).andExpect(status().isOk());
        me(token).andExpect(status().isOk()).andExpect(jsonPath("$.user.email").value(email));
        verify(emailService, timeout(2000)).sendEmailChangeCode(eq(newEmail), anyString());
        mockMvc.perform(get("/api/user/email/change").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.newEmail").value(newEmail));
    }

    @Test
    void bothAddressesAreToldAndTheOldOneGetsTheLink() throws Exception {
        changeEmail();

        EmailChangedEvent notice = noticeSent();
        assertThat(notice.oldEmail()).isEqualTo(email);
        assertThat(notice.newEmail()).isEqualTo(newEmail);
        assertThat(notice.rawSecureToken()).isNotBlank();
        verify(emailService, timeout(2000)).sendEmailChangedConfirmation(argThat(e -> e != null
                && e.newEmail().equals(newEmail)));
    }

    /**
     * ⚠️ The wrong-password branch COMMITS (noRollbackFor, for the lockout count), so anything
     * published before the check would go out for every guess. 403, never 401: the session is fine.
     */
    @Test
    void aWrongPasswordIsRefusedSendsNothingAndCountsTowardTheLockout() throws Exception {
        start(newEmail, "not-my-password", token).andExpect(status().isForbidden());

        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
        verify(emailService, never()).sendEmailChangeCode(anyString(), anyString());
        assertThat(testCodeCache.get(newEmail)).isNull();
        assertThat(userRepository.findByEmail(email).orElseThrow().getFailedLoginAttempts()).isEqualTo(1);
        me(token).andExpect(status().isOk());
    }

    @Test
    void aMissingPasswordIsRefusedWithoutCostingAnAttempt() throws Exception {
        start(newEmail, null, token).andExpect(status().isForbidden());

        assertThat(userRepository.findByEmail(email).orElseThrow().getFailedLoginAttempts()).isZero();
    }

    @Test
    void anAddressAnotherLoginHasIsRefused() throws Exception {
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, newEmail, "Sam");

        start(newEmail, RegistrationTestSupport.PASSWORD, token)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(EmailChangeService.IN_USE_MESSAGE));
    }

    /** An admin address answers exactly like one in use, so the allowlist is never revealed. */
    @Test
    void anAdminAddressIsRefusedLikeOneInUse() throws Exception {
        start("NATE+huddleadmin@starner.co", RegistrationTestSupport.PASSWORD, token)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(EmailChangeService.IN_USE_MESSAGE));
    }

    @Test
    void yourOwnAddressIsRefused() throws Exception {
        start(" " + email.toUpperCase() + " ", RegistrationTestSupport.PASSWORD, token)
                .andExpect(status().isBadRequest());
    }

    /** The address is normalised as sign-up normalises it, so the unique index compares like with like. */
    @Test
    void theNewAddressIsStoredLowerCase() throws Exception {
        start(newEmail.toUpperCase(), RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());
        confirm(testCodeCache.get(newEmail), token).andExpect(status().isOk());

        assertThat(userRepository.findByEmail(newEmail)).isPresent();
    }

    @Test
    void aWrongCodeIsRefusedAndTheFifthCancelsTheChange() throws Exception {
        start(newEmail, RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());
        String right = testCodeCache.get(newEmail);

        for (int i = 1; i < EmailChangeService.MAX_CODE_ATTEMPTS; i++) {
            confirm(wrongCode(right), token).andExpect(status().isForbidden());
        }
        confirm(wrongCode(right), token).andExpect(status().isLocked());

        // The right code no longer works either: the change is gone, not merely paused.
        confirm(right, token).andExpect(status().isNotFound());
        login(email, RegistrationTestSupport.PASSWORD).andExpect(status().isOk());
        me(token).andExpect(status().isOk());
    }

    /** A newer request kills the older code: only the latest email's code works. */
    @Test
    void aNewerRequestReplacesTheOlderOne() throws Exception {
        start(newEmail, RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());
        String firstCode = testCodeCache.get(newEmail);
        String other = "other-" + newEmail;
        start(other, RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());

        confirm(firstCode, token).andExpect(status().isForbidden());
        confirm(testCodeCache.get(other), token).andExpect(status().isOk());
        assertThat(userRepository.findByEmail(other)).isPresent();
    }

    @Test
    void resendWaitsAMinute() throws Exception {
        start(newEmail, RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());

        mockMvc.perform(post("/api/user/email/change/resend").header("Authorization", "Bearer " + token))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void cancelLeavesNothingWaiting() throws Exception {
        start(newEmail, RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());
        String code = testCodeCache.get(newEmail);

        mockMvc.perform(delete("/api/user/email/change").header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/user/email/change").header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());
        confirm(code, token).andExpect(status().isNotFound());
    }

    /** Somebody took the address between the code going out and its being entered. */
    @Test
    void anAddressTakenWhileTheCodeWasOutIsRefusedAtConfirm() throws Exception {
        start(newEmail, RegistrationTestSupport.PASSWORD, token).andExpect(status().isOk());
        String code = testCodeCache.get(newEmail);
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, newEmail, "Sam");

        confirm(code, token).andExpect(status().isConflict());
        login(email, RegistrationTestSupport.PASSWORD).andExpect(status().isOk());
    }

    @Test
    void thereIsNoWayToDoThisWithoutASession() throws Exception {
        mockMvc.perform(post("/api/user/email/change")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("newEmail", newEmail))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void theChangeIsAuditedUnderTheNewAddress() throws Exception {
        changeEmail();

        assertThat(eventRepository.findAll()).anySatisfy(event -> {
            assertThat(event.getEmail()).isEqualTo(newEmail);
            assertThat(event.getEventType()).isEqualTo(RegistrationEventType.EMAIL_CHANGE_CONFIRMED);
        });
    }

    @Test
    void oldRowsAgeOut() throws Exception {
        changeEmail();
        jdbc.update("UPDATE email_changes SET created_at = DATEADD(day, -31, SYSUTCDATETIME())");

        assertThat(retention.prune()).isPositive();
        assertThat(changeRepository.findAll()).isEmpty();
    }

    @Nested
    @DisplayName("the \"This wasn't me\" link")
    class SecureLink {

        @Test
        void putsTheOldAddressBackSetsTheNewPasswordAndSignsEveryoneOut() throws Exception {
            String attackerSession = changeEmail();
            EmailChangedEvent notice = noticeSent();

            secure(notice.changeId(), notice.rawSecureToken(), "my-own-new-password")
                    .andExpect(status().isNoContent());

            login(email, "my-own-new-password").andExpect(status().isOk());
            login(email, RegistrationTestSupport.PASSWORD).andExpect(status().isUnauthorized());
            login(newEmail, "my-own-new-password").andExpect(status().isUnauthorized());
            me(attackerSession).andExpect(status().isUnauthorized());
        }

        @Test
        void thePreviewNamesTheAddressItPutsBack() throws Exception {
            changeEmail();
            EmailChangedEvent notice = noticeSent();

            mockMvc.perform(post("/api/auth/email-change/secure/preview")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(
                                    Map.of("changeId", notice.changeId(), "token", notice.rawSecureToken()))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.email").value(email));
        }

        /** Whoever made the change may have connected their own Apple or Google sign-in since. */
        @Test
        void removesSignInsConnectedSinceTheChangeAndKeepsOlderOnes() throws Exception {
            User user = userRepository.findByEmail(email).orElseThrow();
            identityRepository.save(new UserIdentity(user, IdentityProvider.GOOGLE, "before-" + email, email,
                    Instant.now().minusSeconds(3600)));
            changeEmail();
            identityRepository.save(new UserIdentity(user, IdentityProvider.APPLE, "after-" + email, newEmail,
                    Instant.now().plusSeconds(60)));
            EmailChangedEvent notice = noticeSent();

            secure(notice.changeId(), notice.rawSecureToken(), "my-own-new-password")
                    .andExpect(status().isNoContent());

            assertThat(identityRepository.findByUser_IdOrderByCreatedAtAscIdAsc(user.getId()))
                    .extracting(UserIdentity::getProvider)
                    .containsExactly(IdentityProvider.GOOGLE);
        }

        @Test
        void worksOnceOnly() throws Exception {
            changeEmail();
            EmailChangedEvent notice = noticeSent();
            secure(notice.changeId(), notice.rawSecureToken(), "my-own-new-password")
                    .andExpect(status().isNoContent());

            secure(notice.changeId(), notice.rawSecureToken(), "someone-elses-password")
                    .andExpect(status().isForbidden());
            login(email, "my-own-new-password").andExpect(status().isOk());
        }

        /**
         * ⚠️ 403, never 401, even with a session attached: api/client.js reads any 401 on a
         * token-bearing request as "your session expired" and signs the person out.
         */
        @Test
        void aBadTokenIsOneGenericRefusalNever401() throws Exception {
            changeEmail();
            EmailChangedEvent notice = noticeSent();
            String bystander = login(newEmail, RegistrationTestSupport.PASSWORD)
                    .andReturn().getResponse().getContentAsString();

            String wrongId = mockMvc.perform(post("/api/auth/email-change/secure")
                            .header("Authorization", "Bearer " + objectMapper.readTree(bystander).get("token").asText())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("changeId", notice.changeId() + 1000,
                                    "token", notice.rawSecureToken(), "newPassword", "whatever-it-is"))))
                    .andExpect(status().isForbidden())
                    .andReturn().getResponse().getContentAsString();
            String wrongToken = secure(notice.changeId(), "not-the-token", "whatever-it-is")
                    .andExpect(status().isForbidden())
                    .andReturn().getResponse().getContentAsString();
            assertThat(objectMapper.readTree(wrongId).get("message"))
                    .isEqualTo(objectMapper.readTree(wrongToken).get("message"));
        }

        /** The ceiling is checked before the BCrypt compare and survives the throw (noRollbackFor). */
        @Test
        void fiveBadTokensLockTheLinkOut() throws Exception {
            changeEmail();
            EmailChangedEvent notice = noticeSent();
            for (int i = 0; i < EmailChangeService.MAX_SECURE_ATTEMPTS; i++) {
                secure(notice.changeId(), "not-the-token", "whatever-it-is").andExpect(status().isForbidden());
            }

            secure(notice.changeId(), notice.rawSecureToken(), "my-own-new-password")
                    .andExpect(status().isForbidden());
            assertThat(changeRepository.findById(notice.changeId()).orElseThrow().getSecureAttemptCount())
                    .isEqualTo(EmailChangeService.MAX_SECURE_ATTEMPTS);
        }

        @Test
        void expiresAfterAWeek() throws Exception {
            changeEmail();
            EmailChangedEvent notice = noticeSent();
            jdbc.update("UPDATE email_changes SET secure_expires_at = DATEADD(minute, -1, SYSUTCDATETIME())"
                    + " WHERE id = ?", notice.changeId());

            secure(notice.changeId(), notice.rawSecureToken(), "my-own-new-password")
                    .andExpect(status().isForbidden());
        }

        /**
         * Every link on the login dies, not only the one used: otherwise whoever made the change
         * could use a link from an earlier change of theirs, mailed to an address they control, to
         * undo this.
         */
        @Test
        void retiresEveryOtherLinkOnTheLogin() throws Exception {
            String session = changeEmail();
            // A second change, from the address the first one moved to: its link goes to newEmail.
            String third = "third-" + newEmail;
            start(third, RegistrationTestSupport.PASSWORD, session).andExpect(status().isOk());
            confirm(testCodeCache.get(third), session).andExpect(status().isOk());
            ArgumentCaptor<EmailChangedEvent> notices = ArgumentCaptor.forClass(EmailChangedEvent.class);
            verify(emailService, timeout(2000).times(2)).sendEmailChangedNotice(notices.capture());
            EmailChangedEvent first = notices.getAllValues().stream()
                    .filter(n -> n.oldEmail().equals(email)).findFirst().orElseThrow();
            EmailChangedEvent second = notices.getAllValues().stream()
                    .filter(n -> n.oldEmail().equals(newEmail)).findFirst().orElseThrow();

            secure(first.changeId(), first.rawSecureToken(), "my-own-new-password")
                    .andExpect(status().isNoContent());

            secure(second.changeId(), second.rawSecureToken(), "attackers-password")
                    .andExpect(status().isForbidden());
            login(email, "my-own-new-password").andExpect(status().isOk());

            Long userId = userRepository.findByEmail(email).orElseThrow().getId();
            assertThat(changeRepository.findByUserId(userId))
                    .isNotEmpty()
                    .allSatisfy(change -> assertThat(change.getSecureTokenHash()).isNull());
        }

        @Test
        void isAudited() throws Exception {
            changeEmail();
            EmailChangedEvent notice = noticeSent();
            secure(notice.changeId(), notice.rawSecureToken(), "my-own-new-password")
                    .andExpect(status().isNoContent());

            assertThat(eventRepository.findAll()).anySatisfy(event -> {
                assertThat(event.getEmail()).isEqualTo(email);
                assertThat(event.getEventType()).isEqualTo(RegistrationEventType.EMAIL_CHANGE_SECURED);
            });
            verify(emailService, never()).sendEmailChangeCode(eq(email), any());
        }
    }
}
