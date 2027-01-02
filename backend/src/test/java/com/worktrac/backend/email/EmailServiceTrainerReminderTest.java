package com.worktrac.backend.email;

import com.azure.communication.email.EmailClient;
import com.azure.communication.email.models.EmailMessage;
import com.azure.communication.email.models.EmailSendResult;
import com.azure.communication.email.models.EmailSendStatus;
import com.azure.core.util.polling.LongRunningOperationStatus;
import com.azure.core.util.polling.PollResponse;
import com.azure.core.util.polling.SyncPoller;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What a trainer's reminder and "new routine" emails say, and where their button goes. */
class EmailServiceTrainerReminderTest {

    private EmailClient emailClient;
    private EmailService emailService;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        emailClient = mock(EmailClient.class);
        SyncPoller<EmailSendResult, EmailSendResult> poller = mock(SyncPoller.class);
        when(emailClient.beginSend(any(EmailMessage.class))).thenReturn(poller);
        when(poller.waitUntil(EmailService.SEND_TIMEOUT, LongRunningOperationStatus.SUCCESSFULLY_COMPLETED))
                .thenReturn(new PollResponse<>(LongRunningOperationStatus.SUCCESSFULLY_COMPLETED,
                        new EmailSendResult("msg-1", EmailSendStatus.SUCCEEDED, null)));
        EmailProperties properties = new EmailProperties();
        properties.setConnectionString(
                "endpoint=https://fake-resource.communication.azure.com/;accesskey=ZmFrZWFjY2Vzc2tleWZvcnRlc3Rpbmc=");
        properties.setSenderAddress("DoNotReply@example.com");
        properties.setAppUrl("https://app.example.com/app/log");
        properties.setCodeExpirationMinutes(15);
        emailService = new EmailService(properties, emailClient, mock(RegistrationAuditService.class));
    }

    private EmailMessage sent() {
        ArgumentCaptor<EmailMessage> message = ArgumentCaptor.forClass(EmailMessage.class);
        verify(emailClient).beginSend(message.capture());
        return message.getValue();
    }

    @Test
    void aReminderSaysWhoItIsFromAndWhyItCame() {
        emailService.sendTrainerReminder("casey@example.com", "Riley");
        assertThat(sent().getSubject()).isEqualTo("Riley sent you a reminder");
        assertThat(sent().getBodyHtml()).contains("because Riley trains you on Huddle")
                .contains("https://app.example.com/app/log")
                .contains("https://app.example.com/app/settings/reminders").doesNotContain("{{");
    }

    @Test
    void aNewRoutineLinksToTheRoutinesTabAndEscapesBothNames() {
        emailService.sendRoutineAssigned("casey@example.com", "<b>Riley</b>", "Legs & Core");
        assertThat(sent().getSubject()).isEqualTo("New routine from <b>Riley</b>");
        assertThat(sent().getBodyHtml()).contains("Legs &amp; Core is ready on your Routines tab.")
                .contains("https://app.example.com/app/routines").doesNotContain("<b>Riley</b>");
        assertThat(sent().getBodyPlainText()).startsWith("Legs & Core is ready").doesNotContain("&amp;");
    }

    @Test
    void aNewProgramLinksToLogWhereItsNextWorkoutIs() {
        emailService.sendProgramAssigned("casey@example.com", "Riley", "Strong & Fit");
        assertThat(sent().getSubject()).isEqualTo("New program from Riley");
        assertThat(sent().getBodyHtml()).contains("Strong &amp; Fit is ready on your Log tab.").contains("https://app.example.com/app/log");
    }
}
