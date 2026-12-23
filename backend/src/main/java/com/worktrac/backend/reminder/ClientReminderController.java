package com.worktrac.backend.reminder;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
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
}
