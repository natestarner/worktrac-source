package com.worktrac.backend.user;

import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.common.UnauthorizedException;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.ratelimit.LoginRateLimiter;
import com.worktrac.backend.ratelimit.PasswordResetRateLimiter;
import com.worktrac.backend.ratelimit.RegistrationRateLimiter;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.user.dto.ForgotPasswordRequest;
import com.worktrac.backend.user.dto.ResendResetCodeRequest;
import com.worktrac.backend.user.dto.ResetPasswordRequest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

// Owns the whole password-reset lifecycle -- request (emails a 6-digit code, mirroring
// RegistrationService's verification-code flow), confirm (validates the code, then updates the
// user's password), and resend. Deliberately non-enumerating throughout: an unregistered email
// must look identical, at every step and under every failure mode, to a registered one that
// simply hasn't requested a reset -- otherwise this endpoint becomes an oracle for which emails
// have accounts.
@Service
public class PasswordResetService {

    private static final int MAX_ATTEMPTS = 5;
    private static final Duration RESEND_COOLDOWN = Duration.ofSeconds(60);
    private static final int MAX_RESENDS_PER_WINDOW = 5;
    private static final Duration RESEND_WINDOW = Duration.ofMinutes(15);

    private final UserRepository userRepository;
    private final PasswordResetCodeRepository passwordResetCodeRepository;
    private final PasswordEncoder passwordEncoder;
    private final ApplicationEventPublisher eventPublisher;
    private final EmailProperties emailProperties;
    private final RegistrationRateLimiter rateLimiter;
    private final PasswordResetRateLimiter resetRateLimiter;
    private final LoginRateLimiter loginRateLimiter;
    private final AccountAccessService accountAccessService;
    private final Optional<TestCodeCache> testCodeCache;
    private final Clock clock;
    private final SecureRandom secureRandom = new SecureRandom();

    public PasswordResetService(UserRepository userRepository,
                                 PasswordResetCodeRepository passwordResetCodeRepository,
                                 PasswordEncoder passwordEncoder,
                                 ApplicationEventPublisher eventPublisher,
                                 EmailProperties emailProperties,
                                 RegistrationRateLimiter rateLimiter,
                                 PasswordResetRateLimiter resetRateLimiter,
                                 LoginRateLimiter loginRateLimiter,
                                 AccountAccessService accountAccessService,
                                 Optional<TestCodeCache> testCodeCache,
                                 Clock clock) {
        this.userRepository = userRepository;
        this.passwordResetCodeRepository = passwordResetCodeRepository;
        this.passwordEncoder = passwordEncoder;
        this.eventPublisher = eventPublisher;
        this.emailProperties = emailProperties;
        this.rateLimiter = rateLimiter;
        this.resetRateLimiter = resetRateLimiter;
        this.loginRateLimiter = loginRateLimiter;
        this.accountAccessService = accountAccessService;
        this.testCodeCache = testCodeCache;
        this.clock = clock;
    }

    // Always returns normally and never throws for an unknown email -- checkSendAllowed runs
    // before the existsByEmail check specifically so an unregistered email consumes the same
    // rate-limit quota a registered one would. If it ran only on the known-email branch, an
    // attacker could distinguish "known" from "unknown" by noticing which emails eventually
    // 429 under repeated requests and which never do.
    @Transactional
    public void requestReset(ForgotPasswordRequest request, String ipAddress) {
        String email = request.email().trim().toLowerCase();
        checkSendAllowed(email, ipAddress);

        // Hashed before looking, here and in the other two: an answer twenty times as fast for an address without
        // an account says so as plainly as words (AuthService.DUMMY_HASH is the same for signing in).
        String code = generateCode();
        String codeHash = passwordEncoder.encode(code);
        if (!userRepository.existsByEmail(email)) {
            return;
        }

        Instant now = clock.instant();
        // flush() forces the delete to actually execute before the insert below -- Hibernate's
        // default flush ordering runs insertions before deletions within one transaction, which
        // would otherwise violate UX_password_reset_codes_email when replacing a stale row for
        // the same email (same reasoning as RegistrationService.register()).
        passwordResetCodeRepository.deleteByEmail(email);
        passwordResetCodeRepository.flush();
        PasswordResetCode resetCode = new PasswordResetCode(email, codeHash, expiresAt(now), now);
        passwordResetCodeRepository.save(resetCode);

        sendCode(email, code);
    }

