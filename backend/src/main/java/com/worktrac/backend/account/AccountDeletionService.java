package com.worktrac.backend.account;

import com.worktrac.backend.aiconnect.AiConnectStore;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MembershipInviteRepository;
import com.worktrac.backend.program.ProgramRepository;
import com.worktrac.backend.routine.RoutineRepository;
import com.worktrac.backend.billing.BillingEventRepository;
import com.worktrac.backend.billing.StripeSubscriptionCanceller;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.contact.ContactMessageRepository;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.UnauthorizedException;
import com.worktrac.backend.csvimport.ImportBatchCleanup;
import com.worktrac.backend.exercise.ExerciseRepository;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.tag.TagRepository;
import com.worktrac.backend.identity.ReconfirmationService;
import com.worktrac.backend.identity.UserIdentityRepository;
import com.worktrac.backend.identity.VerifiedIdentity;
import com.worktrac.backend.identity.dto.Reconfirmation;
import com.worktrac.backend.user.PasswordChangeService;
import com.worktrac.backend.user.User;
import com.worktrac.backend.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.ArrayList;
import java.util.List;

// Permanently erases an account and everything under it. Order matters: people must go
// first so the existing DB cascades (routines/routine_exercises, workout_sessions/
// workout_sets, person_exercise -> person_exercise_fields/person_exercise_tags) fire and
// clear the FK rows that still reference this account's exercises
// (routine_exercises.exercise_id, workout_sets.exercise_id have no cascade of their own).
// Tags are account-scoped and cleared explicitly below. Only rows with this exact account_id
// are ever touched -- global/shared library exercises (NULL account_id) are never selected.
@Service
public class AccountDeletionService {

    private static final Logger log = LoggerFactory.getLogger(AccountDeletionService.class);

    private final StripeSubscriptionCanceller stripeSubscriptionCanceller;
    private final SubscriptionRepository subscriptionRepository;
    private final BillingEventRepository billingEventRepository;
    private final ContactMessageRepository contactMessageRepository;
    private final ImportBatchCleanup importBatchCleanup;
    private final PersonRepository personRepository;
    private final ExerciseRepository exerciseRepository;
    private final TagRepository tagRepository;
    private final UserRepository userRepository;
    private final AccountMembershipRepository membershipRepository;
    private final MembershipInviteRepository inviteRepository;
    private final RoutineRepository routineRepository;
    private final ProgramRepository programRepository;
    private final AccountRepository accountRepository;
    private final PasswordEncoder passwordEncoder;
    private final AccountAccessService accountAccessService;
    private final ReconfirmationService reconfirmationService;
    private final UserIdentityRepository identityRepository;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final AiConnectStore aiConnectStore;
    private final LoginDeletionService loginDeletion;

    public AccountDeletionService(AccountMembershipRepository membershipRepository,
                                   MembershipInviteRepository inviteRepository,
                                   RoutineRepository routineRepository, ProgramRepository programRepository,
                                   StripeSubscriptionCanceller stripeSubscriptionCanceller,
                                   SubscriptionRepository subscriptionRepository,
                                   BillingEventRepository billingEventRepository,
                                   ContactMessageRepository contactMessageRepository,
                                   ImportBatchCleanup importBatchCleanup, PersonRepository personRepository,
                                   ExerciseRepository exerciseRepository,
                                   TagRepository tagRepository, UserRepository userRepository,
                                   AccountRepository accountRepository, PasswordEncoder passwordEncoder,
                                  AccountAccessService accountAccessService,
                                  ReconfirmationService reconfirmationService,
                                  UserIdentityRepository identityRepository,
                                  ApplicationEventPublisher events, AiConnectStore aiConnectStore, Clock clock,
                                  LoginDeletionService loginDeletion) {
        this.stripeSubscriptionCanceller = stripeSubscriptionCanceller;
        this.subscriptionRepository = subscriptionRepository;
        this.billingEventRepository = billingEventRepository;
        this.contactMessageRepository = contactMessageRepository;
        this.importBatchCleanup = importBatchCleanup;
        this.personRepository = personRepository;
        this.exerciseRepository = exerciseRepository;
        this.tagRepository = tagRepository;
        this.userRepository = userRepository;
        this.membershipRepository = membershipRepository;
        this.inviteRepository = inviteRepository;
        this.routineRepository = routineRepository;
        this.programRepository = programRepository;
        this.accountRepository = accountRepository;
        this.passwordEncoder = passwordEncoder;
        this.accountAccessService = accountAccessService;
        this.reconfirmationService = reconfirmationService;
        this.identityRepository = identityRepository;
        this.events = events;
        this.aiConnectStore = aiConnectStore;
        this.loginDeletion = loginDeletion;
        this.clock = clock;
    }

