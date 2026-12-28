package com.worktrac.backend.admin;

import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.aiconnect.AiConnectStore;
import com.worktrac.backend.billing.BillingEventRepository;
import com.worktrac.backend.billing.StripeSubscriptionCanceller;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.contact.ContactMessageRepository;
import com.worktrac.backend.csvimport.ImportBatchCleanup;
import com.worktrac.backend.exercise.ExerciseRepository;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MembershipInviteRepository;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.program.ProgramRepository;
import com.worktrac.backend.routine.RoutineRepository;
import com.worktrac.backend.tag.TagRepository;
import com.worktrac.backend.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;

// Removes every trace of the e2e suites' own test data from a non-production database: on demand
// from the admin portal (deleteAll), and on a timer in lower for anything older than two weeks
// (deleteOlderThan, from TestDataRetention). Its own service rather than part of AdminService,
// because unlike that class's read-only portal this genuinely, irreversibly deletes rows.
//
// WHAT COUNTS AS TEST DATA -- two exact email patterns, not a heuristic:
// - CURRENT_EMAIL_PATTERN ("huddle+<...>@starner.co"): every e2e household is registered through
//   e2e/tests/support/auth.ts's registerHousehold ("huddle+e2e-<timestamp>-<random>@starner.co"),
//   the barrage through e2e/barrage/lib/account.mjs ("huddle+e2e-barrage-..."), and
//   live-email-canary.spec.ts uses "huddle+livewiretest-...". All are sub-addresses of a mailbox
//   the team controls; a genuine user would need to own huddle@starner.co to match.
// - LEGACY_EMAIL_PATTERN ("e2e-<...>@example.com"): the pre-2026-08-02 format, kept so any backlog
//   of those accounts can still be cleaned up.
//
// ⚠️ A HOUSEHOLD IS TEST DATA ONLY IF ITS OWNER'S LOGIN MATCHES. It used to be "any login in the
// household matches", which meant a test address invited into a real household (somebody testing
// the member flow against their own account) put that whole real household on the delete list.
// A test login that is a member of a real household now loses nothing but itself, and only once it
// belongs to no household at all (see the login sweep below).
//
// HOW MUCH AT ONCE. Lower reached ~170,000 test households (2026-12-06), and three things about
// that scale shape this class:
// - SQL Server refuses a statement with more than 2,100 parameters, and every bulk delete below
//   binds its id list. So households and logins go in batches of ACCOUNT_BATCH, never all at once.
// - Each batch is its OWN transaction. One transaction over the whole backlog would hold locks and
//   grow the log for as long as it ran, on a Basic-tier database, and a failure would undo all of it.
//   Committing per batch means progress is kept whatever happens next.
// - Every call is bounded in time. The portal's button works for MANUAL_BUDGET and reports what is
//   left (press again to continue); the timer works for its own budget and continues next tick.
//   Before this, one call tried to do everything, and the client giving up did not stop the server.
//   See docs/incidents/2026-08-01-email-blind-spots-and-delete-timeout.md.
//
// NO LOOSE THREADS. Every table that can hold a test household's or a test login's rows is either
// cleared here, cascades from something cleared here, or is listed with its reason in
// TestDataCleanupIntegrationTest#everyTableThatCanHoldTestDataIsAccountedFor, which fails when a
// migration adds one this class does not know about. The order inside deleteHouseholds follows the
// foreign keys and must stay in step with AccountDeletionService's.
@Service
public class TestDataCleanupService {

    private static final Logger log = LoggerFactory.getLogger(TestDataCleanupService.class);

    static final String CURRENT_EMAIL_PATTERN = "huddle+%@starner.co";
    static final String LEGACY_EMAIL_PATTERN = "e2e-%@example.com";

    /**
     * Households, or logins, per transaction. Every bulk statement binds the batch's ids once, and
     * SQL Server's limit is 2,100 parameters; 200 also keeps one batch's cascade (people, workouts,
     * sets) short enough not to hold lower's database for long.
     */
    static final int ACCOUNT_BATCH = 200;

    /** Rows per statement for the tables cleared by email (registration events and friends). */
    static final int ROW_BATCH = 5000;

    /** How long one press of the portal's button works: well inside the 60s the portal waits. */
    static final Duration MANUAL_BUDGET = Duration.ofSeconds(40);

    /** "No age limit", as a value the created_at comparisons below can take unchanged. */
    private static final LocalDateTime NO_CUTOFF = LocalDateTime.of(9999, 1, 1, 0, 0);

