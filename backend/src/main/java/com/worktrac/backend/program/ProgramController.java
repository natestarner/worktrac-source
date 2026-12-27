package com.worktrac.backend.program;

import com.worktrac.backend.membership.RequiresPermission;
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

/**
 * Programs. Everything here is online-only except {@link #record}, which queues: what somebody did in a
 * workout must survive having no signal.
 */
@RestController
@RequestMapping("/api/people/{personId}/programs")
public class ProgramController {

    private final ProgramService programService;
    private final CurrentUser currentUser;

    public ProgramController(ProgramService programService, CurrentUser currentUser) {
        this.programService = programService;
        this.currentUser = currentUser;
    }

    @GetMapping
    @RequiresPermission(personScoped = true)
    public List<ProgramDto> list(@PathVariable Long personId) {
        return programService.list(currentUser.access(), personId);
    }

    @GetMapping("/{programId}")
    @RequiresPermission(personScoped = true)
    public ProgramDto get(@PathVariable Long personId, @PathVariable Long programId) {
        return programService.get(currentUser.access(), personId, programId);
    }

    @PostMapping
    @RequiresPermission(personScoped = true)
    public ProgramDto create(@PathVariable Long personId, @Valid @RequestBody ProgramRequest request) {
        return programService.create(currentUser.access(), personId, request);
    }

    @PutMapping("/{programId}")
    @RequiresPermission(personScoped = true)
    public ProgramDto update(@PathVariable Long personId, @PathVariable Long programId,
                             @Valid @RequestBody ProgramRequest request) {
        return programService.update(currentUser.access(), personId, programId, request);
    }

    @DeleteMapping("/{programId}")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long personId, @PathVariable Long programId) {
        programService.delete(currentUser.access(), personId, programId);
    }

    @PostMapping("/{programId}/start")
    @RequiresPermission(personScoped = true)
    public ProgramDto start(@PathVariable Long personId, @PathVariable Long programId,
                            @Valid @RequestBody StartProgramRequest request) {
        return programService.start(currentUser.access(), personId, programId, request);
    }

    @PutMapping("/{programId}/training-days")
    @RequiresPermission(personScoped = true)
    public ProgramDto setTrainingDays(@PathVariable Long personId, @PathVariable Long programId,
                                      @Valid @RequestBody TrainingDaysRequest request) {
        return programService.setTrainingDays(currentUser.access(), personId, programId, request.trainingDays());
    }

    @PostMapping("/{programId}/stop")
    @RequiresPermission(personScoped = true)
    public ProgramDto stop(@PathVariable Long personId, @PathVariable Long programId) {
        return programService.stop(currentUser.access(), personId, programId);
    }

    @PostMapping("/{programId}/entries")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void record(@PathVariable Long personId, @PathVariable Long programId,
                       @RequestBody ProgramEntryRequest request) {
        programService.record(currentUser.access(), personId, programId, request);
    }
}
