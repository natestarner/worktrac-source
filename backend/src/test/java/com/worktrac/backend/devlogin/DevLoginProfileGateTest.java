package com.worktrac.backend.devlogin;

import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.config.AdminProperties;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.user.AuthService;
import com.worktrac.backend.user.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockServletContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.web.context.support.GenericWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The dev sign-in hands out a session without a password, so it must answer under the {@code local}
 * profile and under nothing else -- not lower, not production, not a profile-less boot. Lower and
 * production stay like for like.
 *
 * <p>Unit tier on purpose (no database, no container): what is being pinned is whether Spring
 * registers the route at all under a profile, which needs nothing but the annotations. Every
 * {@code @SpringBootTest} in this suite runs the {@code local} profile, so none of them could
 * notice this gate widening.
 *
 * <p>The {@code local} case is the positive control: the same harness, with the route answering,
 * so the 404s below cannot be the harness failing to wire anything up.
 */
class DevLoginProfileGateTest {

    @Test
    void answersUnderLocal() throws Exception {
        try (GenericWebApplicationContext context = webContext("local")) {
            MockMvc mvc = MockMvcBuilders.webAppContextSetup(context).build();
            mvc.perform(get("/api/dev/login/accounts")).andExpect(status().isOk());
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"lower", "production", "default", "test"})
    void doesNotAnswerUnderAnyOtherProfile(String profile) throws Exception {
        try (GenericWebApplicationContext context = webContext(profile)) {
            assertThat(context.getBeanNamesForType(DevLoginController.class)).isEmpty();
            assertThat(context.getBeanNamesForType(DevLoginService.class)).isEmpty();
            assertThat(context.getBeanNamesForType(DevLoginSecurityConfig.class)).isEmpty();

            MockMvc mvc = MockMvcBuilders.webAppContextSetup(context).build();
            mvc.perform(get("/api/dev/login/accounts")).andExpect(status().isNotFound());
            mvc.perform(post("/api/dev/login").contentType("application/json")
                    .content("{\"email\":\"nate@starner.co\"}")).andExpect(status().isNotFound());
        }
    }

    /**
     * The whole codebase, not just this package: no controller that exists under a non-local
     * profile may map anything under /api/dev. Catches the route being re-homed somewhere that is
     * not profile-gated, which the test above (which registers only this package's classes) would
     * not see.
     */
    @ParameterizedTest
    @ValueSource(strings = {"lower", "production", "default"})
    void noControllerMapsDevRoutesOutsideLocal(String profile) {
        StandardEnvironment environment = new StandardEnvironment();
        environment.setActiveProfiles(profile);
        ClassPathScanningCandidateComponentProvider scanner =
                new ClassPathScanningCandidateComponentProvider(false, environment);
        scanner.addIncludeFilter(new org.springframework.core.type.filter.AnnotationTypeFilter(RestController.class));

        List<String> offenders = new ArrayList<>();
        for (BeanDefinition definition : scanner.findCandidateComponents("com.worktrac.backend")) {
            Class<?> type = load(definition.getBeanClassName());
            for (String path : mappedPaths(type)) {
                if (path.startsWith("/api/dev")) {
                    offenders.add(type.getSimpleName() + " -> " + path);
                }
            }
        }
        assertThat(offenders).as("routes under /api/dev that exist under profile '%s'", profile).isEmpty();

        // Non-vacuous: under local the scan does find DevLoginController's routes.
        StandardEnvironment local = new StandardEnvironment();
        local.setActiveProfiles("local");
        ClassPathScanningCandidateComponentProvider localScanner =
                new ClassPathScanningCandidateComponentProvider(false, local);
        localScanner.addIncludeFilter(new org.springframework.core.type.filter.AnnotationTypeFilter(RestController.class));
        assertThat(localScanner.findCandidateComponents("com.worktrac.backend.devlogin")).isNotEmpty();
    }

    private static List<String> mappedPaths(Class<?> type) {
        String[] base = classPaths(type);
        List<String> paths = new ArrayList<>();
        for (Method method : type.getDeclaredMethods()) {
            RequestMapping mapping = AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
            if (mapping == null) {
                continue;
            }
            String[] own = mapping.path().length == 0 ? new String[] {""} : mapping.path();
            for (String prefix : base) {
                for (String suffix : own) {
                    paths.add(prefix + suffix);
                }
            }
        }
        return paths;
    }

    private static String[] classPaths(Class<?> type) {
        RequestMapping mapping = AnnotatedElementUtils.findMergedAnnotation(type, RequestMapping.class);
        if (mapping == null || mapping.path().length == 0) {
            return new String[] {""};
        }
        return Arrays.copyOf(mapping.path(), mapping.path().length);
    }

    private static Class<?> load(String name) {
        try {
            return Class.forName(name);
        } catch (ClassNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    @EnableWebMvc
    static class Mvc {
    }

    private static GenericWebApplicationContext webContext(String profile) {
        GenericWebApplicationContext context = new GenericWebApplicationContext(new MockServletContext());
        context.getEnvironment().setActiveProfiles(profile);
        // The reader evaluates @Profile at registration, against the profile just set. Off local,
        // the security chain is offered too so its @Profile is pinned by bean name; under local it
        // would need a full HttpSecurity, and what that case pins is only that the route answers.
        AnnotatedBeanDefinitionReader reader = new AnnotatedBeanDefinitionReader(context);
        reader.register(Mvc.class, DevLoginController.class, DevLoginService.class);
        if (!"local".equals(profile)) {
            reader.register(DevLoginSecurityConfig.class);
        }
        Stream.of(UserRepository.class, AccountMembershipRepository.class, SubscriptionService.class,
                        AuthService.class, JdbcTemplate.class)
                .forEach(type -> registerMock(context, type));
        context.registerBean(AdminProperties.class, AdminProperties::new);
        context.refresh();
        return context;
    }

    private static <T> void registerMock(GenericWebApplicationContext context, Class<T> type) {
        context.registerBean(type, () -> mock(type));
    }
}
