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

/**
 * What the invitation to follow a family routine SAYS (phase 6). It goes to the invited person's
 * own login, so it talks to them as "you" and never names them: "started Legs for Max and picked
 * you", sent to Max, read as two different people (Nate, Dec 16).
 */
class EmailServiceRoutineInviteTest {

    private static final String RECIPIENT = "max@example.com";
    private static final String FOLLOW_URL = "https://app.example.com/app/follow/abc?person=7";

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

    private EmailMessage sent(String starter, String routine) {
        emailService.sendRoutineInvite(RECIPIENT, starter, routine, FOLLOW_URL);
        ArgumentCaptor<EmailMessage> message = ArgumentCaptor.forClass(EmailMessage.class);
        verify(emailClient).beginSend(message.capture());
        return message.getValue();
    }

    @Test
    void speaksToTheInvitedPersonAsYou() {
        EmailMessage message = sent("Nate", "Saturday Circuit");

        assertThat(message.getSubject()).isEqualTo("Nate started Saturday Circuit");
        assertThat(message.getBodyHtml())
                .contains("Nate just started Saturday Circuit and wants you to do it together.")
                .contains("Follow along on your own phone: you'll see each step and the timer as Nate runs it.")
                .contains("Follow along")
                .contains(FOLLOW_URL)
                .doesNotContain("picked you")
                .doesNotContain("pauses");
    }

    @Test
    void thePlainPartSaysTheSameAndEndsWithTheLink() {
        EmailMessage message = sent("Nate", "Legs & Core");

        assertThat(message.getBodyPlainText())
                .startsWith("Nate just started Legs & Core and wants you to do it together.")
                .doesNotContain("&amp;")
                .endsWith(FOLLOW_URL);
    }

    @Test
    void namesAreEscapedAndAMissingStarterIsSomeone() {
        assertThat(sent("<b>Dad</b>", "<script>x</script>").getBodyHtml())
                .doesNotContain("<b>Dad</b>").doesNotContain("<script>")
                .contains("&lt;b&gt;Dad&lt;/b&gt; just started &lt;script&gt;x&lt;/script&gt;");
        setUp();
        assertThat(sent(" ", null).getSubject()).isEqualTo("Someone started a routine");
    }
}
