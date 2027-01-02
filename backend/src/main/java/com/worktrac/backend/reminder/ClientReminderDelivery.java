package com.worktrac.backend.reminder;

import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.outbox.Outbox;
import com.worktrac.backend.outbox.OutboxHandler;
import com.worktrac.backend.outbox.OutboxHandlerProvider;
import com.worktrac.backend.push.PushDelivery;
import com.worktrac.backend.push.PushSender;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;

/**
 * Sends what {@link ClientReminderService} enqueues, the way an invitation to follow a routine goes
 * ({@code RoutineInviteDelivery}): a push to the client's phones, or an email when there is none that
 * will take it. Never both.
 */
@Component
public class ClientReminderDelivery implements OutboxHandlerProvider {

    private static final Logger log = LoggerFactory.getLogger(ClientReminderDelivery.class);

    static final String PUSH = "client.reminder-push";
    static final String EMAIL = "client.reminder-email";

    /** A phone that was off all day still hears about it; one that was off all week doesn't. */
    static final Duration EXPIRES_AFTER = Duration.ofHours(12);

    private final Outbox outbox;
    private final PushDelivery pushDelivery;
    private final EmailService emailService;

    public ClientReminderDelivery(Outbox outbox, PushDelivery pushDelivery, EmailService emailService) {
        this.outbox = outbox;
        this.pushDelivery = pushDelivery;
        this.emailService = emailService;
    }

    /** Call inside the transaction that decided to send it. */
    void enqueue(ClientReminderEvent event) {
        outbox.enqueue(pushDelivery.canReach(event.userId()) ? PUSH : EMAIL, event);
    }

    @Override
    public List<OutboxHandler<?>> outboxHandlers() {
        return List.of(
                new OutboxHandler<>(PUSH, ClientReminderEvent.class, this::push,
                        (event, reason) -> {
                            log.warn("Gave up pushing a client reminder to user {}: {}; emailing instead",
                                    event.userId(), reason);
                            emailQuietly(event);
                        }),
                new OutboxHandler<>(EMAIL, ClientReminderEvent.class, this::email,
                        (event, reason) -> log.error("Gave up emailing a client reminder to user {}: {}",
                                event.userId(), reason)));
    }

    void push(ClientReminderEvent event) {
        if (!pushDelivery.send(event.userId(), messageFor(event))) {
            email(event);
        }
    }

    void email(ClientReminderEvent event) {
        if (event.email() == null || event.email().isBlank()) {
            return;
        }
        if (event.isRoutine()) {
            emailService.sendRoutineAssigned(event.email(), event.trainerName(), event.routineName());
        } else if (event.isProgram()) {
            emailService.sendProgramAssigned(event.email(), event.trainerName(), event.programName());
        } else {
            emailService.sendTrainerReminder(event.email(), event.trainerName());
        }
    }

    private void emailQuietly(ClientReminderEvent event) {
        try {
            email(event);
        } catch (RuntimeException e) {
            log.error("Could not email a client reminder to user {} after the push failed", event.userId(), e);
        }
    }

    // ⚠️ The reminder's two lines are also what the trainer is shown before sending
    // (RemindClientModal.jsx). Change both together.
    PushSender.PushMessage messageFor(ClientReminderEvent event) {
        if (event.isRoutine()) {
            return new PushSender.PushMessage(
                    "New routine from " + event.trainerName(),
                    event.routineName() + " is ready on your Routines tab.",
                    "/app/routines",
                    "assigned-" + event.personId(),
                    EXPIRES_AFTER);
        }
        if (event.isProgram()) {
            return new PushSender.PushMessage(
                    "New program from " + event.trainerName(),
                    event.programName() + " is ready on your Log tab.",
                    "/app/log",
                    "assigned-" + event.personId(),
                    EXPIRES_AFTER);
        }
        return new PushSender.PushMessage(
                event.trainerName() + " sent you a reminder",
                "Ready for a workout? Open Huddle to get started.",
                "/app/log",
                "reminder-" + event.personId(),
                EXPIRES_AFTER);
    }
}
