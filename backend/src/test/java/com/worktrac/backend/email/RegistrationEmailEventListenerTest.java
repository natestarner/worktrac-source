package com.worktrac.backend.email;

import com.worktrac.backend.account.AccountDeletedEvent;
import com.worktrac.backend.membership.MembershipRevokedEvent;
import com.worktrac.backend.outbox.Outbox;
import com.worktrac.backend.support.OutboxTestSupport;
import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import com.worktrac.backend.user.RegistrationConfirmedEvent;
import com.worktrac.backend.user.VerificationCodeIssuedEvent;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

// Pure unit tests (no Spring context) for the conflation bug fixed alongside the
// AsyncConfig.CallerRunsPolicy change: a failure while persisting the *audit row itself* must
// never be misreported as the email having failed to send, since the send may have genuinely
// succeeded. Runs the listener's outbox handlers directly and synchronously, as one outbox attempt
// (OutboxTestSupport) -- the outbox only decides when and on which replica they run, not the
// send-and-record logic, which is exactly what's under test here.
class RegistrationEmailEventListenerTest {

    @Test
    void aSendFailureIsRecordedAsFailedWithTheReason() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));

        doThrow(new RuntimeException("ACS send did not succeed: status=FAILED code=Throttled"))
                .when(emailService).sendVerificationCode("a@example.com", "123456");

        OutboxTestSupport.deliver(listener, new VerificationCodeIssuedEvent("a@example.com", "123456"));

        verify(auditService).record(eq("a@example.com"), eq(RegistrationEventType.VERIFICATION_EMAIL_FAILED),
                any(), isNull(), isNull());
        verify(auditService, never()).record(eq("a@example.com"), eq(RegistrationEventType.VERIFICATION_EMAIL_SENT),
                any(), any(), any());
    }

    @Test
    void aSuccessfulSendIsRecordedAsSentWithTheMessageId() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));

        when(emailService.sendVerificationCode("b@example.com", "654321")).thenReturn("msg-42");

        OutboxTestSupport.deliver(listener, new VerificationCodeIssuedEvent("b@example.com", "654321"));

        verify(auditService).record("b@example.com", RegistrationEventType.VERIFICATION_EMAIL_SENT, null, null,
                "msg-42");
        verify(auditService, never()).record(eq("b@example.com"),
                eq(RegistrationEventType.VERIFICATION_EMAIL_FAILED), any(), any(), any());
    }

    // The bug this guards against: the send genuinely succeeds, but the SUCCESS audit-write
    // itself throws (e.g. a transient DB hiccup at that exact moment). Before the fix, this
    // exception was caught by the same catch block that handles a real send failure, silently
    // misreporting a successfully-delivered email as VERIFICATION_EMAIL_FAILED -- which, worse,
    // would also have falsely triggered an admin "send failure" alert for an email that actually
    // went out fine. The correct behavior is that neither a SENT nor a FAILED row must be forced
    // through incorrectly; the failure to record is only logged.
    @Test
    void aFailureToPersistTheSentAuditRowIsNotMisreportedAsAFailedSend() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));

        when(emailService.sendVerificationCode("c@example.com", "111111")).thenReturn("msg-99");
        doThrow(new RuntimeException("DB hiccup"))
                .when(auditService).record("c@example.com", RegistrationEventType.VERIFICATION_EMAIL_SENT, null,
                        null, "msg-99");

        // Must not throw out of the listener method itself.
        OutboxTestSupport.deliver(listener, new VerificationCodeIssuedEvent("c@example.com", "111111"));

        verify(auditService, never()).record(eq("c@example.com"),
                eq(RegistrationEventType.VERIFICATION_EMAIL_FAILED), any(), any(), any());
    }

    @Test
    void registrationSuccessEmailFailureIsRecordedSeparatelyFromVerificationEmail() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));

        doThrow(new RuntimeException("ACS unavailable")).when(emailService).sendRegistrationSuccess("d@example.com");

        OutboxTestSupport.deliver(listener, new RegistrationConfirmedEvent("d@example.com"));

        verify(auditService).record(eq("d@example.com"), eq(RegistrationEventType.SUCCESS_EMAIL_FAILED), any(),
                isNull(), isNull());
    }

    // Duet loop 3, round 1's F1: the email telling somebody their login was deleted is the last
    // thing that knows the address. Its audit row must not put it back on the Activity tab after the
    // deletion blanked every other row; it is still written, without the address.
    @Test
    void theRevokeEmailToADeletedLoginIsAuditedWithoutItsAddress() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));
        when(emailService.sendLoginRevoked("gone@example.com", "Riley's Practice", "Riley", false, true,
                "practice", false)).thenReturn("msg-gone");

        OutboxTestSupport.deliver(listener, new MembershipRevokedEvent("gone@example.com", "Riley's Practice",
                "Riley", false, true, "practice", false));

        verify(emailService).sendLoginRevoked("gone@example.com", "Riley's Practice", "Riley", false, true,
                "practice", false);
        verify(auditService).record("", RegistrationEventType.MEMBER_REVOKED_EMAIL_SENT, null, null, "msg-gone");
        verify(auditService, never()).record(eq("gone@example.com"), any(), any(), any(), any());
    }

    @Test
    void theRevokeEmailToALoginThatRemainsKeepsItsAddress() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));
        when(emailService.sendLoginRevoked(any(), any(), any(), eq(false), eq(false), any(), eq(false))).thenReturn("msg-kept");

        OutboxTestSupport.deliver(listener, new MembershipRevokedEvent("kept@example.com", "Pat's Household",
                "Pat", false, false, "household", false));

        verify(auditService).record("kept@example.com", RegistrationEventType.MEMBER_REVOKED_EMAIL_SENT, null, null,
                "msg-kept");
    }

    @Test
    void aFailedRevokeEmailToADeletedLoginIsAuditedWithoutItsAddressToo() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));
        doThrow(new RuntimeException("ACS down")).when(emailService)
                .sendLoginRevoked(any(), any(), any(), eq(false), eq(true), any(), eq(false));

        OutboxTestSupport.deliver(listener, new MembershipRevokedEvent("gone2@example.com", "Riley's Practice",
                "Riley", false, true, "practice", false));

        verify(auditService).record(eq(""), eq(RegistrationEventType.MEMBER_REVOKED_EMAIL_FAILED), any(), isNull(),
                isNull());
        verify(auditService, never()).record(eq("gone2@example.com"), any(), any(), any(), any());
    }

    @Test
    void theHouseholdDeletedEmailForgetsALoginTheDeletionRemoved() {
        EmailService emailService = mock(EmailService.class);
        RegistrationAuditService auditService = mock(RegistrationAuditService.class);
        RegistrationEmailEventListener listener = new RegistrationEmailEventListener(emailService, auditService,
                mock(Outbox.class));

        OutboxTestSupport.deliver(listener, new AccountDeletedEvent("gone3@example.com", "Home", 0L, false, false,
                AccountDeletedEvent.Billing.NONE));
        OutboxTestSupport.deliver(listener, new AccountDeletedEvent("stays@example.com", "Home", 0L, false, true,
                AccountDeletedEvent.Billing.NONE));

        verify(auditService, never()).record(eq("gone3@example.com"), any(), any(), any(), any());
        verify(auditService).record(eq(""), eq(RegistrationEventType.ACCOUNT_DELETED_EMAIL_SENT), any(), any(), any());
        verify(auditService).record(eq("stays@example.com"), eq(RegistrationEventType.ACCOUNT_DELETED_EMAIL_SENT),
                any(), any(), any());
    }
}
