package com.worktrac.backend.user;

import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ExpiredException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.LockedException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.common.UnauthorizedException;
import com.worktrac.backend.config.AdminProperties;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.identity.ReconfirmationService;
import com.worktrac.backend.identity.UserIdentityRepository;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.ratelimit.EmailChangeLimiter;
import com.worktrac.backend.ratelimit.GlobalEmailCap;
import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import com.worktrac.backend.user.dto.AuthResponse;
import com.worktrac.backend.user.dto.PendingEmailChangeDto;
import com.worktrac.backend.user.dto.StartEmailChangeRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Locale;
import java.util.Optional;

/**
 * Changing the email a login signs in with, from inside a live session — and the "This wasn't me"
 * link that undoes it.
 *
 * <p><b>Two proofs before anything changes.</b> The person proves it is them (the current password,
 * or for a login with none, a fresh Apple / Google confirmation), and the NEW address proves it is
 * theirs (a 6-digit code mailed to it). Until the code is entered nothing changes and the old address
 * still signs in, so a typo cannot lock anybody out and nobody can attach an address they don't own.
 *
 * <p><b>Then both addresses are told.</b> The old address gets a notice with a "This wasn't me"
 * link, live for {@link #SECURE_LINK_LIFETIME}. That link is the remedy for the classic takeover
 * (steal a password, change the email, then reset the password at the new address): it puts the old
 * address back, sets a new password, removes any Apple / Google sign-in connected since, and signs
 * every device out. Opening it proves control of the old inbox, which is exactly the proof a
 * password reset accepts, so it may set the password the same way a reset does.
 *
 * <p>Every refusal on the signed-in routes is a 4xx other than 401: the session is fine, and a 401
 * signs the person out (backend-core.md, "Error handling"). The link's routes are permitAll and
 * refuse with 403 for the same reason the invite routes do (registration-and-email.md).
 */
@Service
public class EmailChangeService {

    private static final Logger log = LoggerFactory.getLogger(EmailChangeService.class);

    // The login's own ceiling and cooldown, and the SAME counter on the user row: one budget for
    // guessing the password, whichever screen asks for it (PasswordChangeService's reasoning).
    private static final int MAX_FAILED_LOGINS = 10;
    private static final Duration LOCKOUT_DURATION = Duration.ofMinutes(15);

    // The code to the new address: password reset's numbers.
    static final int MAX_CODE_ATTEMPTS = 5;
    static final Duration RESEND_COOLDOWN = Duration.ofSeconds(60);
    private static final int MAX_RESENDS_PER_WINDOW = 5;
    private static final Duration RESEND_WINDOW = Duration.ofMinutes(15);

    // The "This wasn't me" link. A week, the window the big providers give: long enough to be read
    // after a few days away, short enough that an address somebody gave up long ago (an old job's)
    // cannot undo a change months later.
    static final Duration SECURE_LINK_LIFETIME = Duration.ofDays(7);
    static final int MAX_SECURE_ATTEMPTS = 5;
    private static final int TOKEN_BYTES = 32;

    public static final String IN_USE_MESSAGE = "That email is already used by another Huddle login.";
    private static final String LINK_REFUSED =
            "This link no longer works. If someone else changed your Huddle email, contact support@huddle.fitness.";

    private final UserRepository userRepository;
    private final EmailChangeRepository changeRepository;
    private final PendingRegistrationRepository pendingRegistrationRepository;
    private final PasswordResetCodeRepository passwordResetCodeRepository;
    private final UserIdentityRepository identityRepository;
    private final PasswordEncoder passwordEncoder;
    private final ReconfirmationService reconfirmationService;
    private final AccountAccessService accountAccessService;
    private final AuthService authService;
    private final AdminProperties adminProperties;
    private final EmailProperties emailProperties;
    private final EmailChangeLimiter limiter;
    private final GlobalEmailCap globalEmailCap;
    private final RegistrationAuditService auditService;
    private final ApplicationEventPublisher eventPublisher;
    private final Optional<TestCodeCache> testCodeCache;
    private final Clock clock;
    private final SecureRandom secureRandom = new SecureRandom();

