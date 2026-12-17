package com.worktrac.backend.push;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The App Store app tells the server where it can be pushed (phase 6). Every route acts on the
 * caller's own login; no user id is ever accepted.
 */
@RestController
public class PushDeviceController {

    private final PushDeviceService service;
    private final CurrentUser currentUser;

    public PushDeviceController(PushDeviceService service, CurrentUser currentUser) {
        this.service = service;
        this.currentUser = currentUser;
    }

    public record PushDeviceRequest(String token, String platform, String appId) {
    }

    @PutMapping("/api/push-devices")
    @RequiresPermission(anyMember = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void register(@RequestBody(required = false) PushDeviceRequest request) {
        if (request == null) {
            return;
        }
        service.register(currentUser.userId(), request.token(), request.platform(), request.appId());
    }

    /** Signing out: this device stops receiving this login's pushes. A POST with a body: tokens are long, and not every client sends a DELETE body. */
    @PostMapping("/api/push-devices/forget")
    @RequiresPermission(anyMember = true)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void forget(@RequestBody(required = false) PushDeviceRequest request) {
        if (request == null) {
            return;
        }
        service.forget(currentUser.userId(), request.token());
    }
}
