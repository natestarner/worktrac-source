package com.worktrac.backend.routinegroup;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Following a family routine on your own phone (phase 6). Each route is admitted for any member and
 * guarded in the service by the person it acts for ({@code requireWritablePerson}): you publish or
 * follow only as someone you may log for.
 */
@RestController
public class RoutineGroupController {

    private final RoutineGroupService service;
    private final CurrentUser currentUser;

    public RoutineGroupController(RoutineGroupService service, CurrentUser currentUser) {
        this.service = service;
        this.currentUser = currentUser;
    }

    @GetMapping("/api/routine-groups/live")
    @RequiresPermission(anyMember = true)
    public List<LiveRoutineGroup> live() {
        return service.live(currentUser.access());
    }

    @GetMapping("/api/routine-groups/{key}")
    @RequiresPermission(anyMember = true)
    public RoutineGroupView read(@PathVariable String key) {
        return service.read(currentUser.access(), key);
    }

    @PutMapping("/api/routine-groups/{key}")
    @RequiresPermission(anyMember = true)
    public RoutineGroupView publish(@PathVariable String key,
                                    @RequestBody(required = false) RoutineGroupService.PublishRequest request) {
        return service.publish(currentUser.access(), key, request);
    }

    @PostMapping("/api/routine-groups/{key}/check-in")
    @RequiresPermission(anyMember = true)
    public RoutineGroupView checkIn(@PathVariable String key,
                                    @RequestBody(required = false) RoutineGroupService.CheckInRequest request) {
        return service.checkIn(currentUser.access(), key, request);
    }
}
