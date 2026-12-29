package com.worktrac.backend.program;

import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.security.CurrentUser;
import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.ratelimit.SharedRoutineRateLimiter;
import com.worktrac.backend.routine.AddSharedRoutineRequest;
import com.worktrac.backend.routine.RoutineUpdateRequest;
import com.worktrac.backend.routine.ShareLinkDto;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Sharing a program by link, Add, and its creator's updates: RoutineShareController, for a program. */
@RestController
public class ProgramShareController {

    private final ProgramShareService shareService;
    private final ProgramUpdateService updateService;
    private final SharedRoutineRateLimiter rateLimiter;
    private final CurrentUser currentUser;

    public ProgramShareController(ProgramShareService shareService, ProgramUpdateService updateService,
                                  SharedRoutineRateLimiter rateLimiter, CurrentUser currentUser) {
        this.shareService = shareService;
        this.updateService = updateService;
        this.rateLimiter = rateLimiter;
        this.currentUser = currentUser;
    }

    @PostMapping("/api/people/{personId}/programs/{programId}/share")
    @RequiresPermission(personScoped = true)
    public ShareLinkDto share(@PathVariable Long personId, @PathVariable Long programId) {
        return shareService.share(currentUser.access(), personId, programId);
    }

    @DeleteMapping("/api/people/{personId}/programs/{programId}/share")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void stopSharing(@PathVariable Long personId, @PathVariable Long programId) {
        shareService.stopSharing(currentUser.access(), personId, programId);
    }

    // personScoped: ProgramShareService#add checks the person with requireWritablePerson.
    @PostMapping("/api/shared-programs/{code}/add")
    @RequiresPermission(personScoped = true)
    public AddSharedProgramResult add(@PathVariable String code, @Valid @RequestBody AddSharedRoutineRequest request) {
        if (!rateLimiter.tryAdd(currentUser.access().userId())) {
            throw new TooManyRequestsException("That's a lot of programs at once. Try again in a little while.");
        }
        return shareService.add(currentUser.access(), code, request.personId());
    }

    @GetMapping("/api/people/{personId}/programs/{programId}/update")
    @RequiresPermission(personScoped = true)
    public ProgramUpdateDto changes(@PathVariable Long personId, @PathVariable Long programId) {
        return updateService.changes(currentUser.access(), personId, programId);
    }

    @PostMapping("/api/people/{personId}/programs/{programId}/update")
    @RequiresPermission(personScoped = true)
    public ProgramDto update(@PathVariable Long personId, @PathVariable Long programId,
                             @Valid @RequestBody RoutineUpdateRequest request) {
        return updateService.update(currentUser.access(), personId, programId, request.version());
    }

    @PostMapping("/api/people/{personId}/programs/{programId}/update/dismiss")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void keepMine(@PathVariable Long personId, @PathVariable Long programId,
                         @Valid @RequestBody RoutineUpdateRequest request) {
        updateService.dismiss(currentUser.access(), personId, programId, request.version());
    }
}
