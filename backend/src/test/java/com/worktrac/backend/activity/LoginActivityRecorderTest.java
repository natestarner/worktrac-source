package com.worktrac.backend.activity;

import com.worktrac.backend.common.BestEffortWriter;
import com.worktrac.backend.support.DirectExecutorService;
import com.worktrac.backend.support.MutableClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LoginActivityRecorderTest {

    private JdbcTemplate jdbc;
    private MutableClock clock;
    private LoginActivityRecorder recorder;
    private LocalDate today;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        clock = new MutableClock();
        today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        // Runs each write inline, so the assertions below see it without waiting.
        recorder = new LoginActivityRecorder(jdbc, clock,
                new BestEffortWriter("test", clock, new DirectExecutorService()));
    }

    @Test
    void writesOncePerLoginPerDayPerPlatform() {
        recorder.record(7L, "ios/1.5.0+46");
        recorder.record(7L, "ios/1.5.0+46");
        recorder.record(7L, "ios/1.5.0+46");

        verify(jdbc, times(1)).update(anyString(), eq(7L), eq(today), eq("IOS"),
                eq("ios/1.5.0+46"), eq(7L), eq(today), eq("IOS"));

        recorder.record(7L, "web/2026-11-28T01:00");
        verify(jdbc, times(1)).update(anyString(), eq(7L), any(), eq("WEB"), any(), eq(7L), any(), eq("WEB"));
    }

    @Test
    void writesAgainOnTheNextUtcDay() {
        recorder.record(7L, "web/x");
        clock.advance(Duration.ofDays(1));
        recorder.record(7L, "web/x");

        verify(jdbc).update(anyString(), eq(7L), eq(today), eq("WEB"), any(), any(), any(), any());
        verify(jdbc).update(anyString(), eq(7L), eq(today.plusDays(1)), eq("WEB"), any(), any(), any(), any());
    }

    @Test
    void anotherReplicaWritingTheSameRowCountsAsDone() {
        when(jdbc.update(anyString(), any(Object[].class))).thenThrow(new DuplicateKeyException("PK"));
        recorder.record(7L, "web/x");
        recorder.record(7L, "web/x");

        verify(jdbc, times(1)).update(anyString(), any(Object[].class));
    }

    // The database being down must cost one failed insert, not one per request: the writer pauses,
    // and the day's claim is released so the first request after the pause writes it.
    @Test
    void aFailedWritePausesAndIsRetriedAfterTheBackoff() {
        when(jdbc.update(anyString(), any(Object[].class)))
                .thenThrow(new DataAccessResourceFailureException("db down"))
                .thenReturn(1);

        assertDoesNotThrow(() -> recorder.record(7L, "web/x"));
        recorder.record(7L, "web/x");
        recorder.record(8L, "ios/1");
        verify(jdbc, times(1)).update(anyString(), any(Object[].class));

        clock.advance(BestEffortWriter.BACKOFF.plusSeconds(1));
        recorder.record(7L, "web/x");
        verify(jdbc, times(2)).update(anyString(), any(Object[].class));
    }

    // A row the database refuses for its data (here the FK to users: a login deleted while one of
    // its requests was in flight) is that row's problem, not the database's. It used to pause the
    // writer for five minutes, so nobody's activity was recorded meanwhile.
    @Test
    void aConstraintRefusalDropsThatRowOnlyAndPausesNothing() {
        when(jdbc.update(anyString(), eq(7L), any(), any(), any(), any(), any(), any()))
                .thenThrow(new DataIntegrityViolationException("FK_login_activity_days_user"));

        assertDoesNotThrow(() -> recorder.record(7L, "web/x"));
        recorder.record(8L, "ios/1");
        verify(jdbc).update(anyString(), eq(8L), eq(today), eq("IOS"), any(), any(), any(), any());

        // ...and the refused row is not retried on the login's next request: it would be refused again.
        recorder.record(7L, "web/x");
        verify(jdbc, times(1)).update(anyString(), eq(7L), any(), any(), any(), any(), any(), any());
    }

    @Test
    void aNullLoginIsIgnored() {
        recorder.record(null, "web/x");
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void theClientHeaderNamesThePlatform() {
        assertEquals(LoginActivityRecorder.Platform.IOS, LoginActivityRecorder.Platform.of("ios/1.5.0+46"));
        assertEquals(LoginActivityRecorder.Platform.ANDROID, LoginActivityRecorder.Platform.of("android/1.0.0+1"));
        assertEquals(LoginActivityRecorder.Platform.WEB, LoginActivityRecorder.Platform.of("web/2026-11-28T01:00"));
        assertEquals(LoginActivityRecorder.Platform.OTHER, LoginActivityRecorder.Platform.of(null));
        assertEquals(LoginActivityRecorder.Platform.OTHER, LoginActivityRecorder.Platform.of("curl"));
    }
}
