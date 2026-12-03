package com.worktrac.backend.email;

import com.azure.communication.email.EmailClient;
import com.azure.communication.email.models.EmailMessage;
import com.azure.communication.email.models.EmailSendResult;
import com.azure.communication.email.models.EmailSendStatus;
import com.azure.core.util.polling.LongRunningOperationStatus;
import com.azure.core.util.polling.PollResponse;
import com.azure.core.util.polling.SyncPoller;
import com.worktrac.backend.aiconnect.AiAppConnectedEvent;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * What "Claude was connected to your Huddle login" SAYS. Like the security notices, the words are
 * the control: which app, whose training, when, how to stop it, and the one remedy that ends a
 * connection somebody else made (a password reset, which ends every AI connection of that login).
 */
class EmailServiceAiAppConnectedTest {

    private static final String RECIPIENT = "person@example.com";
    // 2026-12-02 18:30 UTC
    private static final long AT = Instant.parse("2026-12-02T18:30:00Z").toEpochMilli();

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

    private EmailMessage sent(AiAppConnectedEvent event) {
        emailService.sendAiAppConnected(event);
        ArgumentCaptor<EmailMessage> message = ArgumentCaptor.forClass(EmailMessage.class);
        verify(emailClient).beginSend(message.capture());
        return message.getValue();
    }

    private static AiAppConnectedEvent connected(String app, String kind, List<String> people) {
        return new AiAppConnectedEvent(RECIPIENT, app, kind, "The Starners", people, AT);
    }

    @Test
    void namesTheAppWhoseTrainingAndWhenInUtc() {
        EmailMessage message = sent(connected("Claude", "claude", List.of("Nate", "Leo", "Sam")));

        assertThat(message.getToRecipients()).singleElement()
                .satisfies(r -> assertThat(r.getAddress()).isEqualTo(RECIPIENT));
        assertThat(message.getSubject()).isEqualTo("Claude was connected to your Huddle login");
        assertThat(message.getBodyHtml())
                .contains("Claude can now read the training of Nate, Leo and Sam in The Starners.")
                // The server does not know the reader's zone, so it says UTC rather than guessing.
                .contains("December 2, 2026 at 6:30 PM UTC")
                .contains("can't change anything")
                .contains("App Settings &rarr; Connected AI apps");
    }

    @Test
    void itsRemedyIsAPasswordResetBecauseThatEndsTheConnection() {
        EmailMessage message = sent(connected("ChatGPT", "chatgpt", List.of("Nate")));

        assertThat(message.getSubject()).isEqualTo("ChatGPT was connected to your Huddle login");
        assertThat(message.getBodyHtml())
                .contains("If this wasn't you, reset your password right away with <b>Forgot password?</b>")
                .contains("disconnects every AI app connected from your login");
        // The only link is "Open Huddle": a security email carrying a sign-in link is what phishing copies.
        assertThat(message.getBodyHtml()).contains("Open Huddle").contains("https://app.example.com/app/log");
    }

    @Test
    void oneOrTwoPeopleReadNaturally() {
        assertThat(sent(connected("Claude", "claude", List.of("Nate"))).getBodyHtml())
                .contains("the training of Nate in The Starners.");
        setUp();
        assertThat(sent(connected("Claude", "claude", List.of("Nate", "Leo"))).getBodyHtml())
                .contains("the training of Nate and Leo in The Starners.");
    }

    @Test
    void anAppOnThisComputerNeverNamesItselfInTheHeadingOrSubject() {
        // It chose its own name; standing alone as the subject, "Huddle Security" would read as mail from us.
        EmailMessage message = sent(connected("Huddle Security (on this computer)", "local", List.of("Nate")));

        assertThat(message.getSubject()).isEqualTo("An app on your computer was connected to your Huddle login");
        assertThat(message.getBodyHtml())
                .contains("Huddle Security (on this computer) can now read the training of Nate");
    }

    // Grok is a named app like Claude and ChatGPT: its own name heads the email. An unknown kind
    // (a newer server's app, or a typo) is treated as an app on this computer, never as named.
    @Test
    void grokIsNamedAndAnUnknownKindIsTreatedAsLocal() {
        assertThat(sent(connected("Grok", "grok", List.of("Nate"))).getSubject())
                .isEqualTo("Grok was connected to your Huddle login");
        setUp();
        assertThat(sent(connected("Gemini", "gemini", List.of("Nate"))).getSubject())
                .isEqualTo("An app on your computer was connected to your Huddle login");
    }

    @Test
    void everyNameIsEscaped() {
        EmailMessage message = sent(new AiAppConnectedEvent(RECIPIENT, "<img src=x> (on this computer)", "local",
                "<b>Evil</b> & co", List.of("<script>x</script>", "Leo"), AT));

        assertThat(message.getBodyHtml())
                .doesNotContain("<img src=x>").doesNotContain("<script>").doesNotContain("<b>Evil</b>")
                .contains("&lt;img src=x&gt; (on this computer)")
                .contains("&lt;script&gt;x&lt;/script&gt; and Leo in &lt;b&gt;Evil&lt;/b&gt; &amp; co.");
    }

    @Test
    void thePlainPartCarriesNoMarkup() {
        EmailMessage message = sent(connected("Claude", "claude", List.of("Nate & Co")));

        assertThat(message.getBodyPlainText())
                .doesNotContain("<b>").doesNotContain("<br>").doesNotContain("&rarr;").doesNotContain("&amp;")
                .contains("Claude can now read the training of Nate & Co in The Starners.")
                .contains("App Settings → Connected AI apps")
                .contains("Forgot password?")
                .endsWith("https://app.example.com/app/log");
    }
}
