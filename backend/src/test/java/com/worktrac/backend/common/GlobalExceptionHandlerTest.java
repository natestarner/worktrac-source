package com.worktrac.backend.common;

import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

// Pure unit tests of the handler methods -- no Spring context needed, since each method is just
// (exception in, ResponseEntity out). What matters here: NONE of these handlers let their
// exception escape unhandled, because an escaped exception triggers the servlet container's
// /error re-dispatch, which re-runs the stateless security chain as anonymous and turns even a
// benign failure into a 401 that force-logs-out an otherwise-valid session (see the SecurityConfig
// comment on exceptionHandling, and the real-request regression test in LiveSetErrorResponseTest).
//
// The registration-route audit recording added alongside this is deliberately verified with mocks
// here (not real body extraction -- that needs the real ContentCachingRequestWrapper the servlet
// filter chain provides, covered instead by the real end-to-end request in
// AuthControllerRateLimitTest's frontDoorFilterLogsRequestsThatNeverReachTheService).
class GlobalExceptionHandlerTest {

    private final RegistrationAuditService auditService = mock(RegistrationAuditService.class);
    private final ServerErrorRecorder serverErrorRecorder = mock(ServerErrorRecorder.class);
    private final GlobalExceptionHandler handler = new GlobalExceptionHandler(auditService, serverErrorRecorder);

    // The Errors tab keeps every 5xx and nothing else: a 4xx is the caller's mistake, not ours.
    @Test
    void every5xxIsKeptForTheErrorsTabAndA4xxIsNot() {
        HttpServletRequest request = requestTo("/api/exercises");
        DataAccessResourceFailureException dbError = new DataAccessResourceFailureException("db unreachable");
        IllegalStateException bug = new IllegalStateException("boom");

        handler.handleDataAccess(dbError, request);
        handler.handleUnexpected(bug, request);
        handler.handleMalformedRequest(new HttpMessageNotReadableException("bad body", (HttpInputMessage) null), request);

        org.mockito.Mockito.verify(serverErrorRecorder)
                .record(ServerErrorRecorder.Kind.DATABASE, 503, request, dbError);
        org.mockito.Mockito.verify(serverErrorRecorder)
                .record(ServerErrorRecorder.Kind.SERVER, 500, request, bug);
        org.mockito.Mockito.verifyNoMoreInteractions(serverErrorRecorder);
    }

    private HttpServletRequest requestTo(String uri) {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn(uri);
        when(request.getRemoteAddr()).thenReturn("127.0.0.1");
        return request;
    }

    @Test
    void malformedRequestBodyReturns400NotUnhandled() {
        ResponseEntity<ApiError> response = handler.handleMalformedRequest(
                new HttpMessageNotReadableException("bad body", (HttpInputMessage) null), requestTo("/api/exercises"));
        assertEquals(400, response.getStatusCode().value());
        assertEquals(400, response.getBody().status());
    }

    @Test
    void dataAccessExceptionReturns503NotUnhandled() {
        ResponseEntity<ApiError> response = handler.handleDataAccess(
                new DataAccessResourceFailureException("db unreachable"), requestTo("/api/exercises"));
        assertEquals(503, response.getStatusCode().value());
        assertEquals(503, response.getBody().status());
    }

    // A pool exhausted past connection-timeout inside a @Transactional method fails while opening
    // the transaction: CannotCreateTransactionException, which is NOT a DataAccessException. It
    // reached the catch-all as a 500 (Duet, Dec 18: login, register and confirm-email while lower's
    // pool was saturated). It must answer the same honest 503 and be filed under DATABASE, and the
    // routing is the annotation, so that is asserted too: the call below alone would pass with the
    // handler wired only to DataAccessException.
    @Test
    void aPoolTimeoutOpeningATransactionIsAn503LikeAnyDatabaseFailure() throws Exception {
        HttpServletRequest request = requestTo("/api/auth/login");
        org.springframework.transaction.CannotCreateTransactionException poolTimeout =
                new org.springframework.transaction.CannotCreateTransactionException(
                        "Could not open JPA EntityManager for transaction",
                        new java.sql.SQLTransientConnectionException("HikariPool-1 - Connection is not available"));

        ResponseEntity<ApiError> response = handler.handleDataAccess(poolTimeout, request);

        assertEquals(503, response.getStatusCode().value());
        verify(serverErrorRecorder).record(ServerErrorRecorder.Kind.DATABASE, 503, request, poolTimeout);
        java.lang.reflect.Method method = GlobalExceptionHandler.class.getMethod(
                "handleDataAccess", RuntimeException.class, HttpServletRequest.class);
        org.springframework.web.bind.annotation.ExceptionHandler routing =
                method.getAnnotation(org.springframework.web.bind.annotation.ExceptionHandler.class);
        org.assertj.core.api.Assertions.assertThat(routing.value())
                .contains(org.springframework.transaction.CannotCreateTransactionException.class,
                        // Hibernate's untranslated form of the same timeout (#645).
                        org.hibernate.exception.JDBCConnectionException.class,
                        org.springframework.dao.DataAccessException.class);
    }

