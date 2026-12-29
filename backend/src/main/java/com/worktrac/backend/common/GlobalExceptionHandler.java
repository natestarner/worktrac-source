package com.worktrac.backend.common;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import com.worktrac.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import org.apache.catalina.connector.ClientAbortException;
import org.hibernate.exception.JDBCConnectionException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.util.ContentCachingRequestWrapper;
import org.springframework.web.util.WebUtils;

import java.io.IOException;
import java.util.Set;

// Every handler here returns a normal ResponseEntity instead of letting the exception escape --
// an escaped exception triggers the servlet container's internal forward to /error, which
// re-runs the (stateless) security filter chain as an ANONYMOUS request and turns even a benign
// 400-shaped failure into a 401 that force-logs-out an otherwise-valid session (see the
// SecurityConfig comment on exceptionHandling for the full mechanism). The specific handlers plus
// the Exception catch-all below are what close that off for every failure mode, not just the ones
// already anticipated with a dedicated exception type.
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    // Only these three ever get an UNEXPECTED_ERROR audit row -- RegistrationService already
    // covers the rest of /api/auth/** itself once a request actually reaches it; this is only
    // for a request to one of these that dies before/outside that.
    private static final Set<String> REGISTRATION_PATHS = Set.of(
            "/api/auth/register", "/api/auth/confirm-email", "/api/auth/resend-code");

    // Only used to re-parse the cached request body for the "email" field -- no app-wide
    // ObjectMapper bean exists to autowire (see AuthRequestLoggingFilter's identical comment).
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final RegistrationAuditService auditService;
    // Every 5xx below is also kept for the admin portal's Errors tab. Never throws, never blocks.
    private final ServerErrorRecorder serverErrorRecorder;

    public GlobalExceptionHandler(RegistrationAuditService auditService, ServerErrorRecorder serverErrorRecorder) {
        this.auditService = auditService;
        this.serverErrorRecorder = serverErrorRecorder;
    }

    @ExceptionHandler(NotFoundException.class)
    public ResponseEntity<ApiError> handleNotFound(NotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ApiError.of(404, ex.getMessage()));
    }

    @ExceptionHandler(ForbiddenException.class)
    public ResponseEntity<ApiError> handleForbidden(ForbiddenException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, ex.getMessage(), ex.getCode()));
    }

    @ExceptionHandler(ConflictException.class)
    public ResponseEntity<ApiError> handleConflict(ConflictException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(ApiError.of(409, ex.getMessage(), ex.getCode()));
    }

    @ExceptionHandler(UnauthorizedException.class)
    public ResponseEntity<ApiError> handleUnauthorized(UnauthorizedException ex) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(ApiError.of(401, ex.getMessage()));
    }

    @ExceptionHandler(ExpiredException.class)
    public ResponseEntity<ApiError> handleExpired(ExpiredException ex) {
        return ResponseEntity.status(HttpStatus.GONE).body(ApiError.of(410, ex.getMessage()));
    }

    @ExceptionHandler(LockedException.class)
    public ResponseEntity<ApiError> handleLocked(LockedException ex) {
        return ResponseEntity.status(HttpStatus.LOCKED).body(ApiError.of(423, ex.getMessage()));
    }

    // The request body exceeded RequestSizeLimitFilter's cap for its route. 413 rather than 400 so
    // the client can tell "too big" from "malformed", and terminal-by-design: shouldRetryWrite
    // treats a 4xx outside {408, 429} as final, which is right -- an oversized body cannot become
    // acceptable by being retried.
    @ExceptionHandler(PayloadTooLargeException.class)
    public ResponseEntity<ApiError> handlePayloadTooLarge(PayloadTooLargeException ex) {
        return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE).body(ApiError.of(413, "That request is too large."));
    }

    @ExceptionHandler(TooManyRequestsException.class)
    public ResponseEntity<ApiError> handleTooManyRequests(TooManyRequestsException ex) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(ApiError.of(429, ex.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> handleValidation(MethodArgumentNotValidException ex, HttpServletRequest request) {
        String message = ex.getBindingResult().getFieldErrors().stream()
                .findFirst()
                .map(fe -> humanizeField(fe.getField()) + " " + fe.getDefaultMessage())
                .orElse("Something in that request wasn't valid. Check what you entered and try again.");
        recordIfRegistrationRoute(request, "Validation failed: " + message);
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiError.of(400, message));
    }


    // Bean Validation reports the FIELD name, which is a Java identifier: "personName must not be
    // blank" is what a person filling in the registration form actually saw. Splitting camelCase
    // and sentence-casing it turns that into "Person name must not be blank" -- still terse, but
    // it no longer exposes the shape of our DTOs to someone who is just trying to sign up.
    //
    // Deliberately keeps the field rather than replacing the whole thing with a generic: the
    // default messages ("must not be blank", "must be at least 8 characters") are genuinely useful,
    // and which field they refer to is the half that makes them actionable.
    static String humanizeField(String field) {
        if (field == null || field.isBlank()) {
            return "That value";
        }
        // A nested path ("person.name") reads worse than its last segment.
        String leaf = field.substring(field.lastIndexOf('.') + 1);
        String spaced = leaf.replaceAll("([a-z0-9])([A-Z])", "$1 $2").toLowerCase();
        return Character.toUpperCase(spaced.charAt(0)) + spaced.substring(1);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiError> handleIllegalArgument(IllegalArgumentException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiError.of(400, ex.getMessage()));
    }

    // A malformed request body -- e.g. a client-side id-mapping bug sending a temp string id
    // ("temp-exercise-<uuid>") where the DTO expects a Long -- fails deserialization before any
    // handler method runs. This is the exact trigger that used to collapse into a 401 logout.
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiError> handleMalformedRequest(HttpMessageNotReadableException ex, HttpServletRequest request) {
        // A chunked request carries no Content-Length, so RequestSizeLimitFilter can only catch it
        // mid-read -- and that throw happens INSIDE Jackson, which wraps it as a "malformed body".
        // Unwrap it back into an honest 413; reporting "your JSON is malformed" for a body that was
        // simply too big sends anyone debugging it in entirely the wrong direction.
        if (rootCauseIsPayloadTooLarge(ex)) {
            return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE).body(ApiError.of(413, "That request is too large."));
        }
        recordIfRegistrationRoute(request, "Malformed request body");
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiError.of(400, "That request didn't come through correctly. Please try again."));
    }

    private boolean rootCauseIsPayloadTooLarge(Throwable ex) {
        for (Throwable cause = ex; cause != null; cause = cause.getCause()) {
            if (cause instanceof PayloadTooLargeException) {
                return true;
            }
            if (cause.getCause() == cause) {
                return false;
            }
        }
        return false;
    }

    // A path/query param that doesn't match its declared type (e.g. a non-numeric id).
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiError> handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiError.of(400, "That request didn't come through correctly. Please try again."));
    }

    // A dependency this endpoint needs is unconfigured or unreachable -- e.g. billing in an
    // environment with no Stripe keys. Deliberately the same 503 the DB-outage branch answers with:
    // from the client's point of view both mean "the server cannot serve this right now", which is
    // the signal the frontend degrades on. It must never surface as a 4xx (the request was fine) or
    // escape to the container's /error dispatch (which would become a 401 and sign the user out).
    @ExceptionHandler(ServiceUnavailableException.class)
    public ResponseEntity<ApiError> handleServiceUnavailable(ServiceUnavailableException ex,
                                                             HttpServletRequest request) {
        log.warn("Service unavailable: {}", ex.getMessage());
        serverErrorRecorder.record(ServerErrorRecorder.Kind.UNAVAILABLE, 503, request, ex);
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(ApiError.of(503, ex.getMessage()));
    }

    // The database is unreachable/erroring (e.g. connection pool exhausted, outage). This is
    // transient from the client's point of view -- the frontend's offline mode treats any 5xx as
    // "server unreachable" and queues/retries the write rather than treating it as a rejection.
    //
    // CannotCreateTransactionException is the same failure arriving by another route: a pool that
    // stays exhausted past connection-timeout inside a @Transactional method fails while OPENING the
    // transaction, and Spring reports that as a TransactionException, which is not a
    // DataAccessException. It fell through to the catch-all as a 500, so login, register and
    // confirm-email answered "something went wrong on our end" while lower's pool was saturated
    // (Duet, Dec 18; the Dec 16/17 "Connection is not available" entries). The client retries both
    // the same way; the 503 is the honest answer and files it under DATABASE on the Errors tab.
    //
    // JDBCConnectionException is Hibernate's own name for it, when nothing on the way out translated it
    // to a Spring one (#645: a pool timeout in register). Only that one: any other PersistenceException,
    // a constraint violation say, is a bug and not "try again".
    @ExceptionHandler({DataAccessException.class, CannotCreateTransactionException.class, JDBCConnectionException.class})
    public ResponseEntity<ApiError> handleDataAccess(RuntimeException ex, HttpServletRequest request) {
        log.error("Database access error", ex);
        recordIfRegistrationRoute(request, "Database access error: " + ex.getMessage());
        serverErrorRecorder.record(ServerErrorRecorder.Kind.DATABASE, 503, request, ex);
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(ApiError.of(503, "Huddle is having trouble reaching your data right now. Try again in a moment."));
    }

    // Last resort: any exception not already handled above. Never let this escape to the
    // container's /error dispatch (see class-level comment) -- always answer with a real status
    // instead.
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleUnexpected(Exception ex, HttpServletRequest request) {
        // Spring's own request failures -- an unsupported Content-Type, the wrong method, an unknown
        // path, a missing parameter -- each carry the status they mean (ErrorResponse). Answering
        // them with that status, not a 500, keeps a caller's mistake out of the Errors tab: anyone
        // could otherwise fill server_errors by POSTing a bad Content-Type to /public/page-views.
        // A 4xx here is also what shouldRetryWrite treats as final, which is right: resending the
        // same malformed request cannot succeed. An ErrorResponse that is itself a 5xx (an async
        // timeout, a ResponseStatusException(503)) falls through and is recorded like any other.
        if (ex instanceof org.springframework.web.ErrorResponse framework
                && framework.getStatusCode().is4xxClientError()) {
            int status = framework.getStatusCode().value();
            // DEBUG, not WARN: these are the caller's to fix, and a script sending thousands of them
            // must not be able to fill the container log either.
            log.debug("{} {} answered {}: {}", request.getMethod(), request.getRequestURI(), status, ex.getMessage());
            recordIfRegistrationRoute(request, ex.getClass().getSimpleName() + ": " + ex.getMessage());
            return ResponseEntity.status(status).headers(framework.getHeaders())
                    .body(ApiError.of(status, status == 404
                            ? "That page doesn't exist."
                            : "That request didn't come through correctly. Please try again."));
        }
        // The browser closed the connection while the answer was being sent: someone left the page. The
        // work was done and nobody is there to answer, so there is no error to keep. These filled the
        // Errors tab and hid real ones (Claude's regression, 2026-12-26). null writes nothing, and still
        // counts as handled, so nothing escapes to /error.
        if (isClientGone(ex)) {
            log.debug("{} {}: the client closed the connection", request.getMethod(), request.getRequestURI());
            return null;
        }
        log.error("Unhandled exception", ex);
        recordIfRegistrationRoute(request, ex.getClass().getSimpleName() + ": " + ex.getMessage());
        serverErrorRecorder.record(ServerErrorRecorder.Kind.SERVER, 500, request, ex);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(ApiError.of(500, "Something went wrong on our end. Try again in a moment."));
    }

    // By type, never by message: Tomcat and Spring use these two only for a failed write to the CLIENT. A
    // "Connection reset" from Stripe or the mail service is ours to know about, and says the same words.
    private static boolean isClientGone(Throwable ex) {
        for (Throwable cause = ex; cause != null; cause = cause.getCause()) {
            if (cause instanceof ClientAbortException || cause instanceof AsyncRequestNotUsableException) {
                return true;
            }
            if (cause.getCause() == cause) {
                return false;
            }
        }
        return false;
    }

    // Records UNEXPECTED_ERROR for a request to one of the three registration endpoints that
    // never reached RegistrationService -- a malformed body, a validation failure, a database
    // error, or any other exception this class had to catch. Deliberately best-effort: recording
    // an error is itself a database write, so if the underlying cause IS a full database outage
    // this can fail too (or simply have nothing to write to) -- that failure is swallowed here
    // rather than risking a second exception escaping from within error handling itself, which
    // would defeat the whole point of this class (see the class-level comment).
    private void recordIfRegistrationRoute(HttpServletRequest request, String reason) {
        if (!REGISTRATION_PATHS.contains(request.getRequestURI())) {
            return;
        }
        try {
            auditService.record(extractEmail(request), RegistrationEventType.UNEXPECTED_ERROR, reason,
                    ClientIpResolver.resolveClientIp(request));
        } catch (Exception e) {
            log.error("Failed to record UNEXPECTED_ERROR audit event", e);
        }
    }

    // Mirrors AuthRequestLoggingFilter's extractEmail -- that filter wraps every /api/auth/**
    // request in a ContentCachingRequestWrapper before the request reaches here, so the cached
    // body bytes are still available even after a failed parse/validation attempt. Deliberately
    // pulls out only "email", never password/code, for the same reason as that filter.
    //
    // A plain `request instanceof ContentCachingRequestWrapper` check does NOT work here (confirmed
    // by a real test failure without this fix: the recorded email was always "unknown") -- Spring
    // Security's own filters wrap the request in further HttpServletRequestWrapper layers between
    // AuthRequestLoggingFilter and here, so the wrapper this method actually receives is not our
    // ContentCachingRequestWrapper itself but something wrapping it. WebUtils.getNativeRequest
    // unwraps through any number of ServletRequestWrapper layers to find it, which is exactly what
    // AuthRequestLoggingFilter never needed (it reads its own local `wrapped` variable directly,
    // never re-resolving it through a wrapper chain).
    private String extractEmail(HttpServletRequest request) {
        ContentCachingRequestWrapper wrapper = WebUtils.getNativeRequest(request, ContentCachingRequestWrapper.class);
        if (wrapper == null) {
            return "unknown";
        }
        byte[] content = wrapper.getContentAsByteArray();
        if (content.length == 0) {
            return "unknown";
        }
        try {
            JsonNode email = objectMapper.readTree(content).get("email");
            return email != null ? email.asText() : "unknown";
        } catch (IOException e) {
            return "unknown";
        }
    }
}
