package com.worktrac.backend.admin;

import com.worktrac.backend.account.EarlyAccessService;
import com.worktrac.backend.account.SharingSwitchService;
import com.worktrac.backend.billing.CompGrantService;
import com.worktrac.backend.exercise.ExerciseVideoRepository;
import com.worktrac.backend.exercise.TurnedOffVideoRepository;
import com.worktrac.backend.exercise.YouTubeLinks;
import com.worktrac.backend.security.CurrentUser;
import org.springframework.boot.health.actuate.endpoint.HealthEndpoint;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.worktrac.backend.common.ServerErrorRecorder;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;

// Every route here is gated by SecurityConfig (/api/admin/** -> hasRole('ADMIN')), so
// unlike every other controller in the app it deliberately does NOT scope by
// CurrentUser.accountId() -- that's the entire point of this controller.
//
// That gate is route-level rather than per-method, and it is NOT merely a claim on the token:
// JwtAuthenticationFilter re-checks the caller's email against ADMIN_EMAILS on every single
// request and can only ever demote. So a route added here inherits the full gate automatically --
// and, just as importantly, a route added to a NEW controller class does not inherit
// HandlerPermissionCoverageTest's exemption and will fail the build until it is listed there.
// Keep admin routes on this class unless there is a reason (like TestDataAdminController's
// @Profile gating) to do otherwise.
@RestController
@RequestMapping("/api/admin")
public class AdminController {

    private final AdminService adminService;
    private final HealthEndpoint healthEndpoint;
    private final CompGrantService compGrantService;
    private final CurrentUser currentUser;
    private final ExerciseVideoRepository exerciseVideoRepository;
    private final AdminObservabilityRepository observabilityRepository;
    private final Clock clock;
    private final EarlyAccessService earlyAccessService;
    private final TurnedOffVideoRepository turnedOffVideos;
    private final SharingSwitchService sharingSwitchService;
    private final WantedExercises wantedExercises;

    public AdminController(AdminService adminService, HealthEndpoint healthEndpoint,
                            CompGrantService compGrantService, CurrentUser currentUser,
                            ExerciseVideoRepository exerciseVideoRepository,
                            AdminObservabilityRepository observabilityRepository, Clock clock,
                            EarlyAccessService earlyAccessService, TurnedOffVideoRepository turnedOffVideos,
                            SharingSwitchService sharingSwitchService, WantedExercises wantedExercises) {
        this.wantedExercises = wantedExercises;
        this.turnedOffVideos = turnedOffVideos;
        this.sharingSwitchService = sharingSwitchService;
        this.earlyAccessService = earlyAccessService;
        this.observabilityRepository = observabilityRepository;
        this.adminService = adminService;
        this.healthEndpoint = healthEndpoint;
        this.compGrantService = compGrantService;
        this.currentUser = currentUser;
        this.exerciseVideoRepository = exerciseVideoRepository;
        this.clock = clock;
    }

    @GetMapping("/overview")
    public AdminOverviewDto overview() {
        return adminService.overview();
    }

    @GetMapping("/accounts")
    public List<AdminAccountDto> accounts() {
        return adminService.listAccounts();
    }

    @GetMapping("/people")
    public List<AdminPersonDto> people() {
        return adminService.listPeople();
    }

    // Every login in every household: how it signs in, when it was last used, on what. Read-only.
    @GetMapping("/logins")
    public List<AdminLoginDto> logins() {
        return adminService.listLogins();
    }

    @GetMapping("/pending-registrations")
    public List<AdminPendingRegistrationDto> pendingRegistrations() {
        return adminService.listPendingRegistrations();
    }

    @GetMapping("/registration-events")
    public List<AdminRegistrationEventDto> registrationEvents() {
        return adminService.listRegistrationEvents();
    }

    // The one mutating admin endpoint -- a narrow, sanctioned exception to the read-only
    // invariant everywhere else in this controller (see class comment): this is alerting
    // *configuration*, not application data.
    @GetMapping("/registration-alert-settings")
    public AdminRegistrationAlertSettingsDto registrationAlertSettings() {
        return adminService.getRegistrationAlertSettings();
    }

    @PutMapping("/registration-alert-settings")
    public AdminRegistrationAlertSettingsDto updateRegistrationAlertSettings(
            @RequestBody AdminRegistrationAlertSettingsDto request) {
        return adminService.updateRegistrationAlertSettings(request);
    }

    @GetMapping("/contact-messages")
    public List<AdminContactMessageDto> contactMessages() {
        return adminService.contactMessages();
    }

    // The how-to video curation queue: library exercises with no video to show. Read-only.
    @GetMapping("/library-videos")
    public AdminLibraryVideosDto libraryVideos() {
        int[] counts = exerciseVideoRepository.libraryVideoCounts();
        List<AdminLibraryVideosDto.Missing> missing = exerciseVideoRepository.libraryWithoutActiveVideo().stream()
                .map(row -> new AdminLibraryVideosDto.Missing(row.exerciseId(), row.exerciseName(),
                        row.videoId() == null ? "none" : "unavailable", row.videoId(), row.checkedAt(),
                        row.peopleUsing()))
                .toList();
        return new AdminLibraryVideosDto(counts[0], counts[1], missing);
    }

