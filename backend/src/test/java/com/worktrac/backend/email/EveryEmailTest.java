package com.worktrac.backend.email;

import com.azure.communication.email.EmailClient;
import com.azure.communication.email.models.EmailMessage;
import com.azure.communication.email.models.EmailSendResult;
import com.azure.communication.email.models.EmailSendStatus;
import com.azure.core.util.polling.LongRunningOperationStatus;
import com.azure.core.util.polling.PollResponse;
import com.azure.core.util.polling.SyncPoller;
import com.worktrac.backend.account.AccountDeletedEvent;
import com.worktrac.backend.aiconnect.AiAppConnectedEvent;
import com.worktrac.backend.billing.BillingPlan;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import com.worktrac.backend.user.EmailChangedEvent;
import com.worktrac.backend.user.SecurityNoticeEvent;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.mockito.ArgumentCaptor;

import java.io.IOException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Every email Huddle sends, with the longest names a household can type, against the rules that keep one
 * from scrolling sideways on a phone or breaking in Gmail.
 *
 * <p>Six of the seven designs had a card fixed at 600px and scrolled sideways: the first fix (2026-12-03)
 * reached only the email that was reported (Nate, 2026-12-26). So this covers all of them, and
 * {@link #everySendMethodIsHere} fails when {@link EmailService} gains one this doesn't know.
 * {@code e2e/tests/emails-fit-a-phone.spec.ts} measures the same templates in a browser.
 *
 * <p>To look at them: {@code EMAIL_SAMPLES_DIR=/some/dir} writes each one there as an .html file.
 */
class EveryEmailTest {

    private static final String TO = "person@example.com";
    private static final Instant AT = Instant.parse("2026-11-21T15:04:00Z");
    // 100 characters with nowhere to break, and markup that must never reach the page.
    private static final String LONG = "<b>Montgomery&'\"" + "Fitzgerald".repeat(8);
    private static final String LONG_ADDRESS = "maximiliana.montgomery-fitzgerald.".repeat(3) + "@strength-and-conditioning.example.com";
    private static final String LONG_URL = "https://app.example.com/join?i=12&t=" + "Ab3".repeat(40);

    // Named "method" or "method, which case".
    private static Map<String, Consumer<EmailService>> everyEmail() {
        Map<String, Consumer<EmailService>> all = new LinkedHashMap<>();
        all.put("sendVerificationCode", s -> s.sendVerificationCode(TO, "482917"));
        all.put("sendRegistrationSuccess", s -> s.sendRegistrationSuccess(TO));
        all.put("sendPasswordResetCode", s -> s.sendPasswordResetCode(TO, "482917"));
        all.put("sendPasswordResetSuccess", s -> s.sendPasswordResetSuccess(TO));
        all.put("sendEmailChangeCode", s -> s.sendEmailChangeCode(TO, "482917"));
        all.put("sendMembershipInvite, new to Huddle",
                s -> s.sendMembershipInvite(TO, LONG, LONG, "household", LONG, LONG_URL, false));
        all.put("sendMembershipInvite, has a login",
                s -> s.sendMembershipInvite(TO, LONG, LONG, "practice", LONG, LONG_URL, true));
        all.put("sendAddedToHousehold", s -> s.sendAddedToHousehold(TO, LONG, LONG, LONG));
        all.put("sendInviteAccepted", s -> s.sendInviteAccepted(TO, LONG_ADDRESS, LONG, LONG));
        all.put("sendLoginRevoked, invitation", s -> s.sendLoginRevoked(TO, LONG, LONG, true, false, "household", false));
        all.put("sendLoginRevoked, login deleted", s -> s.sendLoginRevoked(TO, LONG, LONG, false, true, "practice", false));
        all.put("sendLoginRevoked, person removed", s -> s.sendLoginRevoked(TO, LONG, LONG, false, true, "practice", true));
        for (SecurityNoticeEvent.Kind kind : SecurityNoticeEvent.Kind.values()) {
            all.put("sendSecurityNotice, " + kind,
                    s -> s.sendSecurityNotice(SecurityNoticeEvent.of(TO, kind, "Google", AT)));
        }
        EmailChangedEvent changed = new EmailChangedEvent(12L, TO, LONG_ADDRESS, "Ab3".repeat(40), AT.toEpochMilli());
        all.put("sendEmailChangedNotice", s -> s.sendEmailChangedNotice(changed));
        all.put("sendEmailChangedConfirmation", s -> s.sendEmailChangedConfirmation(changed));
        for (AccountDeletedEvent.Billing billing : AccountDeletedEvent.Billing.values()) {
            all.put("sendAccountDeleted, " + billing, s -> s.sendAccountDeleted(
                    new AccountDeletedEvent(TO, LONG, AT.toEpochMilli(), true, false, billing)));
        }
        all.put("sendAccountDeleted, by its owner", s -> s.sendAccountDeleted(
                new AccountDeletedEvent(TO, LONG, AT.toEpochMilli(), false, true, AccountDeletedEvent.Billing.NONE)));
        all.put("sendAiAppConnected", s -> s.sendAiAppConnected(
                new AiAppConnectedEvent(TO, LONG, "LOCAL", LONG, List.of(LONG, LONG, LONG), AT.toEpochMilli())));
        all.put("sendRoutineInvite", s -> s.sendRoutineInvite(TO, LONG, LONG, LONG_URL));
        all.put("sendTrainerReminder", s -> s.sendTrainerReminder(TO, LONG));
        all.put("sendRoutineAssigned", s -> s.sendRoutineAssigned(TO, LONG, LONG));
        all.put("sendProgramAssigned", s -> s.sendProgramAssigned(TO, LONG, LONG));
        all.put("sendPlusWelcome, PLUS", s -> s.sendPlusWelcome(TO, BillingPlan.PLUS));
        all.put("sendPlusWelcome, PRO", s -> s.sendPlusWelcome(TO, BillingPlan.PRO));
        all.put("sendBillingNotice", s -> s.sendBillingNotice(TO, LONG, LONG));
        return all;
    }

    // Plain text on purpose, so there is nothing to lay out (see its comment).
    private static final String PLAIN_TEXT_ONLY = "sendAdminAlert";

    @Test
    void everySendMethodIsHere() {
        List<String> sends = Arrays.stream(EmailService.class.getDeclaredMethods())
                .filter(m -> Modifier.isPublic(m.getModifiers()) && !m.isSynthetic())
                .map(Method::getName).filter(name -> name.startsWith("send")).distinct().toList();
        List<String> covered = Stream.concat(Stream.of(PLAIN_TEXT_ONLY),
                everyEmail().keySet().stream().map(name -> name.split(",")[0])).distinct().toList();
        assertThat(covered).as("add the new email to everyEmail()").containsExactlyInAnyOrderElementsOf(sends);
    }

    @TestFactory
    Stream<DynamicTest> everyEmailFitsAPhoneAndSurvivesAMailApp() {
        return everyEmail().entrySet().stream().map(email -> DynamicTest.dynamicTest(email.getKey(), () -> {
            EmailMessage message = sent(email.getValue());
            String html = message.getBodyHtml();
            save(email.getKey(), html);

            // One frame, filled in completely, whose card is as wide as the screen up to 560px.
            assertThat(html).contains("class=\"email-card\" style=\"width:100%;max-width:560px;").doesNotContain("{{");
            // A fixed width wider than the narrowest phone's card pushes the page sideways. Outlook's own
            // block is a comment to everybody else, and max-width only ever makes a thing narrower.
            String shown = html.replaceAll("(?s)<!--.*?-->", "").replaceAll("max-width", "");
            assertThat(widest(shown)).as("the widest fixed width").isLessThanOrEqualTo(248);
            // Nothing holds a long name or address on one line: only each half of a code.
            assertThat(shown).contains("word-break:break-word;overflow-wrap:anywhere");
            assertThat(shown.split("nowrap", -1).length - 1).isLessThanOrEqualTo(shown.contains("482") ? 2 : 0);
            // Gmail strips `transform` (a checkmark built from one arrived as an "L", 2026-11-13).
            assertThat(Pattern.compile("(?<![-\\w])transform\\s*:").matcher(shown).find()).isFalse();
            // Typed names are text, never markup, in the page; and never escaped in the plain part.
            assertThat(html).doesNotContain("<b>Montgomery");
            assertThat(message.getBodyPlainText()).isNotBlank().doesNotContain("&amp;").doesNotContain("<br>");
        }));
    }

    private static int widest(String html) {
        Matcher width = Pattern.compile("width(?:=\"|:\\s*)(\\d+)(?:px|\")").matcher(html);
        int widest = 0;
        while (width.find()) {
            widest = Math.max(widest, Integer.parseInt(width.group(1)));
        }
        return widest;
    }

    private static void save(String name, String html) throws IOException {
        String dir = System.getenv("EMAIL_SAMPLES_DIR");
        if (dir != null) {
            Files.createDirectories(Path.of(dir));
            Files.writeString(Path.of(dir, name.replaceAll("[^A-Za-z]+", "-") + ".html"), html);
        }
    }

    @SuppressWarnings("unchecked")
    private static EmailMessage sent(Consumer<EmailService> email) {
        EmailClient client = mock(EmailClient.class);
        SyncPoller<EmailSendResult, EmailSendResult> poller = mock(SyncPoller.class);
        when(client.beginSend(any(EmailMessage.class))).thenReturn(poller);
        when(poller.waitUntil(EmailService.SEND_TIMEOUT, LongRunningOperationStatus.SUCCESSFULLY_COMPLETED))
                .thenReturn(new PollResponse<>(LongRunningOperationStatus.SUCCESSFULLY_COMPLETED,
                        new EmailSendResult("msg-1", EmailSendStatus.SUCCEEDED, null)));
        EmailProperties properties = new EmailProperties();
        properties.setSenderAddress("DoNotReply@example.com");
        properties.setAppUrl("https://app.example.com/app/log");
        properties.setCodeExpirationMinutes(15);
        email.accept(new EmailService(properties, client, mock(RegistrationAuditService.class)));

        ArgumentCaptor<EmailMessage> message = ArgumentCaptor.forClass(EmailMessage.class);
        verify(client).beginSend(message.capture());
        return message.getValue();
    }
}
