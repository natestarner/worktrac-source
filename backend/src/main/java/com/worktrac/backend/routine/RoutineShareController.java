package com.worktrac.backend.routine;

import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.explore.ExploreService;
import com.worktrac.backend.explore.GalleryDto;
import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.ratelimit.SharedRoutineRateLimiter;
import com.worktrac.backend.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Sharing a routine by link, Add, and Explore (Duet loop 2). Every write here is online-only on the
 * client (useGatedMutation): none is idempotent enough to replay from an outbox, and each answers
 * with what the screen shows next.
 */
@RestController
public class RoutineShareController {

    private final RoutineShareService shareService;
    private final RoutineUpdateService updateService;
    private final ExploreService exploreService;
    private final SharedRoutineRateLimiter rateLimiter;
    private final CurrentUser currentUser;

    public RoutineShareController(RoutineShareService shareService, RoutineUpdateService updateService,
                                  ExploreService exploreService, SharedRoutineRateLimiter rateLimiter, CurrentUser currentUser) {
        this.shareService = shareService;
        this.updateService = updateService;
        this.exploreService = exploreService;
        this.rateLimiter = rateLimiter;
        this.currentUser = currentUser;
    }

    @PostMapping("/api/people/{personId}/routines/{routineId}/share")
    @RequiresPermission(personScoped = true)
    public ShareLinkDto share(@PathVariable Long personId, @PathVariable Long routineId,
                              // Absent from a build whose sheet says they stay behind (V226).
                              @RequestParam(defaultValue = "false") boolean targets) {
        return shareService.share(currentUser.access(), personId, routineId, targets);
    }

    @DeleteMapping("/api/people/{personId}/routines/{routineId}/share")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void stopSharing(@PathVariable Long personId, @PathVariable Long routineId) {
        shareService.stopSharing(currentUser.access(), personId, routineId);
    }

    // personScoped: RoutineShareService#add checks the person with requireWritablePerson.
    @PostMapping("/api/shared/{code}/add")
    @RequiresPermission(personScoped = true)
    public AddSharedRoutineResult add(@PathVariable String code, @Valid @RequestBody AddSharedRoutineRequest request) {
        if (!rateLimiter.tryAdd(currentUser.access().userId())) {
            throw new TooManyRequestsException("That's a lot of routines at once. Try again in a little while.");
        }
        return shareService.add(currentUser.access(), code, request.personId());
    }

    // "Pat S. updated this routine" on a copy: what changed, Update my copy, Keep mine.
    @GetMapping("/api/people/{personId}/routines/{routineId}/update")
    @RequiresPermission(personScoped = true)
    public RoutineUpdateDto changes(@PathVariable Long personId, @PathVariable Long routineId) {
        return updateService.changes(currentUser.access(), personId, routineId);
    }

    @PostMapping("/api/people/{personId}/routines/{routineId}/update")
    @RequiresPermission(personScoped = true)
    public RoutineDto update(@PathVariable Long personId, @PathVariable Long routineId,
                             @Valid @RequestBody RoutineUpdateRequest request) {
        return updateService.update(currentUser.access(), personId, routineId, request.version());
    }

    @PostMapping("/api/people/{personId}/routines/{routineId}/update/dismiss")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void keepMine(@PathVariable Long personId, @PathVariable Long routineId,
                         @Valid @RequestBody RoutineUpdateRequest request) {
        updateService.dismiss(currentUser.access(), personId, routineId, request.version());
    }

    @GetMapping("/api/gallery")
    @RequiresPermission(anyMember = true)
    public GalleryDto gallery() {
        return exploreService.gallery();
    }
}