    private static final String TEST_OWNER_EXISTS = """
            EXISTS (SELECT 1 FROM account_memberships m JOIN users u ON u.id = m.user_id
                    WHERE m.account_id = a.id AND m.account_role = 'OWNER'
                      AND (u.email LIKE ? OR u.email LIKE ?))""";

    private static final String TEST_HOUSEHOLDS =
            "FROM accounts a WHERE " + TEST_OWNER_EXISTS + " AND a.created_at < ?";

    private static final String TEST_LOGINS =
            "FROM users u WHERE (u.email LIKE ? OR u.email LIKE ?) AND u.created_at < ?";

    // A test login is deleted only once nothing outside this cleanup still points at it. Every
    // NO ACTION foreign key to users is here, apart from the two whose stamp is cleared instead
    // (membership_invites.invited_by_user_id, routines.created_by_user_id); the rest cascade or set
    // null. A login still in a household, or whose exercises, tags, imports, contact messages or AI
    // connections live in a household that is staying, is somebody's real data and is kept.
    private static final String REAPABLE = """
             AND NOT EXISTS (SELECT 1 FROM account_memberships m WHERE m.user_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM ai_connections c WHERE c.user_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM contact_messages c WHERE c.user_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM exercises e WHERE e.created_by_user_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM tags t WHERE t.created_by_user_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM import_batches b WHERE b.created_by_user_id = u.id)""";

    /** Tables keyed by an email address, with no foreign key to anything. Each has created_at. */
    static final List<String> EMAIL_TABLES =
            List.of("registration_events", "pending_registrations", "password_reset_codes", "test_codes");

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final StripeSubscriptionCanceller stripeSubscriptionCanceller;
    private final ContactMessageRepository contactMessageRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final BillingEventRepository billingEventRepository;
    private final ImportBatchCleanup importBatchCleanup;
    private final AiConnectStore aiConnectStore;
    private final MembershipInviteRepository inviteRepository;
    private final AccountMembershipRepository membershipRepository;
    private final PersonRepository personRepository;
    private final ExerciseRepository exerciseRepository;
    private final TagRepository tagRepository;
    private final AccountRepository accountRepository;
    private final RoutineRepository routineRepository;
    private final ProgramRepository programRepository;
    private final UserRepository userRepository;

    // One sweep at a time in this JVM: the portal's button and the timer would otherwise pick the
    // same batch, and both schedule the same Stripe cancellation.
    private final ReentrantLock running = new ReentrantLock();

