package com.worktrac.backend.reminder;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Online-only: a reminder that waited in a queue would arrive after the moment it was about. */
@RestController
public class ClientReminderController {

    private final ClientReminderService service;
    private final CurrentUser currentUser;

    public ClientReminderController(ClientReminderService service, CurrentUser currentUser) {
        this.service = service;
        this.currentUser = currentUser;
    }

    @PostMapping("/api/people/{personId}/reminder")
    @RequiresPermission(personScoped = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remind(@PathVariable Long personId) {
        service.remind(currentUser.access(), personId);
    }

    public record TrainerMessages(@NotNull Boolean on) {
    }

    /** The client's own switch. Acts on the caller's login; no person id is ever accepted. */
    @GetMapping("/api/trainer-messages")
    @RequiresPermission(anyMember = true)
    public TrainerMessages trainerMessages() {
        return new TrainerMessages(service.wantsMessages(currentUser.access()));
    }

    @PutMapping("/api/trainer-messages")
    @RequiresPermission(anyMember = true)
    public TrainerMessages setTrainerMessages(@Valid @RequestBody TrainerMessages request) {
        service.setWantsMessages(currentUser.access(), request.on());
        return request;
    }
}
