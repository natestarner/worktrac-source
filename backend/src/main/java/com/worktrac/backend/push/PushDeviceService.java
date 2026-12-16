package com.worktrac.backend.push;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.Set;

/** Registers and forgets the devices a login can be pushed to (phase 6). Acts on the caller's own login only. */
@Service
public class PushDeviceService {

    static final int TOKEN_MAX = 200;
    static final Set<String> PLATFORMS = Set.of("ios", "android");

    private final PushDeviceRepository repository;
    private final Clock clock;

    public PushDeviceService(PushDeviceRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    /**
     * Records this device for the login. A token another login registered moves to this one: the
     * device now belongs to whoever is signed in on it. A malformed token or platform is ignored, never
     * refused -- the app registers in the background and has nothing to show a refusal on.
     */
    @Transactional
    public void register(Long userId, String token, String platform, String appId) {
        String clean = token == null ? "" : token.trim();
        if (clean.isEmpty() || clean.length() > TOKEN_MAX || !clean.matches("[A-Za-z0-9:_\\-]+")) {
            return;
        }
        String cleanPlatform = platform == null ? "ios" : platform.trim().toLowerCase();
        if (!PLATFORMS.contains(cleanPlatform)) {
            return;
        }
        String cleanApp = appId == null || appId.isBlank() ? null : appId.trim();
        if (cleanApp != null && cleanApp.length() > 100) {
            cleanApp = cleanApp.substring(0, 100);
        }
        var now = clock.instant();
        var existing = repository.findByToken(clean);
        if (existing.isPresent()) {
            existing.get().seen(userId, cleanPlatform, cleanApp, now);
        } else {
            repository.save(new PushDevice(userId, clean, cleanPlatform, cleanApp, now));
        }
    }

    /** Signing out on the device: forget it for this login (another login's registration is not ours to remove). */
    @Transactional
    public void forget(Long userId, String token) {
        if (token == null || token.isBlank()) {
            return;
        }
        repository.deleteByTokenAndUserId(token.trim(), userId);
    }

    @Transactional
    public void forgetDead(String token) {
        repository.deleteByToken(token);
    }
}
