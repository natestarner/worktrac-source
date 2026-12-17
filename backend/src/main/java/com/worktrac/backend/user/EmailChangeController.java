package com.worktrac.backend.user;

import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import com.worktrac.backend.user.dto.AuthResponse;
import com.worktrac.backend.user.dto.ConfirmEmailChangeRequest;
import com.worktrac.backend.user.dto.PendingEmailChangeDto;
import com.worktrac.backend.user.dto.StartEmailChangeRequest;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Changing the email YOUR OWN login signs in with ({@link EmailChangeService}). Under
 * {@code /api/user} like the password routes, because the address belongs to a login, not to a
 * household; and not on AuthController, whose routes are permitAll.
 *
 * <p>The "This wasn't me" link's routes ARE on AuthController: whoever opens it has no session.
 */
@RestController
@RequestMapping("/api/user/email/change")
public class EmailChangeController {

    private final EmailChangeService emailChangeService;
    private final CurrentUser currentUser;

    public EmailChangeController(EmailChangeService emailChangeService, CurrentUser currentUser) {
        this.emailChangeService = emailChangeService;
        this.currentUser = currentUser;
    }

    /** The change waiting for its code, or 204: lets the dialog pick up where it left off. */
    @GetMapping
    @RequiresPermission(Permission.CHANGE_OWN_EMAIL)
    public ResponseEntity<PendingEmailChangeDto> pending() {
        return emailChangeService.pending(currentUser.userId())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** Checks the password (or Apple / Google) and mails a code to the new address. Nothing changes yet. */
    @PostMapping
    @RequiresPermission(Permission.CHANGE_OWN_EMAIL)
    public PendingEmailChangeDto start(@Valid @RequestBody StartEmailChangeRequest request) {
        return emailChangeService.start(currentUser.userId(), request);
    }

    @PostMapping("/resend")
    @RequiresPermission(Permission.CHANGE_OWN_EMAIL)
    public PendingEmailChangeDto resend() {
        return emailChangeService.resend(currentUser.userId());
    }

    /**
     * The code is right: the email changes and the answer is a REPLACEMENT SESSION, because the
     * change bumps token_version (every other device signs out). The client must swap it in, exactly
     * as after a password change.
     */
    @PostMapping("/confirm")
    @RequiresPermission(Permission.CHANGE_OWN_EMAIL)
    public AuthResponse confirm(@Valid @RequestBody ConfirmEmailChangeRequest request) {
        return emailChangeService.confirm(currentUser.userId(), currentUser.accountId(), request.code());
    }

    @DeleteMapping
    @RequiresPermission(Permission.CHANGE_OWN_EMAIL)
    public ResponseEntity<Void> cancel() {
        emailChangeService.cancel(currentUser.userId());
        return ResponseEntity.noContent().build();
    }
}
