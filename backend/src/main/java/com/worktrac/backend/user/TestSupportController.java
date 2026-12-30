package com.worktrac.backend.user;

import com.worktrac.backend.account.EarlyAccessFeature;
import com.worktrac.backend.account.EarlyAccessService;
import com.worktrac.backend.identity.TestIdentityTokens;
import java.time.Clock;
import java.time.Instant;

import com.worktrac.backend.billing.BillingPlan;
import com.worktrac.backend.billing.Subscription;
import com.worktrac.backend.account.Account;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.MembershipInvite;
import com.worktrac.backend.membership.MembershipInviteRepository;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.AccountRole;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.registrationaudit.RegistrationEvent;
import com.worktrac.backend.registrationaudit.RegistrationEventRepository;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import com.worktrac.backend.user.dto.EmailOutcomeResponse;
import com.worktrac.backend.user.dto.PendingCodeResponse;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Comparator;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

// Exists only so Playwright e2e tests (which can't read a real inbox) can retrieve a
// registration's verification code. Never present at all outside local/lower -- @Profile means
// Spring doesn't register this bean/route in production regardless of any request, and the
// shared-secret header is a second, independent gate on top of that: a misconfigured
// SPRING_PROFILES_ACTIVE alone can't expose another user's code. Any failure (wrong profile,
// missing/wrong header, no pending code for the email) returns 404 rather than 401/403, so an
// unauthenticated caller can't even confirm the route exists.
@RestController
@Profile({"local", "lower"})
public class TestSupportController {

    private static final Set<RegistrationEventType> VERIFICATION_EMAIL_OUTCOMES =
            Set.of(RegistrationEventType.VERIFICATION_EMAIL_SENT, RegistrationEventType.VERIFICATION_EMAIL_FAILED);

    private final TestCodeCache testCodeCache;
    private final EmailProperties emailProperties;
    private final RegistrationEventRepository registrationEventRepository;
    private final UserRepository userRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final SubscriptionService subscriptionService;
    private final AccountMembershipRepository membershipRepository;
    private final AccountAccessService accountAccessService;
    private final PersonRepository personRepository;
    private final PasswordEncoder passwordEncoder;
    private final MembershipInviteRepository inviteRepository;
    private final JdbcTemplate jdbcTemplate;
    private final TestIdentityTokens testIdentityTokens;
    private final Clock clock;
    private final EarlyAccessService earlyAccessService;

    public TestSupportController(TestCodeCache testCodeCache, EmailProperties emailProperties,
                                  AccountMembershipRepository membershipRepository,
                                  AccountAccessService accountAccessService,
                                  PersonRepository personRepository,
                                  PasswordEncoder passwordEncoder,
                                  MembershipInviteRepository inviteRepository,
                                  JdbcTemplate jdbcTemplate,
                                  RegistrationEventRepository registrationEventRepository,
                                  UserRepository userRepository,
                                  SubscriptionRepository subscriptionRepository,
                                  SubscriptionService subscriptionService,
                                  TestIdentityTokens testIdentityTokens,
                                  Clock clock,
                                  EarlyAccessService earlyAccessService) {
        this.earlyAccessService = earlyAccessService;
        this.testCodeCache = testCodeCache;
        this.emailProperties = emailProperties;
        this.registrationEventRepository = registrationEventRepository;
        this.userRepository = userRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.subscriptionService = subscriptionService;
        this.membershipRepository = membershipRepository;
        this.accountAccessService = accountAccessService;
        this.personRepository = personRepository;
        this.passwordEncoder = passwordEncoder;
        this.inviteRepository = inviteRepository;
        this.jdbcTemplate = jdbcTemplate;
        this.testIdentityTokens = testIdentityTokens;
        this.clock = clock;
    }

