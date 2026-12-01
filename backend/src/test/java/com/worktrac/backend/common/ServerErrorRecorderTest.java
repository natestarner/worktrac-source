package com.worktrac.backend.common;

import com.worktrac.backend.support.DirectExecutorService;
import com.worktrac.backend.support.MutableClock;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ServerErrorRecorderTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final MutableClock clock = new MutableClock();
    private final ServerErrorRecorder recorder = new ServerErrorRecorder(jdbc, clock,
            new BestEffortWriter("test", clock, new DirectExecutorService()));

    @Test
    void idsInTheRouteAreReplacedAndTheQueryStringIsNeverKept() {
        assertEquals("/api/people/{id}/sets/{id}", ServerErrorRecorder.normalizeRoute("/api/people/42/sets/9001"));
        assertEquals("/api/exercises/{id}/tags",
                ServerErrorRecorder.normalizeRoute("/api/exercises/temp-exercise-1764500000000-abc/tags"));
        assertEquals("/api/people/{id}/history/sync", ServerErrorRecorder.normalizeRoute("/api/people/7/history/sync"));
        // getRequestURI never includes the query string; this pins that nothing re-adds it.
        assertEquals("/api/auth/reset-password", ServerErrorRecorder.normalizeRoute("/api/auth/reset-password"));
    }

    // An outage answers thousands of identical failures; the table keeps a minute's sample of them.
    @Test
    void atMostTheCapIsRecordedEachMinute() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/exercises");
        RuntimeException error = new IllegalStateException("boom");
        for (int i = 0; i < ServerErrorRecorder.PER_MINUTE + 25; i++) {
            recorder.record(ServerErrorRecorder.Kind.SERVER, 500, request, error);
        }
        verify(jdbc, times(ServerErrorRecorder.PER_MINUTE)).update(anyString(), any(Object[].class));

        clock.advance(Duration.ofMinutes(1));
        recorder.record(ServerErrorRecorder.Kind.SERVER, 500, request, error);
        verify(jdbc, times(ServerErrorRecorder.PER_MINUTE + 1)).update(anyString(), any(Object[].class));
    }

    // Recording happens inside error handling; it must never add a second failure to the first.
    @Test
    void aFailedWriteNeverThrows() {
        when(jdbc.update(anyString(), any(Object[].class))).thenThrow(new DataAccessResourceFailureException("db down"));
        assertDoesNotThrow(() -> recorder.record(ServerErrorRecorder.Kind.DATABASE, 503,
                new MockHttpServletRequest("POST", "/api/people/1/live-sets"), new RuntimeException("x")));
        assertDoesNotThrow(() -> recorder.record(ServerErrorRecorder.Kind.SERVER, 500, null, null));
    }
}
