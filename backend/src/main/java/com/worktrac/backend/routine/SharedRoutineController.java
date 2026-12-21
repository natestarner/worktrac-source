package com.worktrac.backend.routine;

import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.ratelimit.SharedRoutineRateLimiter;
import com.worktrac.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/shared/{code}}: a shared routine as anyone with its link sees it, signed in or not
 * (Duet loop 2). permitAll in SecurityConfig, so it is exempt from {@code @RequiresPermission}
 * (HandlerPermissionCoverageTest), like the page-view beacon: the code is the whole credential, and
 * what it answers is only the routine itself (SharedRoutineDto). This is the one read of a routine
 * across households, and it is deliberate: the person sharing it chose to.
 *
 * <p>Rate-limited per IP and globally (SharedRoutineRateLimiter; the IP is never stored); over the
 * limit is a 429 the page turns into "try again in a minute". Never cached by HTTP, so Stop sharing
 * takes effect at once. Off, unknown, deleted and paused links all answer the same 404.
 */
@RestController
public class SharedRoutineController {

    private final RoutineShareService shareService;
    private final SharedRoutineRateLimiter rateLimiter;

    public SharedRoutineController(RoutineShareService shareService, SharedRoutineRateLimiter rateLimiter) {
        this.shareService = shareService;
        this.rateLimiter = rateLimiter;
    }

    @GetMapping("/api/shared/{code}")
    public ResponseEntity<SharedRoutineDto> view(@PathVariable String code, HttpServletRequest request) {
        if (!rateLimiter.tryView(ClientIpResolver.resolveClientIp(request))) {
            throw new TooManyRequestsException("Lots of people are opening this link. Try again in a minute.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(shareService.view(code));
    }
}
