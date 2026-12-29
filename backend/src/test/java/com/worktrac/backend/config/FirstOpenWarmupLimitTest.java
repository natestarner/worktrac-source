package com.worktrac.backend.config;

import com.worktrac.backend.account.RosterService;
import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.bodyweight.BodyWeightService;
import com.worktrac.backend.exercise.ExerciseService;
import com.worktrac.backend.exercise.PersonExerciseService;
import com.worktrac.backend.explore.ExploreService;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountAccessRow;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.AccountRole;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.program.ProgramService;
import com.worktrac.backend.routine.RoutineService;
import com.worktrac.backend.tag.TagService;
import com.worktrac.backend.user.AuthService;
import com.worktrac.backend.user.User;
import com.worktrac.backend.workoutsession.WorkoutSessionService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.health.contributor.Status;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.sql.ResultSet;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

// Whatever goes wrong while a new version warms up, it takes traffic: at its time limit at the latest.
class FirstOpenWarmupLimitTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private final AccountMembershipRepository memberships = mock(AccountMembershipRepository.class);
    private final AccountAccessService accessService = mock(AccountAccessService.class);
    private final AuthService authService = mock(AuthService.class);
    private final ExerciseService exerciseService = mock(ExerciseService.class);
    private final TagService tagService = mock(TagService.class);
    private final WorkoutSessionService workouts = mock(WorkoutSessionService.class);
    private final CountDownLatch databaseAnswers = new CountDownLatch(1);

    @BeforeEach
    void oneFamily() {
        when(transactions.getTransaction(any())).thenAnswer(call -> new SimpleTransactionStatus());
        when(jdbc.query(anyString(), any(RowMapper.class))).thenAnswer(call -> {
            ResultSet row = mock(ResultSet.class);
            when(row.getLong(anyString())).thenReturn(1L);
            return List.of(((RowMapper<?>) call.getArgument(1)).mapRow(row, 0));
        });
        User user = mock(User.class);
        when(user.getId()).thenReturn(1L);
        AccountMembership owner = mock(AccountMembership.class);
        when(owner.getUser()).thenReturn(user);
        when(memberships.findOwners(1L)).thenReturn(List.of(owner));
        when(memberships.findAccessRow(1L, 1L))
                .thenReturn(Optional.of(new AccountAccessRow(1L, 1L, 1L, AccountRole.OWNER, 1L, 0, true)));
        when(accessService.resolve(anyLong(), anyLong(), anyInt()))
                .thenReturn(Optional.of(new AccountAccess(1L, 1L, 1L, AccountRole.OWNER, 1L, true, null, null)));
    }

    @AfterEach
    void letTheThreadGo() {
        databaseAnswers.countDown();
    }

    @Test
    void takesTrafficAtTheLimitWhenTheDatabaseNeverAnswers() throws Exception {
        when(exerciseService.list(any())).thenAnswer(call -> {
            databaseAnswers.await();
            return List.of();
        });
        FirstOpenWarmup warmup = warmup(Duration.ofSeconds(3));

        warmup.start();
        verify(exerciseService, timeout(2000)).list(any());

        assertEquals(Status.OUT_OF_SERVICE, warmup.health().getStatus(), "not before the limit");
        assertTrue(upWithin(warmup, 4), "the limit has passed and the search still hasn't answered");
        verify(tagService, never()).list(any());
    }

    @Test
    void aSearchThatFailsIsSkippedAndTheRestStillRun() {
        when(authService.me(any(), any())).thenThrow(new IllegalStateException("broken"));
        FirstOpenWarmup warmup = warmup(Duration.ofSeconds(30));

        warmup.start();

        assertTrue(upWithin(warmup, 5));
        verify(tagService).list(any());
        verify(workouts).syncHistory(any(), any(), any());
    }

    @Test
    void takesTrafficAtOnceWithNoDatabase() {
        when(transactions.getTransaction(any())).thenThrow(new CannotCreateTransactionException("no connection"));
        FirstOpenWarmup warmup = warmup(Duration.ofSeconds(30));

        warmup.start();

        assertTrue(upWithin(warmup, 5));
    }

    @Test
    void waitsForItToStartAndNeverWhenItIsOff() {
        assertEquals(Status.OUT_OF_SERVICE, warmup(Duration.ofSeconds(30)).health().getStatus());

        FirstOpenWarmup off = warmup(Duration.ZERO);
        off.start();
        assertEquals(Status.UP, off.health().getStatus());
        verify(jdbc, never()).query(anyString(), any(RowMapper.class));
    }

    private FirstOpenWarmup warmup(Duration limit) {
        return new FirstOpenWarmup(limit, jdbc, transactions, memberships, accessService, authService,
                mock(PersonService.class), exerciseService, mock(PersonExerciseService.class), tagService,
                mock(ExploreService.class), mock(RosterService.class), mock(BodyWeightService.class),
                mock(RoutineService.class), mock(ProgramService.class), workouts, mock(SubscriptionService.class),
                Clock.systemUTC());
    }

    private static boolean upWithin(FirstOpenWarmup warmup, int seconds) {
        long giveUp = System.nanoTime() + Duration.ofSeconds(seconds).toNanos();
        while (System.nanoTime() < giveUp) {
            if (Status.UP.equals(warmup.health().getStatus())) return true;
            Thread.onSpinWait();
        }
        return false;
    }
}
