package com.worktrac.backend.reminder;

import com.worktrac.backend.billing.PlanFeature;
import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.person.PersonService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

/**
 * What a trainer (or an assistant) can tell a client between sessions: a reminder to train, from the
 * roster, and that a routine was just put on their list.
 *
 * <p>Both go to the client's OWN login, so a client without one can't be told anything. Neither carries
 * words the trainer typed: this is a nudge, not messaging.
 *
 * <p>How often is per CLIENT, on their membership, so a trainer and an assistant share it: what it protects
 * is the person receiving them.
 */
@Service
public class ClientReminderService {

    /** Not 24: a trainer who sends one each morning would be refused for being ten minutes earlier. */
    static final Duration REMINDER_EVERY = Duration.ofHours(20);
    /** Building a program is several copies in a row, and one "you have a new routine" says it. */
    static final Duration ROUTINE_NOTICE_EVERY = Duration.ofHours(1);

    private final PersonService personService;
    private final PersonRepository personRepository;
    private final AccountMembershipRepository memberships;
    private final SubscriptionService subscriptions;
    private final ClientReminderDelivery delivery;
    private final Clock clock;

    public ClientReminderService(PersonService personService, PersonRepository personRepository,
                                 AccountMembershipRepository memberships, SubscriptionService subscriptions,
                                 ClientReminderDelivery delivery, Clock clock) {
        this.personService = personService;
        this.personRepository = personRepository;
        this.memberships = memberships;
        this.subscriptions = subscriptions;
        this.delivery = delivery;
        this.clock = clock;
    }

    /** The roster's reminder. Every refusal is worded for the trainer, who sees it as it is. */
    @Transactional
    public void remind(AccountAccess access, Long personId) {
        Person client = personService.requireWritablePerson(personId, access);
        if (!subscriptions.has(access.accountId(), PlanFeature.CLIENT_REMINDERS)) {
            throw new ConflictException("Reminders are part of Huddle Pro.");
        }
        AccountMembership login = loginToTell(access, client)
                .orElseThrow(() -> new ConflictException(access.isSelf(client.getId())
                        ? "You can't send yourself a reminder."
                        : client.getName() + " needs their own login before you can send a reminder."));
        if (login.isTrainerMessagesOff()) {
            throw new ConflictException(client.getName() + " has turned off trainer reminders.");
        }
        Instant now = clock.instant();
        if (memberships.claimReminder(login.getId(), now, now.minus(REMINDER_EVERY)) == 0) {
            throw new TooManyRequestsException(
                    client.getName() + " already got a reminder in the last day. Try again tomorrow.");
        }
        delivery.enqueue(new ClientReminderEvent(login.getUser().getId(), login.getUser().getEmail(),
                client.getId(), trainerName(access), null, null));
    }

    /**
     * A routine was copied onto {@code client}'s list and the trainer asked to let them know. Call it in
     * the copy's transaction, after its write guard.
     *
     * <p>⚠️ Never throws a refusal: the copy is the point, and the client may have no login, have
     * turned these off, or have been told about another routine a minute ago.
     */
    public void routineAssigned(AccountAccess access, Person client, String routineName) {
        assigned(access, client, routineName, null);
    }

    /** The same for a program started for {@code client}. */
    public void programAssigned(AccountAccess access, Person client, String programName) {
        assigned(access, client, null, programName);
    }

    private void assigned(AccountAccess access, Person client, String routineName, String programName) {
        Optional<AccountMembership> login = loginToTell(access, client);
        if (login.isEmpty() || login.get().isTrainerMessagesOff()
                || !subscriptions.has(access.accountId(), PlanFeature.CLIENT_REMINDERS)) {
            return;
        }
        Instant now = clock.instant();
        if (memberships.claimRoutineNotice(login.get().getId(), now, now.minus(ROUTINE_NOTICE_EVERY)) == 0) {
            return;
        }
        delivery.enqueue(new ClientReminderEvent(login.get().getUser().getId(), login.get().getUser().getEmail(),
                client.getId(), trainerName(access), routineName, programName));
    }

    private Optional<AccountMembership> loginToTell(AccountAccess access, Person client) {
        return memberships.findByAccount_IdAndPerson_Id(access.accountId(), client.getId())
                .filter(login -> !login.getUser().getId().equals(access.userId()));
    }

    /** Whoever is signed in, by their own name: an assistant's reminder is from the assistant. */
    public String trainerName(AccountAccess access) {
        return Optional.ofNullable(access.selfPersonId())
                .flatMap(id -> personRepository.findByIdAndAccount_Id(id, access.accountId()))
                .map(Person::getName)
                .orElse("Your trainer");
    }

    /** Whether this login hears from its trainer here. Its own answer; nobody else may set it. */
    @Transactional(readOnly = true)
    public boolean wantsMessages(AccountAccess access) {
        return memberships.findByAccount_IdAndUser_Id(access.accountId(), access.userId())
                .map(login -> !login.isTrainerMessagesOff())
                .orElse(true);
    }

    @Transactional
    public void setWantsMessages(AccountAccess access, boolean on) {
        memberships.setTrainerMessagesOff(access.accountId(), access.userId(), !on);
    }
}
