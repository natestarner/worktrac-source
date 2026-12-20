package com.worktrac.backend.devlogin;

import com.worktrac.backend.user.dto.AuthResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * The API behind the frontend's {@code /dev-login} page. Local profile only -- see
 * {@link DevLoginService} for why, and {@link DevLoginSecurityConfig} for how it is reached without
 * a session. An address outside the seeded pattern is a 404, like an unknown one.
 */
@RestController
@Profile("local")
@RequestMapping("/api/dev/login")
public class DevLoginController {

    private final DevLoginService devLoginService;

    public DevLoginController(DevLoginService devLoginService) {
        this.devLoginService = devLoginService;
    }

    @GetMapping("/accounts")
    public List<DevLoginAccount> accounts() {
        return devLoginService.accounts();
    }

    @PostMapping
    public ResponseEntity<AuthResponse> signIn(@Valid @RequestBody DevLoginRequest request) {
        return devLoginService.signIn(request.email())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    public record DevLoginRequest(@NotBlank String email) {
    }
}
