package com.worktrac.backend.routine;

import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.ratelimit.SharedRoutineRateLimiter;
import com.worktrac.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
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
 *
 * <p>{@code .../preview} and {@code .../preview.jpg} are what a texted link unfurls from: the same
 * routine for the web app's share-preview function (frontend/share-preview), and the picture the card
 * shows. Both follow the link's own rule, so Stop sharing turns them off too; an app that already drew
 * the card keeps its copy, as it would any link's.
 */
@RestController
public class SharedRoutineController {

    private final RoutineShareService shareService;
    private final SharedRoutineImage image;
    private final SharedRoutineRateLimiter rateLimiter;

    public SharedRoutineController(RoutineShareService shareService, SharedRoutineImage image,
                                   SharedRoutineRateLimiter rateLimiter) {
        this.shareService = shareService;
        this.image = image;
        this.rateLimiter = rateLimiter;
    }

    @GetMapping("/api/shared/{code}")
    public ResponseEntity<SharedRoutineDto> view(@PathVariable String code, HttpServletRequest request) {
        if (!rateLimiter.tryView(ClientIpResolver.resolveClientIp(request))) {
            throw new TooManyRequestsException("Lots of people are opening this link. Try again in a minute.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(shareService.view(code));
    }

    @GetMapping("/api/shared/{code}/preview")
    public ResponseEntity<SharedRoutineDto> preview(@PathVariable String code) {
        if (!rateLimiter.tryPreview()) {
            throw new TooManyRequestsException("Lots of people are opening shared links. Try again in a minute.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(shareService.view(code));
    }

    // Always a picture for a live link: Huddle's own share image when this one can't be made just now.
    // The numbers come from the share-preview function (SharedRoutineImage.Facts); none is a picture
    // without them.
    @GetMapping("/api/shared/{code}/preview.jpg")
    public ResponseEntity<byte[]> previewImage(@PathVariable String code,
                                               @RequestParam(required = false) Integer min,
                                               @RequestParam(required = false) Integer exercises,
                                               @RequestParam(required = false) Integer rounds) {
        if (!rateLimiter.tryPreviewImage()) {
            throw new TooManyRequestsException("Lots of people are opening shared links. Try again in a minute.");
        }
        return image.of(shareService.view(code), new SharedRoutineImage.Facts(min, exercises, rounds))
                .map(jpeg -> ResponseEntity.ok()
                        .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                        .contentType(MediaType.IMAGE_JPEG)
                        .body(jpeg))
                .orElseGet(() -> ResponseEntity.status(HttpStatus.FOUND)
                        .cacheControl(CacheControl.noStore())
                        .location(image.plain())
                        .build());
    }
}