    @Transactional
    public void deleteAccount(Long accountId, Long userId, String password) {
        deleteAccount(accountId, userId, password, null);
    }

    @Transactional
    public void deleteAccount(Long accountId, Long userId, String password, Reconfirmation reconfirmation) {
        // Re-authenticate before erasing anything. Typing DELETE proves intent, but only the
        // password proves the person at the keyboard is the account holder -- and the bearer
        // token that got them here is valid for 30 days with no revocation, so on its own it is
        // a weak thing to hang an irreversible, unrecoverable action on.
        //
        // ⚠️ A wrong password is 403, NEVER 401. The session that made this request is fine; the
        // password is a SECOND credential this route asks for. api/client.js reads any 401 on a
        // token-bearing request as "your session expired" and signs the person out, so this used
        // to end their session over a typo in the Delete account box, with no message -- the shape
        // of docs/incidents/2026-09-09-change-password-wrong-current-signs-out.md
        // (backend-core.md, "Error handling"). AccountDeletionTest#wrongPasswordDoesNotDeleteAccount.
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("User no longer exists"));

        // TWO ways to prove it, the password or signing in with a connected Apple/Google account
        // again (ReconfirmationService). The second is the ONLY way for a login with no password.
        // Both refusals of the provider path are 403, never 401: the session is fine, and a 401
        // signs the person out (backend-core.md).
        //
        // A re-confirmation, when sent, is checked first and is sufficient on its own. That order
        // matters for a login with a password AND Apple connected: deleting it needs Apple's code
        // (see revokeAppleIfLinked), so its client re-confirms with Apple, and that must not be
        // ignored because a password field happened to be filled in as well.
        VerifiedIdentity reconfirmed = null;
        boolean passwordGiven = password != null && !password.isBlank();
        if (reconfirmation != null && reconfirmation.isPresent()) {
            reconfirmed = reconfirmationService.require(user, reconfirmation);
        } else if (passwordGiven && user.hasPassword()) {
            if (!passwordEncoder.matches(password, user.getPasswordHash())) {
                log.warn("Refused account deletion for account {}: incorrect password", accountId);
                throw new ForbiddenException("That password is not correct.");
            }
        } else if (!user.hasPassword()) {
            log.warn("Refused account deletion for account {}: no password and no re-confirmation", accountId);
            throw new ForbiddenException("Confirm with Apple or Google to delete your account.",
                    PasswordChangeService.NO_PASSWORD_CODE);
        } else {
            // A password login that sent neither: the 400 the @NotBlank used to give, now that the
            // field is optional for logins that have no password.
            throw new IllegalArgumentException("Enter your password to confirm.");
        }

        // Before anything is deleted: a login with Apple connected must have Huddle's Apple sign-in
        // revoked (App Store requirement). Fails closed with a 503 and deletes nothing.
        reconfirmationService.revokeAppleIfLinked(user,
                reconfirmation == null ? new Reconfirmation(null, null, null, null, null) : reconfirmation,
                reconfirmed);

        // Read the subscription id while its row still exists; the Stripe call itself happens
        // after this transaction commits (see the afterCommit hook below, and
        // StripeSubscriptionCanceller for why that ordering is load-bearing).
        String stripeSubscriptionId = stripeSubscriptionCanceller.pendingCancellation(accountId);
        // An App Store subscription cannot be cancelled by us at all; read it now, record it below.
        String storeStillBilling = stripeSubscriptionCanceller.storeStillBilling(accountId);

