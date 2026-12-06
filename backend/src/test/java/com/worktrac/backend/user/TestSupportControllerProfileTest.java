package com.worktrac.backend.user;

import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.identity.TestIdentityTokens;
import com.worktrac.backend.registrationaudit.RegistrationEventRepository;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;

import static org.junit.jupiter.api.Assertions.assertEquals;

// Verifies the test-support endpoint's @Profile restriction actually works -- in isolation
// from the full app (no Testcontainers/DB/JWT secret needed), since this is purely about
// whether Spring registers the bean at all under a given profile, not about the endpoint's
// behavior once it exists (that's covered by AuthControllerTest#testSupportEndpointRequiresMatchingKey).
class TestSupportControllerProfileTest {

    @Test
    void beanExistsUnderLocalProfile() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().setActiveProfiles("local");
            context.register(TestSupportController.class, TestCodeCache.class, EmailProperties.class,
                    TestIdentityTokens.class);
            registerMockRegistrationEventRepository(context);
            context.refresh();

            assertEquals(1, context.getBeanNamesForType(TestSupportController.class).length);
        }
    }

    @Test
    void beanDoesNotExistUnderProductionProfile() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().setActiveProfiles("production");
            context.register(TestSupportController.class, TestCodeCache.class, EmailProperties.class,
                    TestIdentityTokens.class);
            registerMockRegistrationEventRepository(context);
            context.refresh();

            assertEquals(0, context.getBeanNamesForType(TestSupportController.class).length);
            assertEquals(0, context.getBeanNamesForType(TestCodeCache.class).length);
            // The test identity provider mints ID tokens for any email: it must not exist here.
            assertEquals(0, context.getBeanNamesForType(TestIdentityTokens.class).length);
        }
    }

    // TestSupportController (not @Profile-gated itself -- only relevant under local, where the
    // controller bean it's a dependency of actually gets constructed) still needs these
    // dependencies satisfied for the context to refresh at all; this test only cares about the
    // controller's registration, so plain Mockito mocks are enough.
    private void registerMockRegistrationEventRepository(AnnotationConfigApplicationContext context) {
        context.registerBean(RegistrationEventRepository.class,
                () -> org.mockito.Mockito.mock(RegistrationEventRepository.class));
        // TestCodeCache keeps its codes in the test_codes table (V89).
        context.registerBean(org.springframework.jdbc.core.JdbcTemplate.class,
                () -> org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class));
        // Added with the e2e billing-plan route, which needs to resolve a household from an email
        // and set its plan.
        context.registerBean(UserRepository.class,
                () -> org.mockito.Mockito.mock(UserRepository.class));
        context.registerBean(com.worktrac.backend.billing.SubscriptionRepository.class,
                () -> org.mockito.Mockito.mock(com.worktrac.backend.billing.SubscriptionRepository.class));
        context.registerBean(com.worktrac.backend.billing.SubscriptionService.class,
                () -> org.mockito.Mockito.mock(com.worktrac.backend.billing.SubscriptionService.class));
        // Added with the identity/membership split: resolving a household from an email now goes
        // through account_memberships rather than users.account_id.
        context.registerBean(com.worktrac.backend.membership.AccountMembershipRepository.class,
                () -> org.mockito.Mockito.mock(com.worktrac.backend.membership.AccountMembershipRepository.class));
        // Added with the member-login test-support routes, which mint a real membership and must
        // evict the access cache so the new member is visible immediately rather than in <=60s.
        context.registerBean(com.worktrac.backend.membership.AccountAccessService.class,
                () -> org.mockito.Mockito.mock(com.worktrac.backend.membership.AccountAccessService.class));
        context.registerBean(com.worktrac.backend.person.PersonRepository.class,
                () -> org.mockito.Mockito.mock(com.worktrac.backend.person.PersonRepository.class));
        context.registerBean(org.springframework.security.crypto.password.PasswordEncoder.class,
                () -> org.mockito.Mockito.mock(org.springframework.security.crypto.password.PasswordEncoder.class));
        // Added with the pending-invite lookup, which lets an e2e read the invite id + raw token
        // for an address without going through a mailbox.
        context.registerBean(com.worktrac.backend.membership.MembershipInviteRepository.class,
                () -> org.mockito.Mockito.mock(com.worktrac.backend.membership.MembershipInviteRepository.class));
        context.registerBean(org.springframework.jdbc.core.JdbcTemplate.class,
                () -> org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class));
        // Added with the test identity provider's minting route (sign in with Apple / Google).
        context.registerBean(java.time.Clock.class, java.time.Clock::systemUTC);
        context.registerBean(com.worktrac.backend.account.EarlyAccessService.class,
                () -> org.mockito.Mockito.mock(com.worktrac.backend.account.EarlyAccessService.class));
    }
}
