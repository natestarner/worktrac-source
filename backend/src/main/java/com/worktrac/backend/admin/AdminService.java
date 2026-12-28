package com.worktrac.backend.admin;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.EarlyAccessFeature;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.billing.BillingPlan;
import com.worktrac.backend.billing.CompGrantService;
import com.worktrac.backend.billing.Subscription;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.billing.SubscriptionStatus;
import com.worktrac.backend.contact.ContactMessageService;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.registrationaudit.RegistrationAlertSettings;
import com.worktrac.backend.registrationaudit.RegistrationAlertSettingsService;
import com.worktrac.backend.registrationaudit.RegistrationEvent;
import com.worktrac.backend.registrationaudit.RegistrationEventRepository;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import com.worktrac.backend.user.PendingRegistration;
import com.worktrac.backend.user.PendingRegistrationRepository;
import com.worktrac.backend.user.UserRepository;
import com.worktrac.backend.workoutsession.WorkoutSessionRepository;
import com.worktrac.backend.workoutset.WorkoutSetRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.Optional;
import java.util.Set;

// The one place in the app that deliberately reads across every account instead of
// scoping to CurrentUser.accountId() -- gated at the route level in SecurityConfig
// (/api/admin/** -> hasRole('ADMIN')). Read-only: no method here mutates app data.
@Service
public class AdminService {

    private final AccountRepository accountRepository;
    private final UserRepository userRepository;
    private final PersonRepository personRepository;
    private final AccountMembershipRepository membershipRepository;
    private final WorkoutSessionRepository workoutSessionRepository;
    private final WorkoutSetRepository workoutSetRepository;
    private final PendingRegistrationRepository pendingRegistrationRepository;
    private final RegistrationEventRepository registrationEventRepository;
    private final RegistrationAlertSettingsService registrationAlertSettingsService;
    private final ContactMessageService contactMessageService;
    private final SubscriptionRepository subscriptionRepository;
    private final SubscriptionService subscriptionService;
    // Read-only here: listAccounts asks it the one question ("would a comp be refused for this
    // household?") so the Accounts tab does not have to re-derive it. The WRITES it owns are
    // reached from AdminController directly, not through this read-only service.
    private final CompGrantService compGrantService;
    private final AdminUsageRepository usageRepository;
    private final Clock clock;

    // The subset of RegistrationEventType that represents a known email send/delivery outcome
    // for a given address -- used to compute each Pending row's lastEmailStatus/lastEmailAt.
    private static final Set<RegistrationEventType> EMAIL_OUTCOME_TYPES = Set.of(
            RegistrationEventType.VERIFICATION_EMAIL_SENT,
            RegistrationEventType.VERIFICATION_EMAIL_FAILED,
            RegistrationEventType.EMAIL_DELIVERED,
            RegistrationEventType.EMAIL_BOUNCED,
            RegistrationEventType.EMAIL_DELIVERY_FAILED,
            RegistrationEventType.EMAIL_FILTERED_SPAM,
            RegistrationEventType.EMAIL_SUPPRESSED,
            RegistrationEventType.EMAIL_QUARANTINED);