        // FIRST: contact_messages holds NO ACTION FKs to accounts, users AND people, so every
        // delete below this line fails with a constraint violation while a submission is still
        // around -- which meant any household that had ever used Contact Us could not delete its
        // account at all. It surfaced as a 503 (DataAccessException) from an irreversible action
        // the person had already confirmed, with no path forward.
        //
        // TestDataCleanupService hit the identical constraint in e2e teardown and already clears
        // this table first; that fix was never carried across to the user-facing path. The two
        // orderings must stay in step.
        contactMessageRepository.deleteByAccountIdIn(List.of(accountId));
        // Billing next: subscriptions has a NO ACTION FK to accounts (see V56), so it must go
        // before the account it points at. billing_events carries a plain account_id column with
        // no FK, but goes here for the same reason -- an erased household leaves nothing behind.
        subscriptionRepository.deleteByAccountIdIn(List.of(accountId));
        billingEventRepository.deleteByAccountIdIn(List.of(accountId));
        // Before people: import_batches has a non-cascading FK to people, and the workout rows
        // it stamped are cleared rather than deleted here. ImportBatchCleanup explains why that
        // is the only order the constraints allow.
        importBatchCleanup.deleteForAccounts(List.of(accountId));
        // AI connections before people and users: ai_connections has NO ACTION FKs to accounts and
        // users (V122), and everything under it -- grants, tokens, usage counts -- cascades from it.
        aiConnectStore.deleteForAccount(accountId);
        // ⚠️ MEMBERSHIPS BEFORE PEOPLE. account_memberships.person_id is a NO ACTION FK to people
        // (V63), so deleting a person out from under a membership fails the whole transaction --
        // and it fails exactly the way the contact_messages ordering above failed: a 503 from an
        // irreversible action the person had already confirmed, with no path forward.
        //
        // The user ids are captured BEFORE the delete, because afterwards there is nothing left to
        // ask which logins this household had.
        List<Long> memberUserIds = membershipRepository.findByAccount_Id(accountId).stream()
                .map(membership -> membership.getUser().getId())
                .distinct()
                .toList();
        // Read now for the deletion emails at the end: both rows are gone by then.
        String accountName = accountRepository.findById(accountId).map(Account::getName).orElse(null);
        List<String> memberEmails = new ArrayList<>();
        for (Long memberUserId : memberUserIds) {
            userRepository.findById(memberUserId).ifPresent(member -> memberEmails.add(member.getEmail()));
        }
        // ⚠️ BEFORE the memberships, people and users below. membership_invites has NO ACTION FKs
        // to accounts, people AND users (V71), so these rows have to be gone first or the deletes
        // that follow fail the constraint -- a 503 from an irreversible action, which is exactly
        // how the same mistake surfaced for account_memberships in V63's release.
        //
        // A bulk JPQL delete, so it executes immediately rather than queueing behind Hibernate's
        // action-queue ordering. That is why this one needs no accompanying flush.
        inviteRepository.deleteByAccountId(accountId);
        membershipRepository.deleteByAccount_Id(accountId);
        // The flush is what makes countByUser_Id below observe those deletes -- Hibernate orders
        // insertions before deletions within a transaction otherwise (the same trap as
        // RegistrationService's pending-registration replace).
        membershipRepository.flush();
        personRepository.deleteByAccount_Id(accountId);
        exerciseRepository.deleteByAccount_Id(accountId);
        tagRepository.deleteByAccount_Id(accountId);
        // Exercises and tags carry created_by_user_id (V67), whose foreign key to users is NO
        // ACTION, so those rows must be gone from the database before the user delete below.
        //
        // ⚠️ HONEST STATUS: this flush is INSURANCE, not a fix for an observed bug, and no test
        // fails without it -- measured, by removing it and running the full suite green.
        // AccountDeletionTest already exercises the exact path (seedAccountData creates a custom
        // exercise and a tag as the owner, and the owner's user row is one of the ones deleted
        // below), so Hibernate's action queue is today emitting these deletes in an order that
        // satisfies the new FK.
        //
        // It stays because that order is an internal detail of Hibernate's ActionQueue -- derived
        // deletes only QUEUE entity removals, and the queue is ordered by entity type rather than
        // by the order they were called in. Nothing in our code asks for the order we are relying
        // on. The same assumption held right up until it didn't for account_memberships, where the
        // failure was a 503 from an irreversible action. Two flushes are a rounding error on a path
        // that runs once per household ever; re-deriving this after a Hibernate upgrade breaks it
        // would not be.
        //
        // So: do not delete this as "unused" -- but equally, do not read it as proof of a bug that
        // was ever seen here.
        exerciseRepository.flush();
        tagRepository.flush();
        // Only the logins this household was the last reason to keep. A credential can belong to
        // more than one household now, so deleting an account must never delete a login that is
        // still someone's way into another one.
        // ⚠️ An invite carries WHO SENT IT, and that stamp outlives this household: a member being
        // deleted here may have sent an invitation in a DIFFERENT household that is still
        // outstanding. Nulling the stamp keeps that invitation valid -- losing who sent it is a far
        // smaller harm than losing the invitation, and the alternative is an FK failure during an
        // unrelated account deletion.
        if (!memberUserIds.isEmpty()) {
            inviteRepository.clearInvitedByForUsers(memberUserIds);
            // A family routine this login made in a household that ISN'T going away keeps its steps and
            // stops naming its maker: FK_routines_created_by is NO ACTION (V138), like invited_by.
            routineRepository.clearCreatorForUsers(memberUserIds);
            programRepository.clearCreatorForUsers(memberUserIds);
        }
        for (Long memberUserId : memberUserIds) {
            if (membershipRepository.countByUser_Id(memberUserId) == 0) {
                // The one way a login is deleted (LoginDeletionService, Duet loop 3): its AI
                // connections in every household, its support messages and imports elsewhere
                // (V157), its Apple / Google identities FIRST by an explicit bulk delete (a
                // re-confirmation earlier in THIS transaction may have loaded one;
                // ReconfirmationFlowTest#aLoginWithNoPasswordDeletesByReconfirming), and its
                // sign-up records' address and IP. Before it, a login once removed from another
                // household where it wrote to support or imported failed this delete: a 503 from
                // an irreversible action.
                userRepository.findById(memberUserId).ifPresent(loginDeletion::delete);
            }
        }
        accountRepository.deleteById(accountId);
        log.info("Deleted account {}", accountId);

