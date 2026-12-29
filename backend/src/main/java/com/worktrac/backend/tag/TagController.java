package com.worktrac.backend.tag;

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

// The household's shared tag vocabulary. Everyone in a household sees the same tags, and a
// trainer's client the ones on their own things (TagService.list); these
// endpoints power tag autocomplete and the Tags manager in Settings. Assigning tags to a
// person's exercise lives on PersonExerciseController (PUT .../exercises/{id}/tags).
@RestController
@RequestMapping("/api/tags")
public class TagController {

    private final TagService tagService;
    private final CurrentUser currentUser;

    public TagController(TagService tagService, CurrentUser currentUser) {
        this.tagService = tagService;
        this.currentUser = currentUser;
    }

    @GetMapping
    @RequiresPermission(anyMember = true)
    public List<TagDto> list() {
        return tagService.list(currentUser.access());
    }

    @PostMapping
    @RequiresPermission(Permission.CREATE_SHARED_RESOURCE)
    public TagDto create(@Valid @RequestBody TagRequest request) {
        return tagService.create(currentUser.access(), request.name());
    }

    // EDIT_OWN, not EDIT_ANY -- see ExerciseController's PUT for the full warning. The real
    // decision is in TagService.rename.
    @PutMapping("/{tagId}")
    @RequiresPermission(Permission.EDIT_OWN_SHARED_RESOURCE)
    public TagDto rename(@PathVariable Long tagId, @Valid @RequestBody TagRequest request) {
        return tagService.rename(currentUser.access(), tagId, request.name());
    }

    // DELETE_OWN, not DELETE_SHARED_RESOURCE -- every member holds it, precisely so the
    // interceptor lets them through: it cannot know who created the row behind a {tagId}, or
    // whether anyone else has applied it. TagService.delete is what actually decides both.
    @DeleteMapping("/{tagId}")
    @RequiresPermission(Permission.DELETE_OWN_SHARED_RESOURCE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long tagId) {
        tagService.delete(currentUser.access(), tagId);
    }
}