    // noRollbackFor is required here for the same reason as RegistrationService.confirmEmail:
    // the wrong-code branch saves an incremented attemptCount and then throws, and Spring's
    // default rollback-on-RuntimeException behavior would otherwise silently discard that
    // increment, so the 5-attempt lockout would never trigger.
    @Transactional(noRollbackFor = UnauthorizedException.class)
    public void confirmReset(ResetPasswordRequest request, String ipAddress) {
        String email = request.email().trim().toLowerCase();
        // Every try costs a BCrypt comparison, whoever it names, so it draws on signing in's allowance for that work.
        // Not the per-email one: that would take away the sign-in that follows a reset.
        if (!loginRateLimiter.tryConsumePerIp(ipAddress) || !loginRateLimiter.tryConsumeGlobal()) {
            throw new TooManyRequestsException("Too many tries. Please try again later.");
        }
        // One answer for every refusal below (wrong, run out, tried too often, never asked for): a code only
        // exists for an email that has an account, so "expired" or "too many tries" would say that it has one.
        // Locked, so parallel guesses take turns and the 5-attempt ceiling is exact -- see
        // findByEmailForUpdate.
        PasswordResetCode resetCode = passwordResetCodeRepository.findByEmailForUpdate(email)
                .orElse(null);
        boolean right = passwordEncoder.matches(request.code(), resetCode == null ? AuthService.DUMMY_HASH : resetCode.getCodeHash());

        if (resetCode == null || resetCode.getExpiresAt().isBefore(clock.instant())) {
            throw codeRefused();
        }
        if (resetCode.getAttemptCount() >= MAX_ATTEMPTS) {
            throw codeRefused();
        }
        if (!right) {
            resetCode.incrementAttemptCount();
            passwordResetCodeRepository.save(resetCode);
            throw codeRefused();
        }

        // The row can only exist for an email that had an account at request time (requestReset
        // never creates one otherwise), but the user could theoretically be deleted in between --
        // fall back to the same generic error rather than a distinct 404.
        User user = userRepository.findByEmailForUpdate(email)
                .orElseThrow(PasswordResetService::codeRefused);
        user.updatePasswordHash(passwordEncoder.encode(request.password()));
        // Clears any login lockout too. This is what makes the lockout acceptable on a shared
        // household login: being locked out looks exactly like having forgotten the password, so
        // the instinctive response -- resetting it -- must let them straight back in rather than
        // leaving them locked out holding a password that now works.
        user.clearLoginLockout();
        // Signs out every OTHER session. A reset is very often prompted by the suspicion that
        // someone else has access, and until this the answer was that they kept it for up to
        // thirty more days -- on a screen implying the opposite.
        user.bumpTokenVersion();
        userRepository.save(user);
        accountAccessService.invalidateUser(user.getId());
        passwordResetCodeRepository.deleteByEmail(email);

        eventPublisher.publishEvent(new PasswordResetConfirmedEvent(email));
    }

    private static UnauthorizedException codeRefused() {
        return new UnauthorizedException("That code isn't right or no longer works. Use the newest email, or send a new code.");
    }

    // Says nothing when no reset is outstanding for this email, and nothing when a code left less than a minute ago:
    // a code exists only where there is an account, so either answer would tell who has one. The allowance is spent
    // first, for every address, as in requestReset. (RegistrationService.resendCode does answer 404 and 429: there
    // the person has just typed a new account's details.)
    @Transactional
    public void resendResetCode(ResendResetCodeRequest request, String ipAddress) {
        String email = request.email().trim().toLowerCase();
        checkSendAllowed(email, ipAddress);
        String code = generateCode();
        String codeHash = passwordEncoder.encode(code);
        Optional<PasswordResetCode> maybeResetCode = passwordResetCodeRepository.findByEmail(email);
        if (maybeResetCode.isEmpty()) {
            return;
        }
        PasswordResetCode resetCode = maybeResetCode.get();

        Instant now = clock.instant();
        if (resetCode.getLastSentAt().plus(RESEND_COOLDOWN).isAfter(now)) {
            return;
        }
        if (resetCode.getResendCount() >= MAX_RESENDS_PER_WINDOW
                && resetCode.getLastSentAt().plus(RESEND_WINDOW).isAfter(now)) {
            return;
        }

        resetCode.setCodeHash(codeHash);
        resetCode.setExpiresAt(expiresAt(now));
        resetCode.resetAttemptCount();
        resetCode.setLastSentAt(now);
        resetCode.incrementResendCount();
        passwordResetCodeRepository.save(resetCode);

        sendCode(email, code);
    }

    private Instant expiresAt(Instant now) {
        return now.plus(Duration.ofMinutes(emailProperties.getCodeExpirationMinutes()));
    }

    // The address's own allowance is spent LAST, so a caller already refused by the per-IP bucket cannot
    // also use up somebody else's.
    private void checkSendAllowed(String email, String ipAddress) {
        if (!rateLimiter.tryConsumeGlobal()) {
            throw new TooManyRequestsException("Too many emails sent recently. Please try again later.");
        }
        if (!rateLimiter.tryConsumePerIp(ipAddress)) {
            throw new TooManyRequestsException("Too many requests from this address. Please try again later.");
        }
        if (!resetRateLimiter.tryConsumePerEmail(email)) {
            throw new TooManyRequestsException("Too many reset codes requested for this email. Please try again later.");
        }
    }

    private String generateCode() {
        return String.format("%06d", secureRandom.nextInt(1_000_000));
    }

    private void sendCode(String email, String rawCode) {
        // Populate the test-only cache synchronously (before the email dispatch, which is now
        // async) -- e2e tests read this immediately after the HTTP response returns and never
        // wait on the actual email send. Shared with RegistrationService's use of the same
        // cache; a plain email-keyed map, so the two flows can't collide as long as a test
        // doesn't request both a verification code and a reset code for the same address at
        // once.
        testCodeCache.ifPresent(cache -> cache.put(email, rawCode));
        eventPublisher.publishEvent(new PasswordResetCodeIssuedEvent(email, rawCode));
    }
}
