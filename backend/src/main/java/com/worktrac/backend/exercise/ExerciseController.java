package com.worktrac.backend.exercise;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/exercises")
public class ExerciseController {

    private final ExerciseService exerciseService;
    private final OwnExerciseVideos ownVideos;
    private final CurrentUser currentUser;

    public ExerciseController(ExerciseService exerciseService, OwnExerciseVideos ownVideos, CurrentUser currentUser) {
        this.ownVideos = ownVideos;
        this.exerciseService = exerciseService;
        this.currentUser = currentUser;
    }

    @GetMapping
    @RequiresPermission(anyMember = true)
    public List<ExerciseDto> list() {
        return exerciseService.list(currentUser.access());
    }

    @PostMapping
    @RequiresPermission(Permission.CREATE_SHARED_RESOURCE)
    public ExerciseDto add(@Valid @RequestBody ExerciseRequest request) {
        return exerciseService.add(currentUser.access(), request);
    }

    // ⚠️ EDIT_OWN, not EDIT_ANY -- so this annotation admits every member, on purpose. An
    // interceptor cannot know who created the row behind {exerciseId}, so the real decision moved
    // into ExerciseService.update (AccountAccess.mayEditSharedResource). Loosening this without
    // that check in place hands every member the whole household's catalog, and
    // HandlerPermissionCoverageTest will not notice -- it asserts an annotation exists, not which.
    @PutMapping("/{exerciseId}")
    @RequiresPermission(Permission.EDIT_OWN_SHARED_RESOURCE)
    public ExerciseDto update(@PathVariable Long exerciseId, @Valid @RequestBody ExerciseRequest request) {
        return exerciseService.update(currentUser.access(), exerciseId, request);
    }

    // Same shape as rename: EDIT_OWN admits every member, and ExerciseService.updateMuscles is
    // what refuses someone who neither added the exercise nor owns the account.
    @PutMapping("/{exerciseId}/muscles")
    @RequiresPermission(Permission.EDIT_OWN_SHARED_RESOURCE)
    public ExerciseDto updateMuscles(@PathVariable Long exerciseId, @RequestBody ExerciseMusclesRequest request) {
        return exerciseService.updateMuscles(currentUser.access(), exerciseId, request);
    }

    // Same shape again: EDIT_OWN admits every member, and ExerciseService.updateLoadType refuses
    // someone who neither added the exercise nor owns the account, and any library exercise.
    @PutMapping("/{exerciseId}/load-type")
    @RequiresPermission(Permission.EDIT_OWN_SHARED_RESOURCE)
    public ExerciseDto updateLoadType(@PathVariable Long exerciseId, @RequestBody ExerciseLoadTypeRequest request) {
        return exerciseService.updateLoadType(currentUser.access(), exerciseId, request);
    }

    // Same shape again: ExerciseService.updatePicture is what refuses someone else's exercise and any
    // library exercise.
    @PutMapping("/{exerciseId}/picture")
    @RequiresPermission(Permission.EDIT_OWN_SHARED_RESOURCE)
    public ExerciseDto updatePicture(@PathVariable Long exerciseId, @RequestBody ExercisePictureRequest request) {
        return exerciseService.updatePicture(currentUser.access(), exerciseId, request);
    }

    // A how-to video, on one of the household's own exercises. EDIT_ANY, unlike the three above: everyone who has the
    // exercise sees the video, so it is for whoever manages them all (OwnExerciseVideos says it again).
    @PostMapping("/video-lookup")
    @RequiresPermission(Permission.EDIT_ANY_SHARED_RESOURCE)
    public ExerciseVideoDto lookUpVideo(@RequestBody ExerciseVideoRequest request) {
        return ownVideos.lookUp(currentUser.access(), request.link());
    }

    @PutMapping("/{exerciseId}/video")
    @RequiresPermission(Permission.EDIT_ANY_SHARED_RESOURCE)
    public ExerciseDto updateVideo(@PathVariable Long exerciseId, @RequestBody ExerciseVideoRequest request) {
        return ownVideos.save(currentUser.access(), exerciseId, request.link());
    }

    @DeleteMapping("/{exerciseId}")
    @RequiresPermission(Permission.DELETE_SHARED_RESOURCE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable Long exerciseId) {
        exerciseService.remove(currentUser.accountId(), exerciseId);
    }
}
