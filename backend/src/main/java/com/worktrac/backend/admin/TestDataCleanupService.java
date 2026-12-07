package com.worktrac.backend.admin;

import com.worktrac.backend.aiconnect.AiConnectStore;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MembershipInviteRepository;
import com.worktrac.backend.routine.RoutineRepository;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.billing.BillingEventRepository;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.contact.ContactMessageRepository;
import com.worktrac.backend.csvimport.ImportBatchCleanup;
import com.worktrac.backend.exercise.ExerciseRepository;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.registrationaudit.RegistrationEventRepository;
import com.worktrac.backend.tag.TagRepository;
import com.worktrac.backend.user.PendingRegistrationRepository;
import com.worktrac.backend.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.function.ToLongFunction;

// Lets an admin wipe every trace of the Playwright e2e suite's own test data from a
// non-production database on demand, to clear the noise it creates in the Activity/Pending/
// Accounts views. Deliberately its own service (not folded into AdminService) -- unlike that
// class's one narrow read-only-portal exception (the alert-settings toggle), this genuinely,
// irreversibly deletes rows, and keeping it separate makes that boundary obvious at a glance
// rather than diluting AdminService's own "read-only except..." class comment further.
//
// Identification matches TWO precise patterns, not a heuristic:
// - CURRENT_EMAIL_PATTERN ("huddle+<...>@starner.co") -- every e2e spec creates its test
//   households through exactly one shared helper (e2e/tests/support/auth.ts's
//   registerHousehold), which generates "huddle+e2e-<timestamp>-<random>@starner.co", a
//   plus-addressed sub-address of a real mailbox the team controls specifically to receive e2e
//   traffic. Deliberately broader than just the "huddle+e2e-" prefix EmailService's no-op check
//   uses (see EmailProperties.e2eNoopRecipientPattern) -- it also needs to catch
//   "huddle+livewiretest-..." (live-email-canary.spec.ts's real-send canary, which must NOT
//   match the no-op pattern, but still creates accounts that need cleaning up like any other
//   e2e run). A genuine user would need to own huddle@starner.co to ever match either.
// - LEGACY_EMAIL_PATTERN ("e2e-<...>@example.com") -- the pattern used before the 2026-08-02
//   mailbox switch (see CLAUDE.md), retained so any backlog of pre-switch accounts already
//   sitting in a database (created back when every send bounced against the IANA-reserved
//   example.com) can still be cleaned up. Safe to remove once that backlog is confirmed empty
//   in every environment.
//
// The stronger safety net is TestDataAdminController's own @Profile({"local", "lower"}) --
// this service itself has no environment check, because the routes that call it simply don't
// exist as beans in production at all (see that controller's own comment).
//
// deleteAll() deliberately does NOT reuse AccountDeletionService.deleteAccount(Long) in a loop
// over every matching account, unlike an earlier version of this class. Lower had accumulated
// hundreds of e2e accounts across repeated deploys' e2e runs, and Spring Data JPA's derived
// deleteByAccount_Id (used by that per-account cascade) loads and removes every matching entity
// one at a time rather than issuing a single DELETE statement -- looping it once per account
// made this endpoint's total DB round trips scale with (test accounts) x (tables x rows per
// account), which took long enough in lower to exceed the frontend's request timeout. The
// timeout didn't cancel the still-running backend transaction, and that transaction's DB load
// is suspected to have contributed to a real production-adjacent incident where an unrelated
// registration's async email dispatch silently never ran (see AsyncConfig's CallerRunsPolicy
// comment). Every table below is instead cleared with one bulk `DELETE ... WHERE ... IN (...)`
// statement across every matching account at once (see e.g. PersonRepository.deleteByAccountIdIn),
// and accounts themselves via Spring Data's own deleteAllByIdInBatch. Order still matters for
// the same FK reasons as AccountDeletionService (people before the exercises/tags/user rows they
// may reference, all before the account row itself).
@Service
public class TestDataCleanupService {

    private final AiConnectStore aiConnectStore;

    private static final Logger log = LoggerFactory.getLogger(TestDataCleanupService.class);

