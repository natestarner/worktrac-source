package com.worktrac.backend.devlogin;

import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.config.AdminProperties;
import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.user.AuthService;
import com.worktrac.backend.user.User;
import com.worktrac.backend.user.UserRepository;
import com.worktrac.backend.user.dto.AuthResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * One-click sign-in for the seeded local test accounts ({@code scripts/seed-local-account.mjs}).
 *
 * <p>⚠️ <b>{@code @Profile("local")} ONLY -- never add "lower".</b> Unlike TestSupportController,
 * which lower needs for its e2e suite, nothing outside a developer's machine has any use for this,
 * and it hands out a session without a password. Lower and production must stay like for like, so
 * neither has it. {@code DevLoginProfileGateTest} fails the build if it answers under any other
 * profile.
 *
 * <p>Only addresses matching {@code app.dev-login.email-pattern} (set in application-local.yml and
 * nowhere else) are listed or accepted, so it signs in as the seeded accounts and not as any of
 * the thousands of e2e households a local database accumulates.
 *
 * <p>The session itself is minted by {@link AuthService#completeVerifiedSignIn}, the same tail a
 * password or an Apple / Google sign-in ends in, so what Duet tests after a dev sign-in is the real
 * session, admin-role reconcile and household picker -- not a special case built for testing.
 */
@Service
@Profile("local")
public class DevLoginService {

    private final UserRepository userRepository;
    private final AccountMembershipRepository membershipRepository;
    private final SubscriptionService subscriptionService;
    private final AdminProperties adminProperties;
    private final AuthService authService;
    private final JdbcTemplate jdbcTemplate;
    private final Pattern allowed;

    public DevLoginService(UserRepository userRepository,
                           AccountMembershipRepository membershipRepository,
                           SubscriptionService subscriptionService,
                           AdminProperties adminProperties,
                           AuthService authService,
                           JdbcTemplate jdbcTemplate,
                           @Value("${app.dev-login.email-pattern:}") String emailPattern) {
        this.userRepository = userRepository;
        this.membershipRepository = membershipRepository;
        this.subscriptionService = subscriptionService;
        this.adminProperties = adminProperties;
        this.authService = authService;
        this.jdbcTemplate = jdbcTemplate;
        // No pattern configured means nothing is listed and nothing signs in, rather than everything.
        this.allowed = emailPattern.isBlank() ? null : Pattern.compile(emailPattern);
    }

    boolean isAllowed(String email) {
        return allowed != null && email != null && allowed.matcher(email).matches();
    }

    @Transactional(readOnly = true)
    public List<DevLoginAccount> accounts() {
        if (allowed == null) {
            return List.of();
        }
        // Just the two columns, then the pattern in Java: a local database can hold thousands of
        // e2e users and none of them need loading as entities to be ruled out.
        List<Long> ids = jdbcTemplate.query("SELECT id, email FROM users ORDER BY id",
                (rs, n) -> isAllowed(rs.getString("email")) ? rs.getLong("id") : null)
                .stream().filter(java.util.Objects::nonNull).toList();
        return userRepository.findAllById(ids).stream()
                .map(this::describe)
                .sorted(java.util.Comparator.comparing(DevLoginAccount::email))
                .toList();
    }

    @Transactional
    public Optional<AuthResponse> signIn(String email) {
        String normalised = email == null ? "" : email.trim().toLowerCase();
        if (!isAllowed(normalised)) {
            return Optional.empty();
        }
        return userRepository.findByEmail(normalised).map(authService::completeVerifiedSignIn);
    }

    private DevLoginAccount describe(User user) {
        List<DevLoginAccount.Household> households = membershipRepository
                .findByUser_IdOrderByCreatedAtAscIdAsc(user.getId()).stream()
                .map(this::household)
                .toList();
        return new DevLoginAccount(user.getEmail(), adminProperties.isAdminEmail(user.getEmail()), households);
    }

    private DevLoginAccount.Household household(AccountMembership membership) {
        Long accountId = membership.getAccount().getId();
        return new DevLoginAccount.Household(
                accountId,
                membership.getAccount().getName(),
                subscriptionService.entitledPlan(accountId).name(),
                membership.getAccountRole().name(),
                membership.getPerson() == null ? null : membership.getPerson().getName());
    }
}