    // The Exercises tab: what people added as their own, by how many households wanted it. Read-only, names no one, and
    // leaves out any name too few households added (WantedExercises).
    @GetMapping("/wanted-exercises")
    public AdminWantedExercisesDto wantedExercises() {
        return wantedExercises.report();
    }

    // The Errors tab: server failures requests were answered with (ServerErrorRecorder). Read-only.
    @GetMapping("/errors")
    public AdminErrorsDto errors() {
        Instant now = clock.instant();
        Instant dayAgo = now.minus(Duration.ofDays(1));
        Instant weekAgo = now.minus(Duration.ofDays(7));
        return new AdminErrorsDto(
                observabilityRepository.errorsSince(dayAgo),
                observabilityRepository.errorsSince(weekAgo),
                observabilityRepository.errorsSince(now.minus(Duration.ofDays(30))),
                ServerErrorRecorder.PER_MINUTE,
                observabilityRepository.errorGroups(dayAgo, weekAgo),
                observabilityRepository.recentErrors(200));
    }

    // The Pages tab: anonymous daily page counts (PageViewController) and the sign-up funnel. Read-only.
    @GetMapping("/page-views")
    public AdminPageViewsDto pageViews() {
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        return new AdminPageViewsDto(
                observabilityRepository.pages(today),
                observabilityRepository.days(today, 30),
                observabilityRepository.referrers(today),
                observabilityRepository.funnel(today, clock.instant().minus(Duration.ofDays(30))),
                observabilityRepository.firstWorkouts(clock.instant()));
    }

    @GetMapping("/health")
    public AdminHealthDto health() {
        String status = healthEndpoint.health().getStatus().getCode();
        return new AdminHealthDto(status, clock.instant());
    }

    // SANCTIONED WRITE EXCEPTION #3 -- granting and removing a comp. See
    // .claude/rules/admin-portal.md for the sign-off and docs/architecture/billing.md for why this
    // replaced COMPED_EMAILS (which made handing somebody a free plan a deploy).
    //
    // ⚠️ THE ACTING ADMIN COMES FROM THE SECURITY CONTEXT, NEVER FROM THE BODY. currentUser.get()
    // returns a principal JwtAuthenticationFilter already validated in full -- signature, expiry,
    // no scp claim, token version against the live user row, and a membership that still exists --
    // and whose ADMIN authority was re-checked against ADMIN_EMAILS on this very request. An
    // actorEmail field on AdminCompRequest would let a caller write anybody's name into the audit
    // trail, which is the one thing that would make the trail worthless.
    //
    // 204 rather than the updated row: rebuilding one AdminAccountDto means re-running every
    // aggregate listAccounts() computes, and the client already refetches (the same shape the
    // alert-settings panel uses).
    @PostMapping("/accounts/{accountId}/comp")
    public ResponseEntity<Void> grantComp(@PathVariable Long accountId,
                                           @RequestBody AdminCompRequest request) {
        compGrantService.grant(accountId, request.plan(), request.band(), request.note(),
                currentUser.get().email());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/accounts/{accountId}/comp")
    public ResponseEntity<Void> revokeComp(@PathVariable Long accountId) {
        compGrantService.revoke(accountId, currentUser.get().email());
        return ResponseEntity.noContent().build();
    }

    // SANCTIONED WRITE EXCEPTION #4 -- a household's early-access switches (V137). Signed off in the
    // timed and family routines plan (Nate, 2026-12-04: "a switch per household, set from the admin
    // portal ... production included"). It changes only which unreleased features a household sees,
    // never any of its data. The acting admin comes from the security context, as for a comp, and is
    // logged by EarlyAccessService. 204, and the Accounts tab refetches.
    @PutMapping("/accounts/{accountId}/early-access/{feature}")
    public ResponseEntity<Void> setEarlyAccess(@PathVariable Long accountId, @PathVariable String feature,
                                               @RequestBody AdminEarlyAccessRequest request) {
        earlyAccessService.set(accountId, feature, request.enabled(), currentUser.get().email());
        return ResponseEntity.noContent().build();
    }

    // SANCTIONED WRITE EXCEPTION #5 -- turning a how-to video off (V230), and exception #6, a household's sharing
    // (V231). Signed off in the how-to videos plan (Nate, 2026-12-28): what Huddle does when somebody reports a video
    // that came with a shared routine. Neither changes or deletes anything a household has: taking the switch away
    // brings the video or the links back. The acting admin comes from the security context, as for a comp.
    @GetMapping("/turned-off-videos")
    public List<TurnedOffVideoRepository.TurnedOffVideo> turnedOffVideos() {
        return turnedOffVideos.all();
    }

    @PostMapping("/turned-off-videos")
    public ResponseEntity<Void> turnOffVideo(@RequestBody AdminTurnOffVideoRequest request) {
        String videoId = YouTubeLinks.idOf(request.video())
                .orElseThrow(() -> new IllegalArgumentException("That isn't a YouTube video link or id."));
        turnedOffVideos.turnOff(videoId, clock.instant(), currentUser.get().email());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/turned-off-videos/{videoId}")
    public ResponseEntity<Void> turnOnVideo(@PathVariable String videoId) {
        turnedOffVideos.turnOn(videoId);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/accounts/{accountId}/sharing")
    public ResponseEntity<Void> setSharing(@PathVariable Long accountId, @RequestBody AdminSharingRequest request) {
        sharingSwitchService.set(accountId, request.off(), currentUser.get().email());
        return ResponseEntity.noContent().build();
    }
}