    public AdminService(AccountRepository accountRepository, UserRepository userRepository,
                         PersonRepository personRepository,
                         AccountMembershipRepository membershipRepository,
                         WorkoutSessionRepository workoutSessionRepository,
                         WorkoutSetRepository workoutSetRepository,
                         PendingRegistrationRepository pendingRegistrationRepository,
                         RegistrationEventRepository registrationEventRepository,
                         RegistrationAlertSettingsService registrationAlertSettingsService,
                         ContactMessageService contactMessageService,
                         SubscriptionRepository subscriptionRepository,
                         SubscriptionService subscriptionService,
                         CompGrantService compGrantService, AdminUsageRepository usageRepository,
                         Clock clock) {
        this.accountRepository = accountRepository;
        this.userRepository = userRepository;
        this.personRepository = personRepository;
        this.membershipRepository = membershipRepository;
        this.workoutSessionRepository = workoutSessionRepository;
        this.workoutSetRepository = workoutSetRepository;
        this.pendingRegistrationRepository = pendingRegistrationRepository;
        this.registrationEventRepository = registrationEventRepository;
        this.registrationAlertSettingsService = registrationAlertSettingsService;
        this.contactMessageService = contactMessageService;
        this.subscriptionRepository = subscriptionRepository;
        this.subscriptionService = subscriptionService;
        this.compGrantService = compGrantService;
        this.usageRepository = usageRepository;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public AdminOverviewDto overview() {
        Instant now = clock.instant();
        Instant sevenDaysAgo = now.minus(Duration.ofDays(7));
        Instant thirtyDaysAgo = now.minus(Duration.ofDays(30));
        LocalDate today = todayUtc();
        LocalDate last30 = today.minusDays(29);
        long totalAccounts = accountRepository.count();
        AdminUsageRepository.SignInTotals signIns = usageRepository.signInTotals();
        PlanAttention attention = planAttention(totalAccounts);

        return new AdminOverviewDto(
                totalAccounts,
                userRepository.count(),
                personRepository.count(),
                workoutSessionRepository.count(),
                workoutSetRepository.count(),
                userRepository.countByCreatedAtAfter(sevenDaysAgo),
                userRepository.countByCreatedAtAfter(thirtyDaysAgo),
                workoutSessionRepository.countDistinctActiveAccountsSince(sevenDaysAgo),
                workoutSessionRepository.countDistinctActiveAccountsSince(thirtyDaysAgo),
                pendingRegistrationRepository.countByExpiresAtAfter(now),
                usageRepository.activeLoginsSince(today),
                usageRepository.activeLoginsSince(today.minusDays(6)),
                usageRepository.activeLoginsSince(last30),
                usageRepository.activeLoginsByPlatformSince(last30),
                signIns.logins(),
                signIns.password(),
                signIns.apple(),
                signIns.google(),
                signIns.withoutPassword(),
                attention.byPlan(),
                usageRepository.routinesByAccount().size(),
                usageRepository.customExercisesByAccount().size(),
                usageRepository.checkInsByAccount().size(),
                toLongMap(membershipRepository.countGroupedByAccount()).values().stream()
                        .filter(logins -> logins > 1).count(),
                Math.max(0, totalAccounts - workoutSessionRepository.countGroupedByAccount().size()),
                attention.pastDue(),
                attention.canceling(),
                attention.comped());
    }

    // Entitled plan per household, derived the same way listAccounts derives each row's, so the two
    // tabs cannot disagree. A household with no subscription row is FREE, as everywhere else.
    // The three "needs a look" counts come off the same pass: past due, still entitled but set to
    // end, and comped. One household can be in more than one.
    private PlanAttention planAttention(long totalAccounts) {
        Map<String, Long> byPlan = new java.util.TreeMap<>();
        long withSubscription = 0;
        long pastDue = 0;
        long canceling = 0;
        long comped = 0;
        for (Subscription subscription : subscriptionRepository.findAll()) {
            withSubscription++;
            BillingPlan plan = subscriptionService.entitledPlan(subscription);
            byPlan.merge(plan.name(), 1L, Long::sum);
            if (subscription.getStatus() == SubscriptionStatus.PAST_DUE) {
                pastDue++;
            }
            if (subscription.isCancelAtPeriodEnd() && plan != BillingPlan.FREE) {
                canceling++;
            }
            if (subscription.isComped() && plan != BillingPlan.FREE) {
                comped++;
            }
        }
        if (totalAccounts > withSubscription) {
            byPlan.merge(BillingPlan.FREE.name(), totalAccounts - withSubscription, Long::sum);
        }
        return new PlanAttention(byPlan, pastDue, canceling, comped);
    }

    private record PlanAttention(Map<String, Long> byPlan, long pastDue, long canceling, long comped) {
    }

    // "Today" and "the last 30 days" are UTC calendar days, the grain login_activity_days is kept in.
    private LocalDate todayUtc() {
        return LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    @Transactional(readOnly = true)
    public List<AdminAccountDto> listAccounts() {
        Map<Long, String> primaryNameByAccount = toStringMap(personRepository.primaryNameGroupedByAccount());
        Map<Long, String> emailByAccount = toStringMap(userRepository.ownerEmailGroupedByAccount());
        Map<Long, String> roleByAccount = toStringMap(userRepository.ownerRoleGroupedByAccount());
        Map<Long, Long> peopleCountByAccount = toLongMap(personRepository.countGroupedByAccount());
        Map<Long, Long> loginCountByAccount = toLongMap(membershipRepository.countGroupedByAccount());
        Map<Long, Long> sessionCountByAccount = toLongMap(workoutSessionRepository.countGroupedByAccount());
        Map<Long, Long> setCountByAccount = toLongMap(workoutSetRepository.countGroupedByAccount());
        Map<Long, Instant> lastActivityByAccount = toInstantMap(
                workoutSessionRepository.lastActivityGroupedByAccount());
        // One query for every subscription rather than a lookup per account -- this list already
        // fans out across every account in the database, and a per-row findByAccountId would make
        // it N+1 in the one place that deliberately reads across all tenants.
        Map<Long, Subscription> subscriptionByAccount = subscriptionRepository.findAll().stream()
                .collect(Collectors.toMap(s -> s.getAccount().getId(), s -> s, (a, b) -> a));
        Map<Long, Long> routinesByAccount = usageRepository.routinesByAccount();
        Map<Long, Long> customExercisesByAccount = usageRepository.customExercisesByAccount();
        Map<Long, Long> checkInsByAccount = usageRepository.checkInsByAccount();
        Map<Long, AdminUsageRepository.SignInCounts> signInsByAccount = usageRepository.signInCountsByAccount();
        Map<Long, AdminUsageRepository.Activity> activityByAccount =
                usageRepository.activityByAccount(todayUtc().minusDays(29));
        AdminUsageRepository.SignInCounts noSignIns = new AdminUsageRepository.SignInCounts(0, 0, 0);
        AdminUsageRepository.Activity noActivity = new AdminUsageRepository.Activity(null, 0, List.of(), null);

        return accountRepository.findAll().stream()
                .sorted(Comparator.comparing(Account::getCreatedAt).reversed())
                .map(account -> new AdminAccountDto(
                        account.getId(),
                        account.getName(),
                        primaryNameByAccount.get(account.getId()),
                        emailByAccount.get(account.getId()),
                        roleByAccount.get(account.getId()),
                        account.getDefaultUnit(),
                        account.getCreatedAt(),
                        peopleCountByAccount.getOrDefault(account.getId(), 0L),
                        // 0 is legitimate rather than a bug: an account whose only user was
                        // deleted keeps its people and history but has no login left.
                        loginCountByAccount.getOrDefault(account.getId(), 0L),
                        sessionCountByAccount.getOrDefault(account.getId(), 0L),
                        setCountByAccount.getOrDefault(account.getId(), 0L),
                        lastActivityByAccount.get(account.getId()),
                        // Derived entitlement, not the stored `plan` column: subscriptionService
                        // is the one place that question is answered, and a cancelled household
                        // still inside its paid period keeps its tier here for the same reason it
                        // does everywhere else. A null subscription answers FREE rather than
                        // throwing, same as every other reader.
                        subscriptionService.entitledPlan(subscriptionByAccount.get(account.getId())),
                        subscriptionField(subscriptionByAccount, account, Subscription::getStatus,
                                SubscriptionStatus.FREE),
                        subscriptionField(subscriptionByAccount, account, Subscription::getBillingInterval, null),
                        subscriptionField(subscriptionByAccount, account, Subscription::getCurrentPeriodEnd, null),
                        subscriptionField(subscriptionByAccount, account, Subscription::isCancelAtPeriodEnd, false),
                        subscriptionField(subscriptionByAccount, account, Subscription::isComped, false),
                        subscriptionField(subscriptionByAccount, account, Subscription::getCompNote, null),
                        // The server's own answer to "would granting a comp succeed here", so the
                        // client never re-derives it. Shared with CompGrantService rather than
                        // mirrored. A missing subscription row is grantable -- getOrCreate makes one.
                        !compGrantService.blockedByBilling(subscriptionByAccount.get(account.getId())),
                        subscriptionField(subscriptionByAccount, account, Subscription::getClientSeats, null),
                        // Everyone but the owner, and only while Pro is the plan in force. The same
                        // subtraction the billing screen uses, so "31 of 40" cannot mean two things.
                        subscriptionService.entitledPlan(subscriptionByAccount.get(account.getId())) == BillingPlan.PRO
                                ? SubscriptionService.clientsAmong(
                                        peopleCountByAccount.getOrDefault(account.getId(), 0L))
                                : null,
                        subscriptionField(subscriptionByAccount, account, Subscription::getStripeCustomerId, null),
                        subscriptionService.billingSource(subscriptionByAccount.get(account.getId())),
                        subscriptionField(subscriptionByAccount, account, Subscription::getStoreEnvironment, null),
                        subscriptionField(subscriptionByAccount, account, Subscription::getStoreSubscriptionId, null),
                        routinesByAccount.getOrDefault(account.getId(), 0L),
                        customExercisesByAccount.getOrDefault(account.getId(), 0L),
                        checkInsByAccount.getOrDefault(account.getId(), 0L),
                        signInsByAccount.getOrDefault(account.getId(), noSignIns).password(),
                        signInsByAccount.getOrDefault(account.getId(), noSignIns).apple(),
                        signInsByAccount.getOrDefault(account.getId(), noSignIns).google(),
                        activityByAccount.getOrDefault(account.getId(), noActivity).lastSeen(),
                        activityByAccount.getOrDefault(account.getId(), noActivity).activeDays(),
                        activityByAccount.getOrDefault(account.getId(), noActivity).platforms(),
                        earlyAccessOf(account),
                        account.isSharingOff()))
                .toList();
    }

    // Unreleased features only, in declaration order, each with this household's switch.
    private static Map<String, Boolean> earlyAccessOf(Account account) {
        Set<EarlyAccessFeature> on = account.switchedOn();
        Map<String, Boolean> out = new LinkedHashMap<>();
        for (EarlyAccessFeature feature : EarlyAccessFeature.values()) {
            if (!feature.released()) {
                out.put(feature.key(), on.contains(feature));
            }
        }
        return out;
    }

    // An account with no subscription row should be impossible (registration creates one, V56
    // backfilled the rest) but the admin list is the last place that should 500 over it.
    private <T> T subscriptionField(Map<Long, Subscription> byAccount, Account account,
                                     java.util.function.Function<Subscription, T> field, T fallback) {
        Subscription subscription = byAccount.get(account.getId());
        return subscription == null ? fallback : field.apply(subscription);
    }

    @Transactional(readOnly = true)
    public List<AdminPersonDto> listPeople() {
        Map<Long, String> emailByAccount = toStringMap(userRepository.ownerEmailGroupedByAccount());
        PersonUsage usage = new PersonUsage(
                usageRepository.routinesByPerson(),
                usageRepository.sessionsByPerson(),
                usageRepository.setsByPerson(),
                usageRepository.checkInsByPerson(),
                usageRepository.lastWorkoutByPerson(),
                usageRepository.loginEmailByPerson());

        return personRepository.findAllWithAccount().stream()
                .map(person -> toAdminPersonDto(person, emailByAccount, usage))
                .toList();
    }

    private record PersonUsage(Map<Long, Long> routines, Map<Long, Long> sessions, Map<Long, Long> sets,
                               Map<Long, Long> checkIns, Map<Long, Instant> lastWorkout,
                               Map<Long, String> loginEmail) {
    }

    // Every login in every household, with how it signs in and when it was last used. Read-only.
    @Transactional(readOnly = true)
    public List<AdminLoginDto> listLogins() {
        Instant now = clock.instant();
        Map<Long, Map<String, Instant>> identities = usageRepository.identitiesByUser();
        Map<Long, AdminUsageRepository.Activity> activity = usageRepository.activityByUser(todayUtc().minusDays(29));
        Map<Long, Long> exercisesCreated = usageRepository.customExercisesByCreator();

        return usageRepository.logins().stream()
                .map(row -> {
                    Map<String, Instant> linked = identities.getOrDefault(row.userId(), Map.of());
                    List<String> methods = new java.util.ArrayList<>();
                    if (row.hasPassword()) {
                        methods.add("PASSWORD");
                    }
                    // TEST is lower's stand-in for Apple/Google (IdentityProvider); shown as itself.
                    methods.addAll(linked.keySet());
                    AdminUsageRepository.Activity seen = activity.get(row.userId());
                    Instant lockedUntil = row.lockedUntil() != null && row.lockedUntil().isAfter(now)
                            ? row.lockedUntil() : null;
                    return new AdminLoginDto(
                            row.userId(), row.email(), row.platformRole(), row.createdAt(), lockedUntil,
                            row.accountId(), row.accountName(), row.accountRole(), row.personName(),
                            row.joinedAt(), methods, linked.get("APPLE"), linked.get("GOOGLE"),
                            seen == null ? null : seen.lastSeen(),
                            seen == null ? 0 : seen.activeDays(),
                            seen == null ? List.of() : seen.platforms(),
                            seen == null ? null : seen.latestBuild(),
                            exercisesCreated.getOrDefault(row.userId(), 0L));
                })
                .toList();
    }

    @Transactional(readOnly = true)
    public List<AdminPendingRegistrationDto> listPendingRegistrations() {
        Instant now = clock.instant();
        return pendingRegistrationRepository.findAll().stream()
                .sorted(Comparator.comparing(PendingRegistration::getCreatedAt).reversed())
                .map(pending -> toAdminPendingRegistrationDto(pending, now))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<AdminRegistrationEventDto> listRegistrationEvents() {
        return registrationEventRepository.findTop500ByOrderByCreatedAtDesc().stream()
                .map(event -> new AdminRegistrationEventDto(
                        event.getId(),
                        event.getEmail(),
                        event.getEventType().name(),
                        event.getDetail(),
                        event.getIpAddress(),
                        event.getMessageId(),
                        event.getCreatedAt()))
                .toList();
    }

    @Transactional(readOnly = true)
    public AdminRegistrationAlertSettingsDto getRegistrationAlertSettings() {
        return toAlertSettingsDto(registrationAlertSettingsService.get());
    }

    @Transactional
    public AdminRegistrationAlertSettingsDto updateRegistrationAlertSettings(
            AdminRegistrationAlertSettingsDto request) {
        RegistrationAlertSettings updated = registrationAlertSettingsService.update(
                request.alertOnRegistrationConfirmed(), request.alertOnSendFailure(),
                request.alertOnDeliveryFailure(), request.alertOnContactMessage());
        return toAlertSettingsDto(updated);
    }

    // Read-only, like everything else here. There is deliberately no mark-read/archive/delete
    // action: /api/admin/** mutates app data in exactly two sanctioned places, and a third needs
    // its own explicit decision rather than arriving as a side effect of a new feature.
    @Transactional(readOnly = true)
    public List<AdminContactMessageDto> contactMessages() {
        return contactMessageService.listRecent().stream().map(AdminContactMessageDto::from).toList();
    }

    private AdminRegistrationAlertSettingsDto toAlertSettingsDto(RegistrationAlertSettings settings) {
        return new AdminRegistrationAlertSettingsDto(
                settings.isAlertOnRegistrationConfirmed(),
                settings.isAlertOnSendFailure(),
                settings.isAlertOnDeliveryFailure(),
                settings.isAlertOnContactMessage());
    }

    private AdminPendingRegistrationDto toAdminPendingRegistrationDto(PendingRegistration pending, Instant now) {
        Optional<RegistrationEvent> lastEmailEvent = registrationEventRepository
                .findFirstByEmailAndEventTypeInOrderByCreatedAtDesc(pending.getEmail(), EMAIL_OUTCOME_TYPES);

        String lastEmailStatus = lastEmailEvent.map(e -> describeEmailStatus(e.getEventType())).orElse("UNKNOWN");
        Instant lastEmailAt = lastEmailEvent.map(RegistrationEvent::getCreatedAt).orElse(null);

        return new AdminPendingRegistrationDto(
                pending.getId(),
                pending.getEmail(),
                pending.getAccountName(),
                pending.getPersonName(),
                pending.getCreatedAt(),
                pending.getExpiresAt(),
                pending.getAttemptCount(),
                pending.getResendCount(),
                lastEmailStatus,
                lastEmailAt,
                pending.getExpiresAt().isBefore(now));
    }

    private String describeEmailStatus(RegistrationEventType eventType) {
        return switch (eventType) {
            case VERIFICATION_EMAIL_SENT -> "SENT";
            case VERIFICATION_EMAIL_FAILED -> "FAILED";
            case EMAIL_DELIVERED -> "DELIVERED";
            case EMAIL_BOUNCED -> "BOUNCED";
            case EMAIL_DELIVERY_FAILED -> "DELIVERY_FAILED";
            case EMAIL_FILTERED_SPAM -> "SPAM";
            case EMAIL_SUPPRESSED -> "SUPPRESSED";
            case EMAIL_QUARANTINED -> "QUARANTINED";
            default -> "UNKNOWN";
        };
    }

    private AdminPersonDto toAdminPersonDto(Person person, Map<Long, String> emailByAccount, PersonUsage usage) {
        Long accountId = person.getAccount().getId();
        Long id = person.getId();
        return new AdminPersonDto(
                id,
                person.getName(),
                person.isPrimary(),
                accountId,
                person.getAccount().getName(),
                emailByAccount.get(accountId),
                person.getCreatedAt(),
                usage.routines().getOrDefault(id, 0L),
                usage.sessions().getOrDefault(id, 0L),
                usage.sets().getOrDefault(id, 0L),
                usage.checkIns().getOrDefault(id, 0L),
                usage.lastWorkout().get(id),
                usage.loginEmail().get(id));
    }

    private Map<Long, Long> toLongMap(List<Object[]> rows) {
        Map<Long, Long> result = new HashMap<>();
        for (Object[] row : rows) {
            result.put((Long) row[0], (Long) row[1]);
        }
        return result;
    }

    private Map<Long, Instant> toInstantMap(List<Object[]> rows) {
        Map<Long, Instant> result = new HashMap<>();
        for (Object[] row : rows) {
            result.put((Long) row[0], (Instant) row[1]);
        }
        return result;
    }

    private Map<Long, String> toStringMap(List<Object[]> rows) {
        Map<Long, String> result = new HashMap<>();
        for (Object[] row : rows) {
            result.put((Long) row[0], (String) row[1]);
        }
        return result;
    }
}