    public EmailChangeService(UserRepository userRepository, EmailChangeRepository changeRepository,
                              PendingRegistrationRepository pendingRegistrationRepository,
                              PasswordResetCodeRepository passwordResetCodeRepository,
                              UserIdentityRepository identityRepository, PasswordEncoder passwordEncoder,
                              ReconfirmationService reconfirmationService,
                              AccountAccessService accountAccessService, AuthService authService,
                              AdminProperties adminProperties, EmailProperties emailProperties,
                              EmailChangeLimiter limiter, GlobalEmailCap globalEmailCap,
                              RegistrationAuditService auditService, ApplicationEventPublisher eventPublisher,
                              Optional<TestCodeCache> testCodeCache, Clock clock) {
        this.userRepository = userRepository;
        this.changeRepository = changeRepository;
        this.pendingRegistrationRepository = pendingRegistrationRepository;
        this.passwordResetCodeRepository = passwordResetCodeRepository;
        this.identityRepository = identityRepository;
        this.passwordEncoder = passwordEncoder;
        this.reconfirmationService = reconfirmationService;
        this.accountAccessService = accountAccessService;
        this.authService = authService;
        this.adminProperties = adminProperties;
        this.emailProperties = emailProperties;
        this.limiter = limiter;
        this.globalEmailCap = globalEmailCap;
        this.auditService = auditService;
        this.eventPublisher = eventPublisher;
        this.testCodeCache = testCodeCache;
        this.clock = clock;
    }

