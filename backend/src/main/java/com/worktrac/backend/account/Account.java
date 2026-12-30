package com.worktrac.backend.account;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Entity
@Table(name = "accounts")
public class Account {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(name = "default_unit", nullable = false, length = 2)
    private String defaultUnit = "lb";

    // Whether a MEMBER login sees the whole household or only themselves (V66).
    //
    // ⚠️ THE SETTER IS GATED BY A PLAN, NOT BY ITS OWN ABSENCE. It shipped with no setter at all,
    // which made "forced ON for a family tier" a property of the code rather than a check somebody
    // could flip -- and V66's header said the tier that needed it would add the setter, the
    // endpoint and the toggle together. Pro is that tier, and this is that setter.
    //
    // What replaces the absence is PlanFeature.PRIVATE_MEMBERS: a plan that does not hold it cannot
    // reach the endpoint at all, so Free and Plus are still forced ON -- now by an explicit gate
    // that says WHY rather than by a missing method that says nothing. Do not call this from
    // anywhere but AccountService.setMemberVisibility, which is where that gate lives.
    @Column(name = "members_see_everyone", nullable = false)
    private boolean membersSeeEveryone = true;

    // Whether the app draws the muscle highlighter (the shaded body diagrams) for this account (V102).
    // Off by default; the owner turns it on in Settings. Chrome only: nothing on the server reads it.
    @Column(name = "muscle_map_enabled", nullable = false)
    private boolean muscleMapEnabled = false;

    // The plates the household owns, in PlatePairs' format, or null for a full gym set (V198). Nothing on
    // the server reads it: the app works out the plates for a bar.
    @Column(name = "plate_pairs", length = 200)
    private String platePairs;

    // Early access (V137): the unreleased features switched on for this household alone, as
    // comma-separated EarlyAccessFeature keys, or null for none. Read through hasEarlyAccess, which
    // also counts released features; written only by the admin portal (setEarlyAccess).
    @Column(name = "early_access", length = 200)
    private String earlyAccess;

    // Whether this household's sharing is switched off, from the admin portal (V231, SharingSwitchService).
    @Column(name = "sharing_off", nullable = false)
    private boolean sharingOff = false;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected Account() {
    }

    public Account(String name) {
        this.name = name;
    }

    @PrePersist
    void prePersist() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public Long getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getDefaultUnit() {
        return defaultUnit;
    }

    public void setDefaultUnit(String defaultUnit) {
        this.defaultUnit = defaultUnit;
    }

    public boolean isMembersSeeEveryone() {
        return membersSeeEveryone;
    }

    public void setMembersSeeEveryone(boolean membersSeeEveryone) {
        this.membersSeeEveryone = membersSeeEveryone;
    }

    public boolean isMuscleMapEnabled() {
        return muscleMapEnabled;
    }

    public void setMuscleMapEnabled(boolean muscleMapEnabled) {
        this.muscleMapEnabled = muscleMapEnabled;
    }

    public String getPlatePairs() {
        return platePairs;
    }

    public void setPlatePairs(String platePairs) {
        this.platePairs = platePairs;
    }

    public boolean isSharingOff() {
        return sharingOff;
    }

    void setSharingOff(boolean sharingOff) {
        this.sharingOff = sharingOff;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    /**
     * Whether this household has the feature: released to everyone, or switched on for this household
     * alone from the admin portal (V137). The one answer the server's gates and AccountDto both read.
     */
    public boolean hasEarlyAccess(EarlyAccessFeature feature) {
        return feature.released() || switchedOn().contains(feature);
    }

    /** Every feature this household has, released ones included: what the app is told (AccountDto). */
    public List<EarlyAccessFeature> earlyAccess() {
        return Arrays.stream(EarlyAccessFeature.values()).filter(this::hasEarlyAccess).toList();
    }

    /** Only the features switched on for this household (the admin portal shows these). */
    public Set<EarlyAccessFeature> switchedOn() {
        Set<EarlyAccessFeature> on = EnumSet.noneOf(EarlyAccessFeature.class);
        if (earlyAccess == null || earlyAccess.isBlank()) {
            return on;
        }
        // A key this build doesn't know (written by a newer build, or since retired) is skipped, never a
        // throw: the column is read on every /me.
        for (String key : earlyAccess.split(",")) {
            EarlyAccessFeature.fromKey(key).ifPresent(on::add);
        }
        return on;
    }

    /** Switches one feature on or off for this household. Only the admin portal calls this. */
    public void setEarlyAccess(EarlyAccessFeature feature, boolean on) {
        Set<EarlyAccessFeature> features = switchedOn();
        if (on) {
            features.add(feature);
        } else {
            features.remove(feature);
        }
        earlyAccess = features.isEmpty()
                ? null
                : features.stream().map(EarlyAccessFeature::key).sorted().collect(Collectors.joining(","));
    }
}
