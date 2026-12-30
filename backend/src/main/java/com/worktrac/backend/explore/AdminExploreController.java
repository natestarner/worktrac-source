package com.worktrac.backend.explore;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The admin portal's Explore page (Duet loop 2): which login is the Huddle login in this environment,
 * and which of its routines Explore shows. Under /api/admin/**, which SecurityConfig gates to
 * hasRole("ADMIN") at the filter chain, so it is exempt from @RequiresPermission like AdminController.
 */
@RestController
@RequestMapping("/api/admin/explore")
public class AdminExploreController {

    private final ExploreService exploreService;

    public AdminExploreController(ExploreService exploreService) {
        this.exploreService = exploreService;
    }

    @GetMapping
    public AdminExploreDto view() {
        return exploreService.adminView();
    }

    @PutMapping("/login")
    public AdminExploreDto setLogin(@Valid @RequestBody AdminExploreLoginRequest request) {
        return exploreService.setLogin(request.email());
    }

    @PutMapping("/programs/{programId}")
    public AdminExploreDto setProgramShown(@PathVariable Long programId, @Valid @RequestBody AdminExploreShownRequest request) {
        return exploreService.setProgramShown(programId, request.shown());
    }

    @PutMapping("/{routineId}")
    public AdminExploreDto setShown(@PathVariable Long routineId, @Valid @RequestBody AdminExploreShownRequest request) {
        return exploreService.setShown(routineId, request.shown());
    }
}
