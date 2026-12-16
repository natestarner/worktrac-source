package com.worktrac.backend.routinegroup;

import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.outbox.Outbox;
import com.worktrac.backend.outbox.OutboxHandler;
import com.worktrac.backend.outbox.OutboxHandlerProvider;
import com.worktrac.backend.push.PushDevice;
import com.worktrac.backend.push.PushDeviceRepository;
import com.worktrac.backend.push.PushDeviceService;
import com.worktrac.backend.push.PushSender;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Sends the invitations {@link RoutineGroupService} enqueues, through the outbox: each commits with
 * the member row that records it, survives the replica, and is retried with backoff.
 *
 * <p>A push goes to every phone the login registered. If none is left that will take it (every
 * token dead, or the login's phones all gone since the invite was decided) the invitation goes by
 * email instead, and also when the outbox gives up on the push. A push some phone accepted is the
 * whole job: nobody gets both.
 */
@Component
public class RoutineInviteDelivery implements OutboxHandlerProvider {

    private static final Logger log = LoggerFactory.getLogger(RoutineInviteDelivery.class);

    static final String PUSH = "routine.invite-push";
    static final String EMAIL = "routine.invite-email";

    private final Outbox outbox;
    private final PushSender pushSender;
    private final PushDeviceRepository devices;
    private final PushDeviceService deviceService;
    private final EmailService emailService;

    public RoutineInviteDelivery(Outbox outbox, PushSender pushSender, PushDeviceRepository devices,
                                 PushDeviceService deviceService, EmailService emailService) {
        this.outbox = outbox;
        this.pushSender = pushSender;
        this.devices = devices;
        this.deviceService = deviceService;
        this.emailService = emailService;
    }

    /** Which way an invitation to this login goes, decided as it is enqueued. */
    String channelFor(Long userId) {
        return pushSender.isConfigured() && devices.existsByUserId(userId) ? "push" : "email";
    }

    /** Call inside the transaction that records the invitation. */
    void enqueue(RoutineInviteEvent event, String channel) {
        outbox.enqueue("push".equals(channel) ? PUSH : EMAIL, event);
    }

    @Override
    public List<OutboxHandler<?>> outboxHandlers() {
        return List.of(
                new OutboxHandler<>(PUSH, RoutineInviteEvent.class, this::push,
                        (event, reason) -> {
                            log.warn("Gave up pushing a routine invitation to user {}: {}; emailing instead",
                                    event.userId(), reason);
                            emailQuietly(event);
                        }),
                new OutboxHandler<>(EMAIL, RoutineInviteEvent.class, this::email,
                        (event, reason) -> log.error("Gave up emailing a routine invitation to user {}: {}",
                                event.userId(), reason)));
    }

    void push(RoutineInviteEvent event) throws Exception {
        if (!pushSender.isConfigured()) {
            email(event);
            return;
        }
        PushSender.PushMessage message = messageFor(event);
        boolean sent = false;
        RuntimeException retry = null;
        for (PushDevice device : devices.findByUserId(event.userId())) {
            try {
                if (pushSender.send(device.getToken(), message) == PushSender.Result.SENT) {
                    sent = true;
                } else {
                    deviceService.forgetDead(device.getToken());
                }
            } catch (PushSender.PushException e) {
                retry = e;
            }
        }
        if (sent) {
            return;
        }
        if (retry != null) {
            throw retry;
        }
        email(event);
    }

    void email(RoutineInviteEvent event) throws Exception {
        if (event.email() == null || event.email().isBlank()) {
            return;
        }
        emailService.sendRoutineInvite(event.email(), event.starterName(), event.personName(), event.routineName(),
                emailService.followUrl(event.groupKey(), event.personId()));
    }

    private void emailQuietly(RoutineInviteEvent event) {
        try {
            email(event);
        } catch (Exception e) {
            log.error("Could not email a routine invitation to user {} after the push failed", event.userId(), e);
        }
    }

    PushSender.PushMessage messageFor(RoutineInviteEvent event) {
        String who = event.starterName() == null || event.starterName().isBlank() ? "Someone" : event.starterName();
        String routine = event.routineName() == null ? "a routine" : event.routineName();
        return new PushSender.PushMessage(
                who + " started " + routine,
                "Tap to follow along on your phone.",
                "/app/follow/" + event.groupKey() + "?person=" + event.personId(),
                "follow-" + event.groupKey());
    }
}