    /** Normalised exactly as sign-up does, so the unique index compares like with like. */
    static String normalise(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    /** The change waiting for its code, if any. */
    @Transactional(readOnly = true)
    public Optional<PendingEmailChangeDto> pending(Long userId) {
        Instant now = clock.instant();
        return changeRepository.findPending(userId)
                .filter(change -> change.getCodeExpiresAt().isAfter(now))
                .map(this::toDto);
    }

    /**
     * Checks the proof, then mails a code to the new address. Nothing about the login changes.
     *
     * <p>Order matters. The login's lockout is checked before any BCrypt; a wrong password counts
     * toward it and commits (noRollbackFor); the rate limits are spent BEFORE the in-use check, so
     * learning that an address has a login costs the same quota as anything else, and only somebody
     * who has just proved the password can ask at all. Sign-up already answers "An account with that
     * email already exists" to anyone, so this reveals nothing new.
     */
    @Transactional(noRollbackFor = {ForbiddenException.class, LockedException.class})
    public PendingEmailChangeDto start(Long userId, StartEmailChangeRequest request) {
        Instant now = clock.instant();
        User user = userRepository.findByIdForUpdate(userId)
                .orElseThrow(() -> new UnauthorizedException("That login is no longer active."));
        String newEmail = normalise(request.newEmail());

        if (newEmail.equals(user.getEmail())) {
            throw new IllegalArgumentException("That's already your email.");
        }

        requireProof(user, request, now);

        if (!limiter.tryConsume(userId) || !globalEmailCap.tryAllow()) {
            throw new TooManyRequestsException("Too many requests. Try again in a few minutes.");
        }

        // An address on ADMIN_EMAILS answers exactly like one in use, so the allowlist is never
        // revealed. An admin may move to another listed address (their own new one, added first).
        if (adminProperties.isAdminEmail(newEmail) && !adminProperties.isAdminEmail(user.getEmail())) {
            log.warn("Email change refused for user {}: the new address is an admin address", userId);
            auditService.record(newEmail, RegistrationEventType.EMAIL_CHANGE_IN_USE,
                    "Refused for user " + userId + ": an admin address");
            throw new ConflictException(IN_USE_MESSAGE);
        }
        if (userRepository.existsByEmail(newEmail)) {
            log.info("Email change refused for user {}: the new address has a login", userId);
            auditService.record(newEmail, RegistrationEventType.EMAIL_CHANGE_IN_USE,
                    "Refused for user " + userId + ": already a login");
            throw new ConflictException(IN_USE_MESSAGE);
        }

        // One pending change per login: a newer request kills the older code. Flushed before the
        // insert, because Hibernate runs inserts before updates and the filtered unique index
        // (one PENDING row per login) would otherwise refuse the new row.
        changeRepository.findPendingForUpdate(userId).ifPresent(EmailChange::cancel);
        changeRepository.flush();

        String code = generateCode();
        EmailChange change = changeRepository.save(new EmailChange(userId, user.getEmail(), newEmail,
                passwordEncoder.encode(code), codeExpiresAt(now), now));
        sendCode(newEmail, code);
        auditService.record(newEmail, RegistrationEventType.EMAIL_CHANGE_REQUESTED,
                "User " + userId + ", from " + mask(user.getEmail()));
        log.info("Email change requested for user {}", userId);
        return toDto(change);
    }

    /** A fresh code to the same new address: the old one stops working. */
    @Transactional
    public PendingEmailChangeDto resend(Long userId) {
        Instant now = clock.instant();
        EmailChange change = changeRepository.findPendingForUpdate(userId)
                .orElseThrow(() -> new NotFoundException("There's no email change waiting. Start again."));

        if (change.getLastSentAt().plus(RESEND_COOLDOWN).isAfter(now)) {
            throw new TooManyRequestsException("Wait a minute before sending another code.");
        }
        if (change.getResendCount() >= MAX_RESENDS_PER_WINDOW
                && change.getLastSentAt().plus(RESEND_WINDOW).isAfter(now)) {
            throw new TooManyRequestsException("Too many requests. Try again in a few minutes.");
        }
        if (!globalEmailCap.tryAllow()) {
            throw new TooManyRequestsException("Too many requests. Try again in a few minutes.");
        }

        String code = generateCode();
        change.newCode(passwordEncoder.encode(code), codeExpiresAt(now), now);
        sendCode(change.getNewEmail(), code);
        return toDto(change);
    }

    /**
     * The code is right: the login's email changes, every other session ends, both addresses are
     * told, and the caller gets a replacement session (its own token is now stale, exactly as after
     * a password change).
     */
    // noRollbackFor: a wrong code saves the attempt count (and, at the ceiling, the cancellation)
    // and then throws. Without this the count rolled back every time and the ceiling never fired --
    // the bug PasswordResetService.confirmReset and MembershipInviteService.requireValidInvite had.
    @Transactional(noRollbackFor = {ForbiddenException.class, LockedException.class, ExpiredException.class})
    public AuthResponse confirm(Long userId, Long accountId, String code) {
        Instant now = clock.instant();
        EmailChange change = changeRepository.findPendingForUpdate(userId)
                .orElseThrow(() -> new NotFoundException("There's no email change waiting. Start again."));

        if (!change.getCodeExpiresAt().isAfter(now)) {
            throw new ExpiredException("That code has expired. Send a new one.");
        }
        if (!passwordEncoder.matches(code, change.getCodeHash())) {
            change.recordWrongCode();
            auditService.record(change.getNewEmail(), RegistrationEventType.EMAIL_CHANGE_WRONG_CODE,
                    "User " + userId + ", attempt " + change.getAttemptCount());
            if (change.getAttemptCount() >= MAX_CODE_ATTEMPTS) {
                change.cancel();
                throw new LockedException("Too many tries. Start again.");
            }
            throw new ForbiddenException("That code isn't right. Check the latest email and try again.");
        }

        User user = userRepository.findByIdForUpdate(userId)
                .orElseThrow(() -> new UnauthorizedException("That login is no longer active."));
        String oldEmail = user.getEmail();
        String newEmail = change.getNewEmail();
        // Somebody may have taken the address since the code went out (a sign-up, or another login's
        // change), or this login's own email may have moved under the request (the "This wasn't me"
        // link). Either way the request no longer describes a change that can be made.
        if (!oldEmail.equals(change.getOldEmail())) {
            throw new ConflictException("Your email changed since you asked. Start again.");
        }
        if (userRepository.existsByEmail(newEmail)
                || (adminProperties.isAdminEmail(newEmail) && !adminProperties.isAdminEmail(oldEmail))) {
            throw new ConflictException(IN_USE_MESSAGE);
        }

        user.changeEmail(newEmail);
        user.bumpTokenVersion();
        String rawToken = generateToken();
        change.confirm(passwordEncoder.encode(rawToken), now.plus(SECURE_LINK_LIFETIME), now);
        try {
            userRepository.saveAndFlush(user);
        } catch (DataIntegrityViolationException e) {
            // Two logins confirming the same address at once: the unique index decides. The loser's
            // whole transaction rolls back, so nothing is half-written.
            log.info("Email change for user {} lost a race for the address", userId);
            throw new ConflictException(IN_USE_MESSAGE);
        }

        // The code just proved the new inbox, so a sign-up or a reset still waiting there is moot,
        // and one waiting at the old address would only confuse whoever reads it now.
        for (String email : new String[] {oldEmail, newEmail}) {
            pendingRegistrationRepository.deleteByEmail(email);
            passwordResetCodeRepository.deleteByEmail(email);
        }

        // token_version is on the cached AccountAccess row; without this the fresh token minted
        // below could be refused as stale by its own request's replica (PasswordChangeService).
        accountAccessService.invalidateUser(userId);

        // Inside this transaction, so a change that rolls back emails nobody.
        eventPublisher.publishEvent(new EmailChangedEvent(change.getId(), oldEmail, newEmail, rawToken,
                now.toEpochMilli()));
        eventPublisher.publishEvent(new EmailChangeBillingEvent(userId, oldEmail, newEmail));
        auditService.record(newEmail, RegistrationEventType.EMAIL_CHANGE_CONFIRMED,
                "User " + userId + ", from " + mask(oldEmail));
        log.info("Email changed for user {}", userId);
        return authService.startSession(userId, user.getTokenVersion(), accountId);
    }

    /** Cancel: the code stops working and nothing changed. */
    @Transactional
    public void cancel(Long userId) {
        changeRepository.findPendingForUpdate(userId).ifPresent(EmailChange::cancel);
    }

    /**
     * The "This wasn't me" link, before anything happens: is it still good, and which address does
     * it put back? Runs the same checks as {@link #secure}, so a bad token costs an attempt here too
     * and this cannot be a free guessing oracle.
     */
    @Transactional(noRollbackFor = ForbiddenException.class)
    public String previewSecure(Long changeId, String rawToken) {
        return requireLiveLink(changeId, rawToken).getOldEmail();
    }

    /**
     * The "This wasn't me" link: puts the old address back, sets a new password, removes every Apple
     * / Google sign-in connected since the change, and signs every device and AI app out.
     *
     * <p>The new password is required rather than optional: whoever made the change very likely
     * knows the current one. Every OTHER live link on this login is retired, or the person who made
     * the change could use the link mailed to an address they control to undo this.
     */
    @Transactional(noRollbackFor = ForbiddenException.class)
    public String secure(Long changeId, String rawToken, String newPassword) {
        Instant now = clock.instant();
        EmailChange change = requireLiveLink(changeId, rawToken);
        User user = userRepository.findByIdForUpdate(change.getUserId())
                .orElseThrow(EmailChangeService::linkRefused);

        String restored = change.getOldEmail();
        String current = user.getEmail();
        if (!current.equals(restored)) {
            if (userRepository.existsByEmail(restored)) {
                // Not reachable through the app: the old address could only be taken by somebody who
                // also controls its inbox. Support can sort it out; guessing here cannot.
                log.warn("Securing user {} refused: {} has another login now", user.getId(), mask(restored));
                throw new ConflictException("That address now belongs to another Huddle login."
                        + " Contact support@huddle.fitness.");
            }
            user.changeEmail(restored);
        }
        user.updatePasswordHash(passwordEncoder.encode(newPassword));
        user.clearLoginLockout();
        user.bumpTokenVersion();
        userRepository.saveAndFlush(user);

        int removed = change.getConfirmedAt() == null
                ? 0 : identityRepository.deleteConnectedSince(user.getId(), change.getConfirmedAt());

        for (EmailChange other : changeRepository.findByUserId(user.getId())) {
            if (other.getStatus() == EmailChange.Status.PENDING) {
                other.cancel();
            }
            other.retireSecureLink();
        }
        change.secure(now);

        passwordResetCodeRepository.deleteByEmail(current);
        passwordResetCodeRepository.deleteByEmail(restored);
        accountAccessService.invalidateUser(user.getId());

        // ALERTABLE: somebody very probably had this login. A person should know.
        auditService.record(restored, RegistrationEventType.EMAIL_CHANGE_SECURED,
                "User " + user.getId() + " put back from " + mask(current) + "; new password set"
                        + (removed > 0 ? ", " + removed + " sign-in(s) connected since the change removed" : ""));
        log.warn("User {} secured with the This-wasn't-me link (email restored from {})", user.getId(), mask(current));
        return restored;
    }

    private EmailChange requireLiveLink(Long changeId, String rawToken) {
        Instant now = clock.instant();
        // A wrong id and a wrong token answer identically: the link is a bearer credential.
        EmailChange change = changeRepository.findByIdForUpdate(changeId).orElseThrow(EmailChangeService::linkRefused);
        if (change.getSecureTokenHash() == null || change.getSecureExpiresAt() == null
                || !change.getSecureExpiresAt().isAfter(now)) {
            throw linkRefused();
        }
        // Checked BEFORE the BCrypt compare, so it also bounds what an anonymous caller can spend.
        if (change.getSecureAttemptCount() >= MAX_SECURE_ATTEMPTS) {
            log.warn("Secure link {} refused: locked out after {} bad tokens", changeId, MAX_SECURE_ATTEMPTS);
            throw linkRefused();
        }
        if (!passwordEncoder.matches(rawToken, change.getSecureTokenHash())) {
            change.recordWrongSecureToken();
            log.warn("Secure link {} refused: bad token (attempt {} of {})",
                    changeId, change.getSecureAttemptCount(), MAX_SECURE_ATTEMPTS);
            throw linkRefused();
        }
        return change;
    }

    private static ForbiddenException linkRefused() {
        return new ForbiddenException(LINK_REFUSED);
    }

    /**
     * The person proves it is them. A login with a password proves it with that password (Apple /
     * Google can't stand in for it: a stolen Google account must not be able to move a login that
     * has one). A login without one re-confirms with a provider connected to it.
     */
    private void requireProof(User user, StartEmailChangeRequest request, Instant now) {
        if (!user.hasPassword()) {
            reconfirmationService.require(user, request.reconfirmation());
            return;
        }
        // Before the comparison, so a locked login costs no BCrypt: login's ordering.
        if (user.isLockedAt(now)) {
            throw new LockedException("Too many failed attempts. Try again in a few minutes.");
        }
        String password = request.currentPassword();
        if (password == null || password.isEmpty()) {
            // Not a guess, so it costs no attempt.
            throw new ForbiddenException("Enter your current password.");
        }
        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            user.recordFailedLogin(MAX_FAILED_LOGINS, now, LOCKOUT_DURATION);
            userRepository.save(user);
            log.warn("Email change refused for user {}: wrong current password", user.getId());
            // 403, never 401: the session is fine (backend-core.md).
            throw new ForbiddenException("That isn't your current password.");
        }
    }

    private void sendCode(String email, String rawCode) {
        // Inside the transaction, so the e2e reads it exactly when the request commits.
        testCodeCache.ifPresent(cache -> cache.put(email, rawCode));
        eventPublisher.publishEvent(new EmailChangeCodeIssuedEvent(email, rawCode));
    }

    private PendingEmailChangeDto toDto(EmailChange change) {
        return new PendingEmailChangeDto(change.getNewEmail(), change.getCodeExpiresAt(),
                change.getLastSentAt().plus(RESEND_COOLDOWN));
    }

    private Instant codeExpiresAt(Instant now) {
        return now.plus(Duration.ofMinutes(emailProperties.getCodeExpirationMinutes()));
    }

    private String generateCode() {
        return String.format("%06d", secureRandom.nextInt(1_000_000));
    }

    private String generateToken() {
        byte[] bytes = new byte[TOKEN_BYTES];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /**
     * "n•••@example.com": enough for the reader to recognise their own address, not enough to hand
     * the full address to whoever else reads the inbox it is shown in.
     */
    public static String mask(String email) {
        if (email == null) {
            return null;
        }
        int at = email.indexOf('@');
        if (at <= 0) {
            return "•••";
        }
        return email.charAt(0) + "•••" + email.substring(at);
    }
}
