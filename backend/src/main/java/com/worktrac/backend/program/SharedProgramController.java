package com.worktrac.backend.program;

import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.ratelimit.SharedRoutineRateLimiter;
import com.worktrac.backend.routine.SharedRoutineImage;
import com.worktrac.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /api/shared-programs/{code}}: a shared program as anyone with its link sees it, signed in or not,
 * and what a texted link unfurls from. Everything SharedRoutineController says of a routine's link holds here:
 * permitAll, the code is the whole credential, one 404 for every link that isn't live, never cached by HTTP,
 * and the same limits, counted together with a routine's.
 */
@RestController
public class SharedProgramController {

    private final ProgramShareService shareService;
    private final SharedRoutineImage image;
    private final SharedRoutineRateLimiter rateLimiter;

    public SharedProgramController(ProgramShareService shareService, SharedRoutineImage image,
                                   SharedRoutineRateLimiter rateLimiter) {
        this.shareService = shareService;
        this.image = image;
        this.rateLimiter = rateLimiter;
    }

    @GetMapping("/api/shared-programs/{code}")
    public ResponseEntity<SharedProgramDto> view(@PathVariable String code, HttpServletRequest request) {
        if (!rateLimiter.tryView(ClientIpResolver.resolveClientIp(request))) {
            throw new TooManyRequestsException("Lots of people are opening this link. Try again in a minute.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(shareService.view(code));
    }

    @GetMapping("/api/shared-programs/{code}/preview")
    public ResponseEntity<SharedProgramDto> preview(@PathVariable String code) {
        if (!rateLimiter.tryPreview()) {
            throw new TooManyRequestsException("Lots of people are opening shared links. Try again in a minute.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(shareService.view(code));
    }

    @GetMapping("/api/shared-programs/{code}/preview.jpg")
    public ResponseEntity<byte[]> previewImage(@PathVariable String code) {
        if (!rateLimiter.tryPreviewImage()) {
            throw new TooManyRequestsException("Lots of people are opening shared links. Try again in a minute.");
        }
        SharedProgramDto program = shareService.view(code);
        return image.of(program.routines(), SharedRoutineImage.Words.ofProgram(program.weeks(), program.workoutCount()))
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