    @GetMapping("/api/auth/test/pending-code")
    public ResponseEntity<PendingCodeResponse> pendingCode(
            @RequestParam String email,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey)) {
            return ResponseEntity.notFound().build();
        }
        String code = testCodeCache.get(email.trim().toLowerCase());
        if (code == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(new PendingCodeResponse(code));
    }

    // Backs the live-email-canary e2e spec -- the one spec whose recipient deliberately doesn't
    // match EmailService's e2e-noop pattern, so it triggers a real Azure Communication Services
    // send. Registering + confirming successfully doesn't prove that send actually worked (the
    // verification code is written to TestCodeCache synchronously, independent of whether the
    // async email dispatch that follows succeeds, fails, or gets no-op'd) -- this endpoint lets
    // that spec check the real outcome recorded in registration_events instead.
    @GetMapping("/api/auth/test/email-outcome")
    public ResponseEntity<EmailOutcomeResponse> emailOutcome(
            @RequestParam String email,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey)) {
            return ResponseEntity.notFound().build();
        }
        Optional<RegistrationEvent> event = registrationEventRepository
                .findFirstByEmailAndEventTypeInOrderByCreatedAtDesc(email.trim().toLowerCase(),
                        VERIFICATION_EMAIL_OUTCOMES);
        if (event.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        RegistrationEvent latest = event.get();
        String status = latest.getEventType() == RegistrationEventType.VERIFICATION_EMAIL_SENT ? "SENT" : "FAILED";
        return ResponseEntity.ok(new EmailOutcomeResponse(status, latest.getMessageId(), latest.getDetail()));
    }

    private static BillingPlan parsePlan(String plan) {
        try {
            return BillingPlan.valueOf(plan.trim().toUpperCase());
        } catch (IllegalArgumentException ignored) {
            return BillingPlan.FREE;
        }
    }

    // Sets a household's plan directly, so the e2e suite can exercise both sides of every gate
    // without Stripe existing at all. The same escape hatch EmailProperties.e2eNoopRecipientPattern
    // provides for Azure Communication Services, and the reason the Playwright suite needs no
    // Stripe credentials in any environment.
    //
    // Carries the same two independent gates as everything else here -- @Profile({"local","lower"})
    // means the bean does not exist in production, and the shared-secret header is checked on top
    // of that. Every failure is a 404, so an unauthenticated caller cannot confirm the route exists.
    //
    // It writes `comped` rather than a fake ACTIVE subscription: a comped household is Plus through
    // the same single derivation as a paying one (SubscriptionService.isPlus), so a test that passes
    // here is exercising the real entitlement path, not a special case built for tests.
    // Switches an early-access feature (V137) on or off for the household this login OWNS, through
    // the same EarlyAccessService the admin portal's switch uses, so a spec sees exactly what a
    // household Nate switched on sees. Same key and 404s as billing-plan; an unknown feature is a 404
    // too. Not a bypass of anything: on lower and production the admin portal does the same write.
    @PostMapping("/api/auth/test/early-access")
    public ResponseEntity<Void> setEarlyAccess(
            @RequestParam String email,
            @RequestParam String feature,
            @RequestParam boolean enabled,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey) || EarlyAccessFeature.fromKey(feature).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Optional<User> user = userRepository.findByEmail(email.trim().toLowerCase());
        if (user.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        List<AccountMembership> owned = membershipRepository.findByUser_IdOrderByCreatedAtAscIdAsc(user.get().getId())
                .stream()
                .filter(m -> m.getAccountRole() == AccountRole.OWNER)
                .toList();
        if (owned.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        earlyAccessService.set(owned.get(0).getAccount().getId(), feature, enabled, "e2e test support");
        return ResponseEntity.noContent().build();
    }

    // Makes this login a creator, who may put cover photos on their own routines and programs (CoverService). A
    // row of its own, never Huddle's: that one decides what every household on this environment sees in Explore.
    // TestDataCleanupService removes it with its login.
    @PostMapping("/api/auth/test/creator")
    public ResponseEntity<Void> makeCreator(
            @RequestParam String email,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        Optional<User> user = keyMatches(testKey) ? userRepository.findByEmail(email.trim().toLowerCase()) : Optional.empty();
        if (user.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        jdbcTemplate.update("INSERT INTO creators (creator_key, display_name, login_user_id) VALUES (?, 'Test creator', ?)",
                "e2e-" + user.get().getId(), user.get().getId());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/api/auth/test/billing-plan")
    public ResponseEntity<Void> setBillingPlan(
            @RequestParam String email,
            @RequestParam String plan,
            // Only meaningful for a tier that has seats. Absent means "whatever that tier's default
            // is", which for PRO is unlimited -- the shape a spec wants unless it is specifically
            // testing the ceiling.
            @RequestParam(required = false) Integer clientSeats,
            // Optional: make the paid plan a PAYING subscription billed by this source (APP_STORE,
            // STRIPE) instead of a comp, so a spec can see what a store-billed household sees.
            // Absent keeps the comp every existing spec relies on.
            @RequestParam(required = false) String source,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey)) {
            return ResponseEntity.notFound().build();
        }
        Optional<User> user = userRepository.findByEmail(email.trim().toLowerCase());
        if (user.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        // The household this login OWNS. Test support drives billing state for the account under
        // test, and a member's household is not theirs to change.
        List<AccountMembership> owned = membershipRepository.findByUser_IdOrderByCreatedAtAscIdAsc(user.get().getId())
                .stream()
                .filter(m -> m.getAccountRole() == AccountRole.OWNER)
                .toList();
        if (owned.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Long accountId = owned.get(0).getAccount().getId();
        Subscription subscription = subscriptionService.getOrCreate(owned.get(0).getAccount());
        // Any tier by name, so a spec can set PRO the same way it sets PLUS. An unrecognised name
        // is FREE rather than a 400: this is test support, and the failure a spec should see is its
        // own assertion failing, not a mystery status from the helper that set it up.
        BillingPlan requested = parsePlan(plan);
        boolean paid = requested.isPaid();
        subscription.setComped(paid);
        subscription.setCompedPlan(paid ? requested : null);
        subscription.setPlan(requested);
        subscription.setClientSeats(paid ? clientSeats : null);
        com.worktrac.backend.billing.BillingSource billedBy = parseSource(source);
        if (paid && billedBy != null) {
            subscription.setComped(false);
            subscription.setCompedPlan(null);
            subscription.setBillingSource(billedBy);
            subscription.setStatus(com.worktrac.backend.billing.SubscriptionStatus.ACTIVE);
            subscription.setCurrentPeriodEnd(java.time.Instant.now().plus(java.time.Duration.ofDays(30)));
            if (billedBy.isStore()) {
                subscription.setStoreSubscriptionId("e2e-" + accountId);
                subscription.setStoreEnvironment(com.worktrac.backend.billing.store.StoreEnvironment.SANDBOX);
            } else {
                subscription.setStripeSubscriptionId("sub_e2e_" + accountId);
            }
        }
        subscriptionRepository.save(subscription);

        // Member logins are gated on the household being Plus, and that answer is cached per login
        // for a minute -- so without this a test or an e2e that flips the plan then immediately
        // acts as the member is testing the STALE plan, not the one it just set.
        //
        // ⚠️ Called DIRECTLY rather than by publishing AccountPlanChangedEvent, which is how
        // production does it. This handler is not @Transactional, and the listener is
        // @TransactionalEventListener(AFTER_COMMIT) -- with no transaction active the event is
        // silently discarded and nothing would invalidate at all. (That exact mistake is what made
        // phase 7a's invite email never send.) The production path is
        // SubscriptionService.applyStripeState; AccountPlanChangedListenerTest covers it.
        accountAccessService.invalidateAccount(accountId);

        return ResponseEntity.noContent().build();
    }

    private static com.worktrac.backend.billing.BillingSource parseSource(String source) {
        if (source == null || source.isBlank()) {
            return null;
        }
        try {
            return com.worktrac.backend.billing.BillingSource.valueOf(source.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private boolean keyMatches(String suppliedKey) {
        String expectedKey = emailProperties.getTestSupportKey();
        if (expectedKey == null || expectedKey.isBlank() || suppliedKey == null) {
            return false;
        }
        // Constant-time comparison -- this guards a real (if narrow) secret.
        return MessageDigest.isEqual(
                expectedKey.getBytes(StandardCharsets.UTF_8),
                suppliedKey.getBytes(StandardCharsets.UTF_8));
    }

    // Mints a MEMBER login for an existing person in an existing household, so the e2e suite can
    // exercise member permissions without the invite flow existing yet (phase 7 builds that).
    //
    // Same two independent gates as everything else here: @Profile({"local","lower"}) means the
    // bean does not exist in production at all, and the shared-secret header is checked on top.
    // Every failure is a 404, so an unauthenticated caller cannot confirm the route exists.
    //
    // It creates a REAL user + a REAL membership, so a test that passes here is exercising the
    // same AccountAccessService resolution and the same guards a genuine member will hit -- not a
    // special case built for tests.
    @PostMapping("/api/auth/test/member")
    public ResponseEntity<Void> createMemberLogin(
            @RequestParam String ownerEmail,
            @RequestParam String personName,
            @RequestParam String memberEmail,
            @RequestParam String password,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey)) {
            return ResponseEntity.notFound().build();
        }
        Optional<Account> account = ownedAccount(ownerEmail);
        if (account.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Optional<Person> person = personRepository
                .findByAccount_IdOrderByCreatedAtAscIdAsc(account.get().getId()).stream()
                .filter(p -> p.getName().equalsIgnoreCase(personName.trim()))
                .findFirst();
        if (person.isEmpty()) {
            return ResponseEntity.notFound().build();
        }

        // A person can hold at most one login (UX_account_memberships_account_person). Without
        // this check the insert violates that index and GlobalExceptionHandler answers 503 -- an
        // honest response to a DataAccessException, but it tells a test author nothing. The usual
        // cause is naming the OWNER's own person, which already has a membership.
        if (membershipRepository.findByAccount_IdAndPerson_Id(account.get().getId(), person.get().getId()).isPresent()) {
            return ResponseEntity.status(409).build();
        }

        String normalised = memberEmail.trim().toLowerCase();
        User member = userRepository.findByEmail(normalised)
                .orElseGet(() -> userRepository.save(new User(normalised, passwordEncoder.encode(password))));
        if (membershipRepository.findByAccount_IdAndUser_Id(account.get().getId(), member.getId()).isEmpty()) {
            membershipRepository.save(new AccountMembership(account.get(), member, person.get(), AccountRole.MEMBER));
        }
        // Without this the new membership is invisible for up to the cache's 60s TTL, which would
        // make every member test flaky in exactly the way that wastes an afternoon.
        accountAccessService.invalidateAccount(account.get().getId());
        return ResponseEntity.noContent().build();
    }

    /**
     * The outstanding invite for a household, with a token that will actually work.
     *
     * <p>⚠️ It does NOT return the real emailed token — nothing can. The raw value exists only on
     * the send event, and the row holds a BCrypt hash with a per-row salt, so it cannot be read
     * back or recomputed. This PLANTS a known token (replacing the hash) and returns it, which is
     * the same trade {@code /pending-code} makes for registration codes.
     *
     * <p>What that costs is honest to state: the emailed link itself is not exercised. What it
     * keeps is everything else — a real invite row, a real {@code matches()} check against a real
     * BCrypt hash, a real expiry and attempt ceiling, and a real membership at the end.
     *
     * <p>Profile-gated and key-gated like every route here, so it exists in local/lower only.
     */
    @GetMapping("/api/auth/test/pending-invite")
    public ResponseEntity<Map<String, Object>> pendingInvite(
            @RequestParam String ownerEmail,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey)) {
            return ResponseEntity.notFound().build();
        }
        Optional<Account> account = ownedAccount(ownerEmail);
        if (account.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        List<MembershipInvite> pending = inviteRepository.findPendingForAccount(account.get().getId());
        if (pending.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        // The newest, so a resend in the same test reads as the one just sent.
        MembershipInvite invite = pending.stream()
                .max(Comparator.comparing(MembershipInvite::getId))
                .orElseThrow();

        String token = "e2e-invite-token-" + invite.getId();
        jdbcTemplate.update("UPDATE membership_invites SET token_hash = ? WHERE id = ?",
                passwordEncoder.encode(token), invite.getId());

        return ResponseEntity.ok(Map.of("inviteId", invite.getId(), "token", token));
    }

    /**
     * The live "This wasn't me" link of the newest email change away from {@code oldEmail}, with a
     * token that will actually work. PLANTS a known token, for exactly the reason
     * {@code /pending-invite} does: the emailed one exists only on the outbox event. Everything after
     * that (the real row, the BCrypt check, the expiry and the attempt ceiling) is the production path.
     *
     * <p>Profile-gated and key-gated like every route here, so it exists in local/lower only.
     */
    @GetMapping("/api/auth/test/pending-secure-link")
    public ResponseEntity<Map<String, Object>> pendingSecureLink(
            @RequestParam String oldEmail,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey)) {
            return ResponseEntity.notFound().build();
        }
        List<Long> ids = jdbcTemplate.query(
                "SELECT TOP(1) id FROM email_changes WHERE old_email = ? AND status = 'CONFIRMED'"
                        + " AND secure_token_hash IS NOT NULL ORDER BY id DESC",
                (rs, n) -> rs.getLong("id"), oldEmail.trim().toLowerCase());
        if (ids.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Long id = ids.getFirst();
        String token = "e2e-secure-token-" + id;
        jdbcTemplate.update("UPDATE email_changes SET secure_token_hash = ? WHERE id = ?",
                passwordEncoder.encode(token), id);
        return ResponseEntity.ok(Map.of("changeId", id, "token", token));
    }

    // The household a login OWNS. Every route here drives state for the account under test, and a
    // member's household is not theirs to change.
    private Optional<Account> ownedAccount(String email) {
        return userRepository.findByEmail(email.trim().toLowerCase())
                .flatMap(user -> membershipRepository.findByUser_IdOrderByCreatedAtAscIdAsc(user.getId()).stream()
                        .filter(m -> m.getAccountRole() == AccountRole.OWNER)
                        .findFirst())
                .map(AccountMembership::getAccount);
    }


    /**
     * Mints an ID token from the test identity provider, the e2e suite's stand-in for Apple and
     * Google (which bot checks keep out of automation). The spec then signs in through the REAL
     * route, {@code POST /api/auth/oauth/test}, so everything after the token is the production path.
     *
     * <p>Every claim is the caller's to choose -- including wrong ones (a foreign audience, a stale
     * issue time, an unverified email) -- so a spec can prove each is refused end to end. The raw
     * nonce goes in and its hash goes on the token, exactly as a real client and provider do it.
     *
     * <p>Profile-gated and key-gated like every route here, so it exists in local/lower only.
     */
    @PostMapping("/api/auth/test/id-token")
    public ResponseEntity<Map<String, Object>> idToken(
            @RequestBody TestIdTokenRequest request,
            @RequestHeader(value = "X-E2E-Test-Key", required = false) String testKey) {
        if (!keyMatches(testKey) || !testIdentityTokens.isEnabled()
                || request.subject() == null || request.subject().isBlank()) {
            return ResponseEntity.notFound().build();
        }
        Instant issuedAt = clock.instant().minusSeconds(request.ageSeconds() == null ? 0 : request.ageSeconds());
        Instant expiresAt = issuedAt.plusSeconds(request.lifetimeSeconds() == null ? 600 : request.lifetimeSeconds());
        String token = testIdentityTokens.mint(request.subject(), request.email(),
                request.emailVerified() == null || request.emailVerified(), request.nonce(),
                request.audience(), issuedAt, expiresAt);
        return ResponseEntity.ok(Map.of("idToken", token));
    }

    /**
     * @param ageSeconds      how long ago the token was issued (default 0)
     * @param lifetimeSeconds how long it lives from then (default 600, Apple's)
     * @param emailVerified   default true
     * @param audience        default the test provider's own; anything else must be refused
     */
    public record TestIdTokenRequest(String subject, String email, Boolean emailVerified, String nonce,
                                     String audience, Long ageSeconds, Long lifetimeSeconds) {
    }
}