    static final String CURRENT_EMAIL_PATTERN = "huddle+%@starner.co";
    static final String LEGACY_EMAIL_PATTERN = "e2e-%@example.com";
    private static final List<String> EMAIL_PATTERNS = List.of(CURRENT_EMAIL_PATTERN, LEGACY_EMAIL_PATTERN);

    private final ImportBatchCleanup importBatchCleanup;
    private final UserRepository userRepository;
    private final AccountMembershipRepository membershipRepository;
    private final MembershipInviteRepository inviteRepository;
    private final RoutineRepository routineRepository;
    private final PersonRepository personRepository;
    private final ExerciseRepository exerciseRepository;
    private final TagRepository tagRepository;
    private final AccountRepository accountRepository;
    private final RegistrationEventRepository registrationEventRepository;
    private final PendingRegistrationRepository pendingRegistrationRepository;
    private final ContactMessageRepository contactMessageRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final BillingEventRepository billingEventRepository;

    public TestDataCleanupService(AccountMembershipRepository membershipRepository,
                                   MembershipInviteRepository inviteRepository,
                                   RoutineRepository routineRepository,
                                  ImportBatchCleanup importBatchCleanup, UserRepository userRepository,
                                   PersonRepository personRepository,
                                   ExerciseRepository exerciseRepository, TagRepository tagRepository,
                                   AccountRepository accountRepository,
                                   RegistrationEventRepository registrationEventRepository,
                                   PendingRegistrationRepository pendingRegistrationRepository,
                                   ContactMessageRepository contactMessageRepository,
                                   SubscriptionRepository subscriptionRepository,
                                   BillingEventRepository billingEventRepository,
                                   AiConnectStore aiConnectStore) {
        this.importBatchCleanup = importBatchCleanup;
        this.userRepository = userRepository;
        this.membershipRepository = membershipRepository;
        this.inviteRepository = inviteRepository;
        this.routineRepository = routineRepository;
        this.personRepository = personRepository;
        this.exerciseRepository = exerciseRepository;
        this.tagRepository = tagRepository;
        this.accountRepository = accountRepository;
        this.registrationEventRepository = registrationEventRepository;
        this.pendingRegistrationRepository = pendingRegistrationRepository;
        this.contactMessageRepository = contactMessageRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.billingEventRepository = billingEventRepository;
        this.aiConnectStore = aiConnectStore;
    }

    @Transactional(readOnly = true)
    public AdminTestDataPreviewDto preview() {
        long accountCount = matchingAccountIds().size();
        long eventCount = countAcrossPatterns(registrationEventRepository::countByEmailLike);
        long pendingCount = countAcrossPatterns(pendingRegistrationRepository::countByEmailLike);
        return new AdminTestDataPreviewDto(accountCount, eventCount, pendingCount);
    }