    @Test
    void unexpectedExceptionCatchAllReturns500NotUnhandled() {
        ResponseEntity<ApiError> response =
                handler.handleUnexpected(new RuntimeException("anything else"), requestTo("/api/exercises"));
        assertEquals(500, response.getStatusCode().value());
        assertEquals(500, response.getBody().status());
    }

    // Someone leaving the page mid-answer was a 500 and a row on the Errors tab each time (Claude's
    // regression, 2026-12-26). Spring wraps Tomcat's exception, so the wrapped form is the usual one.
    @Test
    void aClientThatLeftIsNotAServerError() {
        java.io.IOException brokenPipe = new java.io.IOException("Broken pipe");
        org.apache.catalina.connector.ClientAbortException left =
                new org.apache.catalina.connector.ClientAbortException(brokenPipe);

        org.junit.jupiter.api.Assertions.assertNull(handler.handleUnexpected(left, requestTo("/api/exercises")));
        org.junit.jupiter.api.Assertions.assertNull(handler.handleUnexpected(
                new org.springframework.http.converter.HttpMessageNotWritableException("Could not write JSON", left),
                requestTo("/api/people/7/history")));
        org.junit.jupiter.api.Assertions.assertNull(handler.handleUnexpected(
                new org.springframework.web.context.request.async.AsyncRequestNotUsableException("Response not usable", brokenPipe),
                requestTo("/api/exercises")));
        verifyNoInteractions(serverErrorRecorder);
    }

    // The same words from a service WE called are a real failure, and stay on the tab.
    @Test
    void aConnectionWeLostToSomeoneElseIsStillAServerError() {
        HttpServletRequest request = requestTo("/api/billing/checkout");
        IllegalStateException stripe =
                new IllegalStateException("Stripe call failed", new java.io.IOException("Connection reset by peer"));

        assertEquals(500, handler.handleUnexpected(stripe, request).getStatusCode().value());
        verify(serverErrorRecorder).record(ServerErrorRecorder.Kind.SERVER, 500, request, stripe);
    }

    // Spring's own request failures carry their status. They used to reach the catch-all above and
    // become a 500 and an Errors-tab row each; now they answer that status and record nothing.
    @Test
    void springsOwnRequestFailuresAnswerTheirRealStatusAndAreNotRecorded() {
        HttpServletRequest request = requestTo("/public/page-views");
        ResponseEntity<ApiError> mediaType = handler.handleUnexpected(
                new org.springframework.web.HttpMediaTypeNotSupportedException("Invalid mime type"), request);
        ResponseEntity<ApiError> method = handler.handleUnexpected(
                new org.springframework.web.HttpRequestMethodNotSupportedException("GET", java.util.List.of("POST")), request);
        ResponseEntity<ApiError> missing = handler.handleUnexpected(
                new org.springframework.web.servlet.resource.NoResourceFoundException(
                        org.springframework.http.HttpMethod.GET, "/public/nope", "public/nope"), request);

        assertEquals(415, mediaType.getStatusCode().value());
        assertEquals(415, mediaType.getBody().status());
        assertEquals(405, method.getStatusCode().value());
        assertEquals("POST", method.getHeaders().getFirst("Allow"));
        assertEquals(404, missing.getStatusCode().value());
        verifyNoInteractions(serverErrorRecorder);
    }

    // ...but one that is itself a server failure is still a server failure.
    @Test
    void aFrameworkExceptionThatMeansA5xxIsStillRecorded() {
        HttpServletRequest request = requestTo("/api/exercises");
        org.springframework.web.server.ResponseStatusException unavailable =
                new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE);

