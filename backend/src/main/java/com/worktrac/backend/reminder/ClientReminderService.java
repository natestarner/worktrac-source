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
import com.worktrac.backend.ratelimit.ClientReminderLimiter;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Optional;

/**
 * What a trainer (or an assistant) can tell a client between sessions: a reminder to train, from the
 * roster, and that a routine was just put on their list.
 *
 * <p>Both go to the client's OWN login, so a client without one can't be told anything. Neither carries
 * words the trainer typed: this is a nudge, not messaging.
 */
@Service
public class ClientReminderService {

    private final PersonService personService;
    private final PersonRepository personRepository;
    private final AccountMembershipRepository memberships;
    private final SubscriptionService subscriptions;
    private final ClientReminderLimiter limiter;
    private final ClientReminderDelivery delivery;

    public ClientReminderService(PersonService personService, PersonRepository personRepository,
                                 AccountMembershipRepository memberships, SubscriptionService subscriptions,
                                 ClientReminderLimiter limiter, ClientReminderDelivery delivery) {
        this.personService = personService;
        this.personRepository = personRepository;
        this.memberships = memberships;
        this.subscriptions = subscriptions;
        this.limiter = limiter;
        this.delivery = delivery;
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
        if (!limiter.tryReminder(client.getId())) {
            throw new TooManyRequestsException(
                    client.getName() + " already got a reminder in the last day. Try again tomorrow.");
        }
        giveBackIfRolledBack(() -> limiter.giveBackReminder(client.getId()));
        delivery.enqueue(new ClientReminderEvent(login.getUser().getId(), login.getUser().getEmail(),
                client.getId(), trainerName(access), null));
    }

    /**
     * A routine was copied onto {@code client}'s list and the trainer asked to let them know. Call it in
     * the copy's transaction, after its write guard.
     *
     * <p>⚠️ Never throws a refusal: the copy is the point, and the client may have no login, or have
     * been told about another routine a minute ago.
     */
    public void routineAssigned(AccountAccess access, Person client, String routineName) {
        Optional<AccountMembership> login = loginToTell(access, client);
        if (login.isEmpty()
                || !subscriptions.has(access.accountId(), PlanFeature.CLIENT_REMINDERS)
                || !limiter.tryAssigned(client.getId())) {
            return;
        }
        giveBackIfRolledBack(() -> limiter.giveBackAssigned(client.getId()));
        delivery.enqueue(new ClientReminderEvent(login.get().getUser().getId(), login.get().getUser().getEmail(),
                client.getId(), trainerName(access), routineName));
    }

    private Optional<AccountMembership> loginToTell(AccountAccess access, Person client) {
        return memberships.findByAccount_IdAndPerson_Id(access.accountId(), client.getId())
                .filter(login -> !login.getUser().getId().equals(access.userId()));
    }

    /** Whoever is signed in, by their own name: an assistant's reminder is from the assistant. */
    private String trainerName(AccountAccess access) {
        return Optional.ofNullable(access.selfPersonId())
                .flatMap(id -> personRepository.findByIdAndAccount_Id(id, access.accountId()))
                .map(Person::getName)
                .orElse("Your trainer");
    }

    private static void giveBackIfRolledBack(Runnable giveBack) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_ROLLED_BACK) {
                    giveBack.run();
                }
            }
        });
    }
}