    public TestDataCleanupService(JdbcTemplate jdbc, PlatformTransactionManager transactionManager,
                                  StripeSubscriptionCanceller stripeSubscriptionCanceller,
                                  ContactMessageRepository contactMessageRepository,
                                  SubscriptionRepository subscriptionRepository,
                                  BillingEventRepository billingEventRepository,
                                  ImportBatchCleanup importBatchCleanup, AiConnectStore aiConnectStore,
                                  MembershipInviteRepository inviteRepository,
                                  AccountMembershipRepository membershipRepository,
                                  PersonRepository personRepository, ExerciseRepository exerciseRepository,
                                  TagRepository tagRepository, AccountRepository accountRepository,
                                  RoutineRepository routineRepository, ProgramRepository programRepository, UserRepository userRepository) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactionManager);
        this.stripeSubscriptionCanceller = stripeSubscriptionCanceller;
        this.contactMessageRepository = contactMessageRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.billingEventRepository = billingEventRepository;
        this.importBatchCleanup = importBatchCleanup;
        this.aiConnectStore = aiConnectStore;
        this.inviteRepository = inviteRepository;
        this.membershipRepository = membershipRepository;
        this.personRepository = personRepository;
        this.exerciseRepository = exerciseRepository;
        this.tagRepository = tagRepository;
        this.accountRepository = accountRepository;
        this.routineRepository = routineRepository;
        this.programRepository = programRepository;
        this.userRepository = userRepository;
    }

    /** What deleteAll would remove right now. Counts only: no id list is ever loaded for this. */
    public AdminTestDataPreviewDto preview() {
        long accounts = count("SELECT COUNT(*) " + TEST_HOUSEHOLDS, NO_CUTOFF);
        long logins = count("SELECT COUNT(*) " + TEST_LOGINS, NO_CUTOFF);
        long events = countByEmail("registration_events", NO_CUTOFF);
        long pending = countByEmail("pending_registrations", NO_CUTOFF);
        return new AdminTestDataPreviewDto(accounts, events, pending, logins, accounts,
                accounts + logins + events + pending == 0);
    }

    /** The portal's button: every test household whatever its age, for at most MANUAL_BUDGET. */
    public AdminTestDataPreviewDto deleteAll() {
        if (!running.tryLock()) {
            throw new ConflictException("A test-data cleanup is already running. Try again in a minute.");
        }
        try {
            return sweep(NO_CUTOFF, MANUAL_BUDGET, false);
        } finally {
            running.unlock();
        }
    }

    /**
     * The timer's sweep (TestDataRetention): only test data created before {@code cutoff}, for at
     * most {@code budget}. With {@code throttle} it rests between batches for as long as each batch
     * took, so it never holds a small database at full load while tests run against it. Returns
     * null when another sweep is already running here.
     */
    public AdminTestDataPreviewDto deleteOlderThan(Instant cutoff, Duration budget, boolean throttle) {
        if (!running.tryLock()) {
            return null;
        }
        try {
            return sweep(LocalDateTime.ofInstant(cutoff, ZoneOffset.UTC), budget, throttle);
        } finally {
            running.unlock();
        }
    }

    private AdminTestDataPreviewDto sweep(LocalDateTime cutoff, Duration budget, boolean throttle) {
        long deadline = System.nanoTime() + budget.toNanos();
        long households = 0;
        long logins = 0;
        boolean complete = true;

        // 1. Households, oldest id first, a batch per transaction.
        while (true) {
            if (System.nanoTime() >= deadline) {
                complete = false;
                break;
            }
            List<Long> batch = ids("SELECT TOP(" + ACCOUNT_BATCH + ") a.id " + TEST_HOUSEHOLDS + " ORDER BY a.id", cutoff);
            if (batch.isEmpty()) {
                break;
            }
            long started = System.nanoTime();
            transaction.executeWithoutResult(status -> deleteHouseholds(batch));
            households += batch.size();
            if (throttle && !rest(System.nanoTime() - started)) {
                complete = false;
                break;
            }
        }

        // 2. Test logins nothing points at any more (their households went in step 1, or earlier).
        while (complete) {
            if (System.nanoTime() >= deadline) {
                complete = false;
                break;
            }
            List<Long> batch = ids("SELECT TOP(" + ACCOUNT_BATCH + ") u.id " + TEST_LOGINS + REAPABLE + " ORDER BY u.id",
                    cutoff);
            if (batch.isEmpty()) {
                break;
            }
            transaction.executeWithoutResult(status -> deleteLogins(batch));
            logins += batch.size();
        }

        // The creators specs made (TestSupportController), once their logins are gone and the daily sweep has
        // cleared their photos (UnusedPhotos).
        jdbc.update("DELETE c FROM creators c WHERE c.creator_key LIKE 'e2e-%' AND c.login_user_id IS NULL"
                + " AND NOT EXISTS (SELECT 1 FROM creator_photos p WHERE p.creator_id = c.id)"
                + " AND NOT EXISTS (SELECT 1 FROM routine_gallery r WHERE r.creator_id = c.id)"
                + " AND NOT EXISTS (SELECT 1 FROM program_gallery g WHERE g.creator_id = c.id)");

        // 3. The tables keyed by email alone.
        long events = 0;
        long pending = 0;
        for (String table : EMAIL_TABLES) {
            if (!complete) {
                break;
            }
            long removed = 0;
            while (true) {
                if (System.nanoTime() >= deadline) {
                    complete = false;
                    break;
                }
                int n = jdbc.update("DELETE TOP(" + ROW_BATCH + ") FROM " + table
                        + " WHERE (email LIKE ? OR email LIKE ?) AND created_at < ?",
                        CURRENT_EMAIL_PATTERN, LEGACY_EMAIL_PATTERN, cutoff);
                removed += n;
                if (n < ROW_BATCH) {
                    break;
                }
            }
            if (table.equals("registration_events")) {
                events = removed;
            } else if (table.equals("pending_registrations")) {
                pending = removed;
            }
        }

        long remaining = count("SELECT COUNT(*) " + TEST_HOUSEHOLDS, cutoff);
        long keptLogins = complete ? count("SELECT COUNT(*) " + TEST_LOGINS, cutoff) : 0;
        log.info("Test-data cleanup{}: deleted {} households, {} logins, {} registration events, {} pending"
                        + " registrations; {} households left{}",
                cutoff.equals(NO_CUTOFF) ? "" : " (older than " + cutoff + " UTC)", households, logins, events,
                pending, remaining, complete ? "" : " (stopped at its time limit; the next run continues)");
        if (keptLogins > 0) {
            // Not an error: these test logins are still a member of, or created something in, a
            // household that is not test data, so deleting them would take real data with them.
            log.info("Test-data cleanup kept {} test logins that are still in use by a household that stays",
                    keptLogins);
        }
        return new AdminTestDataPreviewDto(households, events, pending, logins, remaining,
                complete && remaining == 0);
    }

    // Everything under one batch of households, in foreign-key order. Keep in step with
    // AccountDeletionService.deleteAccount: the two paths drifted once and each found the
    // constraint the other had missed.
    private void deleteHouseholds(List<Long> accountIds) {
        // Read while the subscription rows still exist; the cancellations are queued at the end,
        // inside this transaction, and sent only once it commits (StripeSubscriptionCanceller).
        Map<Long, String> stripeToCancel = stripeSubscriptionCanceller.pendingCancellations(accountIds);

        // contact_messages holds NO ACTION FKs to accounts, users AND people: first, or everything
        // below fails the constraint.
        contactMessageRepository.deleteByAccountIdIn(accountIds);
        // subscriptions -> accounts is NO ACTION (V56); billing_events has no FK but goes with them.
        subscriptionRepository.deleteByAccountIdIn(accountIds);
        billingEventRepository.deleteByAccountIdIn(accountIds);
        // import_batches -> people is NO ACTION; ImportBatchCleanup explains why it detaches the
        // stamped workout rows rather than deleting them.
        importBatchCleanup.deleteForAccounts(accountIds);
        // ai_connections -> accounts and users is NO ACTION (V122); grants, tokens and usage cascade.
        aiConnectStore.deleteForAccounts(accountIds);
        // membership_invites -> accounts, people and users is NO ACTION (V71).
        inviteRepository.deleteByAccountIdIn(accountIds);
        // account_memberships -> people is NO ACTION (V63), so memberships before people.
        membershipRepository.deleteByAccountIdIn(accountIds);
        // People cascade to their workouts, sets, notes, routines (and runs, steps, targets, list
        // positions), check-ins and per-exercise settings. That is what clears every row still
        // pointing at the household's own exercises, so exercises and tags come after.
        personRepository.deleteByAccountIdIn(accountIds);
        exerciseRepository.deleteByAccountIdIn(accountIds);
        tagRepository.deleteByAccountIdIn(accountIds);
        accountRepository.deleteAllByIdInBatch(accountIds);

        stripeToCancel.forEach(stripeSubscriptionCanceller::scheduleCancellation);
    }

    private void deleteLogins(List<Long> userIds) {
        // An invitation this login sent, or a family routine it made, in a household that is staying
        // keeps going and stops naming who sent or made it -- the same as AccountDeletionService.
        inviteRepository.clearInvitedByForUsers(userIds);
        routineRepository.clearCreatorForUsers(userIds);
        programRepository.clearCreatorForUsers(userIds);
        // Apple/Google identities and login activity days cascade; check-in authors and routine
        // assigners are set null (V103, V112, the check_ins and routines FKs).
        userRepository.deleteAllByIdInBatch(userIds);
    }

    // Sleeps as long as the batch took. False when interrupted (the app is stopping): stop sweeping.
    private static boolean rest(long batchNanos) {
        try {
            Thread.sleep(Duration.ofNanos(Math.min(batchNanos, Duration.ofSeconds(10).toNanos())));
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private List<Long> ids(String sql, LocalDateTime cutoff) {
        return jdbc.queryForList(sql, Long.class, CURRENT_EMAIL_PATTERN, LEGACY_EMAIL_PATTERN, cutoff);
    }

    private long count(String sql, LocalDateTime cutoff) {
        Long n = jdbc.queryForObject(sql, Long.class, CURRENT_EMAIL_PATTERN, LEGACY_EMAIL_PATTERN, cutoff);
        return n == null ? 0 : n;
    }

    private long countByEmail(String table, LocalDateTime cutoff) {
        return count("SELECT COUNT(*) FROM " + table + " WHERE (email LIKE ? OR email LIKE ?) AND created_at < ?",
                cutoff);
    }
}
