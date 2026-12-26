package com.worktrac.backend.aiconnect;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.security.CurrentUser;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * What the web app calls for AI connections: the consent page ({@code /connect}) and the
 * "Connected AI apps" section in Settings. Signed in with the ordinary app session.
 *
 * <p>{@code anyMember = true} everywhere: any login may connect an AI for what it may share, and see
 * and end its own connections. Who can be SHARED is decided by AiSharing (who you can log for), and
 * seeing or ending somebody else's connection needs MANAGE_HOUSEHOLD, both in the services.
 *
 * <p>The request key travels in the BODY, never the path, so it does not land in request logs.
 * All of these are online-only (Tier-3) writes in the client: each mints or ends a credential.
 */
@RestController
@RequestMapping("/api/ai-connect")
public class AiConnectController {

    private final AiOAuthService oauth;
    private final AiConnectionsService connections;
    private final CurrentUser currentUser;

    public AiConnectController(AiOAuthService oauth, AiConnectionsService connections, CurrentUser currentUser) {
        this.oauth = oauth;
        this.connections = connections;
        this.currentUser = currentUser;
    }

    public record RequestKey(String request) {
    }

    // adult: the consent page's "I'm 18 or older" tick. Absent (a page loaded before it existed) is no.
    public record Approval(String request, List<Long> people, String timeZone, Boolean adult) {
    }

    public record Redirect(String redirectUrl) {
    }

    @PostMapping("/requests/lookup")
    @RequiresPermission(anyMember = true)
    public AiOAuthService.ConsentDetails lookup(@RequestBody RequestKey body) {
        return oauth.consentDetails(currentUser.access(), body.request());
    }

    @PostMapping("/requests/approve")
    @RequiresPermission(anyMember = true)
    public Redirect approve(@RequestBody Approval body) {
        return new Redirect(oauth.approve(currentUser.access(), currentUser.get().tokenVersion(), body.request(),
                body.people(), body.timeZone(), Boolean.TRUE.equals(body.adult())));
    }

    @PostMapping("/requests/deny")
    @RequiresPermission(anyMember = true)
    public Redirect deny(@RequestBody RequestKey body) {
        return new Redirect(oauth.deny(body.request()));
    }

    @GetMapping("/connections")
    @RequiresPermission(anyMember = true)
    public AiConnectionsService.ConnectionsDto list() {
        return connections.list(currentUser.access());
    }

    @DeleteMapping("/connections/{connectionId}")
    @RequiresPermission(anyMember = true)
    public ResponseEntity<Map<String, Object>> disconnect(@PathVariable long connectionId) {
        connections.disconnect(currentUser.access(), connectionId);
        return ResponseEntity.noContent().build();
    }
}
