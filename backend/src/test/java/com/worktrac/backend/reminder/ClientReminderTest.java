package com.worktrac.backend.reminder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.push.PushSender;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * A trainer telling a client something between sessions. A Pro practice of Riley (the trainer), Casey
 * (a client with a login) and Drew (a client without one).
 */
@AutoConfigureMockMvc
class ClientReminderTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ClientReminderTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private JdbcTemplate jdbc;

    @MockitoBean private EmailService emailService;
    @MockitoBean private PushSender pushSender;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String trainerEmail;
    private String trainer;
    private String client;
    private String caseyEmail;
    private String phone;
    private long riley;
    private long casey;
    private long drew;

    @BeforeEach
    void setUpPractice() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        trainerEmail = "trainer-" + suffix + "@example.com";
        caseyEmail = "casey-" + suffix + "@example.com";
        phone = "phone" + suffix;
        trainer = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, trainerEmail, "Riley")
                .get("token").asText();
        riley = json(mockMvc.perform(get("/api/people").header("Authorization", bearer(trainer)))).get(0).get("id").asLong();
        plan("PRO");
        casey = addPerson("Casey");
        drew = addPerson("Drew");
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                        .param("ownerEmail", trainerEmail).param("personName", "Casey")
                        .param("memberEmail", caseyEmail).param("password", "password123"))
                .andExpect(status().isNoContent());
        client = json(send("/api/auth/login", null, Map.of("email", caseyEmail, "password", "password123")))
                .get("token").asText();
        when(pushSender.isConfigured()).thenReturn(true);
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private ResultActions send(String url, String token, Object body) throws Exception {
        var request = post(url)
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        return mockMvc.perform(token == null ? request : request.header("Authorization", bearer(token)));
    }

    private void plan(String plan) throws Exception {
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", trainerEmail).param("plan", plan))
                .andExpect(status().isNoContent());
    }

    private long addPerson(String name) throws Exception {
        return json(send("/api/people", trainer, Map.of("name", name))).get("id").asLong();
    }

    private void caseyHasAPhone() throws Exception {
        mockMvc.perform(put("/api/push-devices").header("Authorization", bearer(client))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("token", phone, "platform", "ios"))))
                .andExpect(status().isNoContent());
    }

    private ResultActions remind(String token, long personId) throws Exception {
        return send("/api/people/" + personId + "/reminder", token, Map.of());
    }

    private long routine() throws Exception {
        long exercise = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(trainer))))
                .get(0).get("id").asLong();
        return json(send("/api/people/" + riley + "/routines", trainer,
                Map.of("name", "Push Day", "exercises", List.of(Map.of("exerciseId", exercise))))).get("id").asLong();
    }

    private ResultActions copy(long routineId, Map<String, Object> body) throws Exception {
        return send("/api/people/" + riley + "/routines/" + routineId + "/copy", trainer, body);
    }

    @Test
    void aClientWithAPhoneIsPushedAndNotEmailed() throws Exception {
        caseyHasAPhone();
        when(pushSender.send(eq(phone), any())).thenReturn(PushSender.Result.SENT);

        remind(trainer, casey).andExpect(status().isNoContent());

        ArgumentCaptor<PushSender.PushMessage> message = ArgumentCaptor.forClass(PushSender.PushMessage.class);
        verify(pushSender, timeout(5000)).send(eq(phone), message.capture());
        assertThat(message.getValue().title()).isEqualTo("Riley sent you a reminder");
        assertThat(message.getValue().url()).isEqualTo("/app/log");
        verify(emailService, after(1000).never()).sendTrainerReminder(any(), any());
    }

    @Test
    void aClientWithNoPhoneOrADeadOneIsEmailed() throws Exception {
        caseyHasAPhone();
        when(pushSender.send(eq(phone), any())).thenReturn(PushSender.Result.DEAD_TOKEN);

        remind(trainer, casey).andExpect(status().isNoContent());

        verify(emailService, timeout(5000)).sendTrainerReminder(caseyEmail, "Riley");
    }

    @Test
    void aClientGetsOneReminderADay() throws Exception {
        remind(trainer, casey).andExpect(status().isNoContent());
        remind(trainer, casey).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.message").value("Casey already got a reminder in the last day. Try again tomorrow."));

        verify(emailService, after(1500).times(1)).sendTrainerReminder(any(), any());
    }

    private void lastReminded(long personId, int hoursAgo) {
        jdbc.update("UPDATE account_memberships SET last_reminder_at = DATEADD(HOUR, ?, last_reminder_at) WHERE person_id = ?",
                -hoursAgo, personId);
    }

    private JsonNode rosterRow(String token, long personId) throws Exception {
        for (JsonNode row : json(mockMvc.perform(get("/api/account/roster").param("zone", "UTC")
                .header("Authorization", bearer(token))))) {
            if (row.get("personId").asLong() == personId) {
                return row;
            }
        }
        throw new AssertionError("not on the roster");
    }

    private ResultActions caseyHears(boolean on) throws Exception {
        return mockMvc.perform(put("/api/trainer-messages").header("Authorization", bearer(client))
                .contentType(MediaType.APPLICATION_JSON).content("{\"on\":" + on + "}"));
    }

    @Test
    void theRosterSaysWhenAndTheNextOneIsAllowedAfterTwentyHours() throws Exception {
        assertThat(rosterRow(trainer, casey).get("daysSinceReminded").isNull()).isTrue();
        remind(trainer, casey).andExpect(status().isNoContent());
        assertThat(rosterRow(trainer, casey).get("daysSinceReminded").asInt()).isZero();

        lastReminded(casey, 19);
        remind(trainer, casey).andExpect(status().isTooManyRequests());
        lastReminded(casey, 29);
        assertThat(rosterRow(trainer, casey).get("daysSinceReminded").asInt()).isEqualTo(2);
        remind(trainer, casey).andExpect(status().isNoContent());
    }

    @Test
    void aClientWhoTurnedThemOffIsToldNothing() throws Exception {
        caseyHears(false).andExpect(status().isOk());
        assertThat(json(mockMvc.perform(get("/api/trainer-messages").header("Authorization", bearer(client))))
                .get("on").asBoolean()).isFalse();
        // The trainer's own answer is untouched: the switch is one login's.
        assertThat(json(mockMvc.perform(get("/api/trainer-messages").header("Authorization", bearer(trainer))))
                .get("on").asBoolean()).isTrue();

        assertThat(rosterRow(trainer, casey).get("remindersOff").asBoolean()).isTrue();
        remind(trainer, casey).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Casey has turned off trainer reminders."));
        copy(routine(), Map.of("targetPersonIds", List.of(casey), "letThemKnow", true)).andExpect(status().isOk());
        verify(emailService, after(1500).never()).sendRoutineAssigned(any(), any(), any());

        caseyHears(true).andExpect(status().isOk());
        remind(trainer, casey).andExpect(status().isNoContent());
    }

    // On a Shared practice a client reaches the roster too.
    @Test
    void anotherClientIsNotShownRemindersOnTheRoster() throws Exception {
        remind(trainer, casey).andExpect(status().isNoContent());
        caseyHears(false).andExpect(status().isOk());
        mockMvc.perform(put("/api/account/member-visibility").header("Authorization", bearer(trainer))
                .contentType(MediaType.APPLICATION_JSON).content("{\"membersSeeEveryone\":true}"))
                .andExpect(status().isOk());

        JsonNode row = rosterRow(client, casey);
        assertThat(row.get("daysSinceReminded").isNull()).isTrue();
        assertThat(row.get("remindersOff").asBoolean()).isFalse();
    }

    @Test
    void whoCannotBeReminded() throws Exception {
        remind(trainer, drew).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Drew needs their own login before you can send a reminder."));
        remind(trainer, riley).andExpect(status().isConflict());
        // A private client can't even learn the others exist.
        remind(client, drew).andExpect(status().isNotFound());
        remind(client, casey).andExpect(status().isConflict());
        plan("PLUS");
        remind(trainer, casey).andExpect(status().isConflict());

        verify(emailService, after(1000).never()).sendTrainerReminder(any(), any());
    }

    @Test
    void anotherPracticesClientIsNotFound() throws Exception {
        String other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "other-" + phone + "@example.com", "Pat").get("token").asText();
        remind(other, casey).andExpect(status().isNotFound());
    }

    @Test
    void aCopiedRoutineTellsTheClientOnceForSeveralInARow() throws Exception {
        long routineId = routine();
        Map<String, Object> body = Map.of("targetPersonIds", List.of(casey, drew, riley), "letThemKnow", true);

        copy(routineId, body).andExpect(status().isOk());
        copy(routineId, body).andExpect(status().isOk());

        verify(emailService, timeout(5000)).sendRoutineAssigned(caseyEmail, "Riley", "Push Day");
        verify(emailService, after(1500).times(1)).sendRoutineAssigned(anyString(), anyString(), anyString());
    }

    // An app version from before the switch sends no letThemKnow: its trainer was never asked.
    @Test
    void aCopyTellsNobodyUnlessAsked() throws Exception {
        long routineId = routine();
        copy(routineId, Map.of("targetPersonIds", List.of(casey))).andExpect(status().isOk());
        copy(routineId, Map.of("targetPersonIds", List.of(casey), "letThemKnow", false)).andExpect(status().isOk());

        verify(emailService, after(1500).never()).sendRoutineAssigned(any(), any(), any());
        verify(pushSender, never()).send(any(), any());
    }

    // The failed copy rolled back with the message it had queued, so it must not count as the hour's one.
    @Test
    void aFailedCopyDoesNotUseUpTheMessage() throws Exception {
        long routineId = routine();
        copy(routineId, Map.of("targetPersonIds", List.of(casey, 999_999_999L), "letThemKnow", true))
                .andExpect(status().isNotFound());
        copy(routineId, Map.of("targetPersonIds", List.of(casey), "letThemKnow", true)).andExpect(status().isOk());

        verify(emailService, timeout(5000).times(1)).sendRoutineAssigned(caseyEmail, "Riley", "Push Day");
    }
}
