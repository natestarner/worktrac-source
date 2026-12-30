package com.worktrac.backend.cover;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * A creator's cover photo on their own routine or program: POST one, PUT how it is framed, DELETE it. The photo
 * is the whole body, a JPEG, with its framing in the address. Online-only on the client, like every routine
 * write ({@link CoverService} for who may).
 */
@RestController
@ResponseStatus(HttpStatus.NO_CONTENT)
public class CoverController {

    public record FramingRequest(@NotNull Double x, @NotNull Double y, @NotNull Double zoom) {

        Framing framing() {
            return Framing.of(x, y, zoom);
        }
    }

    private final CoverService covers;
    private final CurrentUser currentUser;

    public CoverController(CoverService covers, CurrentUser currentUser) {
        this.covers = covers;
        this.currentUser = currentUser;
    }

    @PostMapping(path = "/api/people/{personId}/routines/{routineId}/cover", consumes = MediaType.IMAGE_JPEG_VALUE)
    @RequiresPermission(personScoped = true)
    public void addToRoutine(@PathVariable Long personId, @PathVariable Long routineId, @RequestBody byte[] photo,
                             @RequestParam double x, @RequestParam double y, @RequestParam double zoom) {
        covers.addToRoutine(currentUser.access(), personId, routineId, photo, Framing.of(x, y, zoom));
    }

    @PutMapping("/api/people/{personId}/routines/{routineId}/cover")
    @RequiresPermission(personScoped = true)
    public void frameOnRoutine(@PathVariable Long personId, @PathVariable Long routineId,
                               @Valid @RequestBody FramingRequest request) {
        covers.frameOnRoutine(currentUser.access(), personId, routineId, request.framing());
    }

    @DeleteMapping("/api/people/{personId}/routines/{routineId}/cover")
    @RequiresPermission(personScoped = true)
    public void removeFromRoutine(@PathVariable Long personId, @PathVariable Long routineId) {
        covers.removeFromRoutine(currentUser.access(), personId, routineId);
    }

    @PostMapping(path = "/api/people/{personId}/programs/{programId}/cover", consumes = MediaType.IMAGE_JPEG_VALUE)
    @RequiresPermission(personScoped = true)
    public void addToProgram(@PathVariable Long personId, @PathVariable Long programId, @RequestBody byte[] photo,
                             @RequestParam double x, @RequestParam double y, @RequestParam double zoom) {
        covers.addToProgram(currentUser.access(), personId, programId, photo, Framing.of(x, y, zoom));
    }

    @PutMapping("/api/people/{personId}/programs/{programId}/cover")
    @RequiresPermission(personScoped = true)
    public void frameOnProgram(@PathVariable Long personId, @PathVariable Long programId,
                               @Valid @RequestBody FramingRequest request) {
        covers.frameOnProgram(currentUser.access(), personId, programId, request.framing());
    }

    @DeleteMapping("/api/people/{personId}/programs/{programId}/cover")
    @RequiresPermission(personScoped = true)
    public void removeFromProgram(@PathVariable Long personId, @PathVariable Long programId) {
        covers.removeFromProgram(currentUser.access(), personId, programId);
    }
}
