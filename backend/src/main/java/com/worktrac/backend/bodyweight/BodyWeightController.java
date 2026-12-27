package com.worktrac.backend.bodyweight;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

/** One person's body weight. Every route is person-scoped, and {@link BodyWeightService} says who that lets in. */
@RestController
@RequestMapping("/api/people/{personId}")
public class BodyWeightController {

    private final BodyWeightService bodyWeightService;
    private final CurrentUser currentUser;

    public BodyWeightController(BodyWeightService bodyWeightService, CurrentUser currentUser) {
        this.bodyWeightService = bodyWeightService;
        this.currentUser = currentUser;
    }

    @PutMapping("/body-weight-tracking")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @RequiresPermission(personScoped = true)
    public void track(@PathVariable Long personId, @Valid @RequestBody BodyWeightTrackingRequest request) {
        bodyWeightService.track(currentUser.access(), personId, request.enabled(), Boolean.TRUE.equals(request.adult()));
    }

    @GetMapping("/body-weights")
    @RequiresPermission(personScoped = true)
    public List<BodyWeightDto> list(@PathVariable Long personId) {
        return bodyWeightService.list(currentUser.access(), personId);
    }

    @PutMapping("/body-weights/{date}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @RequiresPermission(personScoped = true)
    public void save(@PathVariable Long personId, @PathVariable LocalDate date, @Valid @RequestBody BodyWeightRequest request) {
        bodyWeightService.save(currentUser.access(), personId, date, request);
    }

    @DeleteMapping("/body-weights/{date}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @RequiresPermission(personScoped = true)
    public void remove(@PathVariable Long personId, @PathVariable LocalDate date) {
        bodyWeightService.remove(currentUser.access(), personId, date);
    }
}