    @Transactional
    public AdminTestDataPreviewDto deleteAll() {
        List<Long> accountIds = matchingAccountIds();
        long eventCount = countAcrossPatterns(registrationEventRepository::countByEmailLike);
        long pendingCount = countAcrossPatterns(pendingRegistrationRepository::countByEmailLike);

        if (!accountIds.isEmpty()) {
            // FIRST: contact_messages holds FKs to accounts, users AND people, so anything below
            // this line fails with a constraint violation while a submission is still around. It
            // surfaced as the teardown returning 503 (DataAccessException) after contact.spec.ts
            // ran -- and because cleanup never fails the run, it would have quietly stopped
            // deleting anything at all.
            contactMessageRepository.deleteByAccountIdIn(accountIds);
            // Billing rows, for the same FK reason: subscriptions points at accounts with a
            // NO ACTION constraint (V56). billing_events has no FK but is cleared alongside it so
            // an e2e run leaves no billing noise in the admin views either. Both are bulk
            // statements, like everything else here -- see this class's header for why a
            // per-account loop is what this endpoint exists to avoid.
            subscriptionRepository.deleteByAccountIdIn(accountIds);
            billingEventRepository.deleteByAccountIdIn(accountIds);
            // Also before people, and for the same class of reason as contact_messages above:
            // import_batches points at people with a non-cascading FK. It clears the stamps off the
            // workout rows rather than deleting them -- see ImportBatchCleanup for why nothing else
            // satisfies the constraints.
            importBatchCleanup.deleteForAccounts(accountIds);
            // AI connections: NO ACTION FKs to accounts and users (V122). Same order as
            // AccountDeletionService.
            aiConnectStore.deleteForAccounts(accountIds);
            // ⚠️ Memberships before people, for the same class of reason again:
            // account_memberships.person_id is a NO ACTION FK to people (V63). This ordering must
            // stay in step with AccountDeletionService's, which is the whole point of the note
            // above about the two paths having drifted once already.
            // Before memberships, people and users -- membership_invites points at all three
            // with NO ACTION FKs (V71). Bulk delete, so it runs immediately.
            inviteRepository.deleteByAccountIdIn(accountIds);
            membershipRepository.deleteByAccount_IdIn(accountIds);
            // ⚠️ The flush is not optional. The delete above is a DERIVED delete, so it only queues
            // entity removals in the persistence context, while the person delete below is a bulk
            // JPQL statement. Hibernate's auto-flush before a bulk query only covers the query
            // spaces that query touches -- `people` does not overlap `account_memberships` -- so
            // without this the membership rows are still in the database when `people` is deleted
            // and the FK rejects the whole transaction. Same class of ordering trap as
            // RegistrationService's pending-registration replace, and it presented identically:
            // a 503 with the real cause buried in a constraint name.
            membershipRepository.flush();
            personRepository.deleteByAccountIdIn(accountIds);
            exerciseRepository.deleteByAccountIdIn(accountIds);
            tagRepository.deleteByAccountIdIn(accountIds);
            accountRepository.deleteAllByIdInBatch(accountIds);
        }
        // By email, not by account. A member's user row survives the household it was invited
        // to -- the membership is deleted, the credential is not -- so an account-scoped delete
        // would leave e2e users accumulating in lower forever, surfacing much later as an
        // unrelated FK failure during some other cleanup. Runs after the membership deletes above,
        // because the FK from account_memberships to users is NO ACTION by design.
        // The by-email user delete below can reach a user who sent an invite in a household this
        // sweep is NOT deleting (a member's user row outlives the households it was invited to --
        // see the comment on that delete). Clear the stamp first, for the same reason
        // AccountDeletionService does.
        List<Long> reapableUserIds = new java.util.ArrayList<>();
        EMAIL_PATTERNS.forEach(pattern -> reapableUserIds.addAll(userRepository.findIdsByEmailLike(pattern)));
        if (!reapableUserIds.isEmpty()) {
            inviteRepository.clearInvitedByForUsers(reapableUserIds);
            // A family routine this login made in a household that ISN'T going away keeps its steps and
            // stops naming its maker: FK_routines_created_by is NO ACTION (V138), like invited_by.
            routineRepository.clearCreatorForUsers(reapableUserIds);
        }
        EMAIL_PATTERNS.forEach(userRepository::deleteByEmailLike);
        EMAIL_PATTERNS.forEach(registrationEventRepository::deleteByEmailLikeBulk);
        EMAIL_PATTERNS.forEach(pendingRegistrationRepository::deleteByEmailLikeBulk);

        log.info("Deleted e2e test data: {} accounts, {} registration events, {} pending registrations",
                accountIds.size(), eventCount, pendingCount);
        return new AdminTestDataPreviewDto(accountIds.size(), eventCount, pendingCount);
    }

    // Patterns are mutually exclusive (one anchors on @starner.co, the other on @example.com),
    // so simple concatenation across both never double-counts an account.
    private List<Long> matchingAccountIds() {
        List<Long> ids = new ArrayList<>();
        EMAIL_PATTERNS.forEach(pattern -> ids.addAll(userRepository.findAccountIdsByEmailLike(pattern)));
        return ids;
    }

    private long countAcrossPatterns(ToLongFunction<String> countByPattern) {
        return EMAIL_PATTERNS.stream().mapToLong(countByPattern).sum();
    }
}
