package com.worktrac.backend.routine;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

@RestController
public class RoutineRunController {

    private final RoutineRunService routineRunService;
    private final CurrentUser currentUser;

    public RoutineRunController(RoutineRunService routineRunService, CurrentUser currentUser) {
        this.routineRunService = routineRunService;
        this.currentUser = currentUser;
    }

    /**
     * When the device ended a routine run. A durable write from the outbox, so it is lenient the way a
     * live set is: no bean validation, an unknown key is a quiet no-op, and a body that omits the time
     * ends the run now. A PUT, and idempotent: the first end wins.
     */
    public record EndRoutineRunRequest(Instant endedAt) {
    }

    @PutMapping("/api/people/{personId}/routine-runs/{key}/end")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void end(@PathVariable Long personId, @PathVariable String key,
                    @RequestBody(required = false) EndRoutineRunRequest request) {
        routineRunService.end(currentUser.access(), personId, key, request == null ? null : request.endedAt());
    }

    @GetMapping("/api/people/{personId}/routines/{routineId}/report")
    @RequiresPermission(personScoped = true)
    public RoutineReportDto report(@PathVariable Long personId, @PathVariable Long routineId) {
        return routineRunService.report(currentUser.access(), personId, routineId);
    }
}