        // Every login that had a way in is told, from inside THIS transaction (the outbox), so a
        // deletion that rolls back -- a refusal, a failed Apple revocation, a constraint -- emails
        // nobody. After the reap above, so each email can say truthfully whether the login still
        // signs in elsewhere. AccountDeletedEvent says why this is a security control.
        publishDeletedEmails(user, accountName, memberEmails, stripeSubscriptionId, storeStillBilling);

        // Every replica may still hold this household's memberships in its access cache, and a
        // deleted household must stop answering at once -- not when each entry happens to expire.
        // Per ACCOUNT, not per user: a member who also belongs to another household stays signed in
        // there.
        accountAccessService.invalidateAccount(accountId);

        // Stopping the money is deliberately the LAST thing, and it happens only after this
        // transaction commits: an outbox row written here, delivered after commit. See
        // StripeSubscriptionCanceller for why both halves of that ordering are load-bearing.
        stripeSubscriptionCanceller.scheduleCancellation(accountId, stripeSubscriptionId);
        stripeSubscriptionCanceller.recordStoreLeftRunning(accountId, storeStillBilling);
    }

    private void publishDeletedEmails(User deletedBy, String accountName, List<String> memberEmails,
                                      String stripeSubscriptionId, String storeStillBilling) {
        long now = clock.instant().toEpochMilli();
        AccountDeletedEvent.Billing billing = storeStillBilling != null
                ? AccountDeletedEvent.Billing.STORE_STILL_BILLING
                : stripeSubscriptionId != null && !stripeSubscriptionId.isBlank()
                        ? AccountDeletedEvent.Billing.WEB_CANCELLED
                        : AccountDeletedEvent.Billing.NONE;
        // The login that deleted it first, and always.
        List<String> recipients = new ArrayList<>();
        recipients.add(deletedBy.getEmail());
        for (String email : memberEmails) {
            if (email != null && recipients.stream().noneMatch(email::equalsIgnoreCase)) {
                recipients.add(email);
            }
        }
        for (String email : recipients) {
            boolean deleter = email.equalsIgnoreCase(deletedBy.getEmail());
            // Asked after the reap: a login kept because it belongs to another household is still here.
            boolean loginRemains = userRepository.existsByEmail(email);
            events.publishEvent(new AccountDeletedEvent(email, accountName, now, deleter, loginRemains,
                    deleter ? billing : AccountDeletedEvent.Billing.NONE));
        }
    }
}