        ResponseEntity<ApiError> response = handler.handleUnexpected(unavailable, request);

        assertEquals(500, response.getStatusCode().value());
        verify(serverErrorRecorder).record(ServerErrorRecorder.Kind.SERVER, 500, request, unavailable);
    }

    @Test
    void unauthorizedExceptionStillReturns401() {
        // The one intentional 401: a genuinely expired/invalid session. Everything else routes
        // through the handlers above instead, so this stays the sole trigger for a forced logout.
        ResponseEntity<ApiError> response = handler.handleUnauthorized(new UnauthorizedException("expired"));
        assertEquals(401, response.getStatusCode().value());
        assertEquals(401, response.getBody().status());
    }

    @Test
    void nonRegistrationRouteFailuresNeverTouchTheAuditService() {
        handler.handleMalformedRequest(new HttpMessageNotReadableException("bad", (HttpInputMessage) null),
                requestTo("/api/exercises"));
        handler.handleDataAccess(new DataAccessResourceFailureException("db down"), requestTo("/api/exercises"));
        handler.handleUnexpected(new RuntimeException("boom"), requestTo("/api/exercises"));

        verifyNoInteractions(auditService);
    }

    @Test
    void malformedRegistrationRequestIsRecordedAsUnexpectedError() {
        handler.handleMalformedRequest(new HttpMessageNotReadableException("bad body", (HttpInputMessage) null),
                requestTo("/api/auth/register"));

        verify(auditService).record(eq("unknown"), eq(RegistrationEventType.UNEXPECTED_ERROR),
                contains("Malformed request body"), eq("127.0.0.1"));
    }

    @Test
    void unhandledExceptionOnConfirmEmailIsRecordedWithItsRealCause() {
        handler.handleUnexpected(new IllegalStateException("something broke"), requestTo("/api/auth/confirm-email"));

        verify(auditService).record(eq("unknown"), eq(RegistrationEventType.UNEXPECTED_ERROR),
                contains("something broke"), eq("127.0.0.1"));
    }

    @Test
    void aFailureWhileRecordingTheAuditEventNeverEscapesTheHandler() {
        doThrow(new RuntimeException("db also down")).when(auditService)
                .record(anyString(), eq(RegistrationEventType.UNEXPECTED_ERROR), anyString(), anyString());

        // Must still return the normal 503 response, not let the audit-recording failure
        // propagate and defeat the entire point of this handler (see class comment) -- if it did,
        // this call itself would throw instead of returning.
        ResponseEntity<ApiError> response = handler.handleDataAccess(
                new DataAccessResourceFailureException("db unreachable"), requestTo("/api/auth/resend-code"));

        assertEquals(503, response.getStatusCode().value());
    }

    // Bean Validation reports the FIELD name, which is a Java identifier -- so a person filling in
    // the registration form was shown "personName must not be blank". The default message is the
    // useful half and is kept; only the identifier is humanized.
    @Test
    void humanizesCamelCaseFieldNamesSoDtoShapeIsNotShownToUsers() {
        assertEquals("Person name", GlobalExceptionHandler.humanizeField("personName"));
        assertEquals("Account name", GlobalExceptionHandler.humanizeField("accountName"));
        assertEquals("Duration seconds", GlobalExceptionHandler.humanizeField("durationSeconds"));
    }

    @Test
    void leavesAlreadyHumanFieldNamesAlone() {
        assertEquals("Email", GlobalExceptionHandler.humanizeField("email"));
        assertEquals("Password", GlobalExceptionHandler.humanizeField("password"));
    }

    // A nested binding path reads worse than its last segment: "Person.name" is our object graph,
    // "Name" is the thing the person typed into.
    @Test
    void usesTheLastSegmentOfANestedPath() {
        assertEquals("Name", GlobalExceptionHandler.humanizeField("person.name"));
        assertEquals("Weight lb", GlobalExceptionHandler.humanizeField("request.set.weightLb"));
    }

    // Never throws into an error handler -- a NullPointerException raised while BUILDING an error
    // response would escape to the /error re-dispatch this whole class exists to prevent.
    @Test
    void degradesRatherThanThrowingOnAMissingFieldName() {
        assertEquals("That value", GlobalExceptionHandler.humanizeField(null));
        assertEquals("That value", GlobalExceptionHandler.humanizeField(""));
        assertEquals("That value", GlobalExceptionHandler.humanizeField("   "));
    }
}
