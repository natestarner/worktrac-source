package com.worktrac.backend.routine;

import com.worktrac.backend.person.Person;
import com.worktrac.backend.tag.Tag;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Entity
@Table(name = "routines")
public class Routine {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "person_id", nullable = false)
    private Person person;

    @Column(nullable = false, length = 200)
    private String name;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // Where this routine sits in its person's own list -- a preference they set by dragging on
    // the Routines tab, not a derived value. Zero-based, dense within a person, and assigned by
    // RoutineService (placed at the top on create/copy, by list position on reorder). Backfilled
    // from created_at in V62 so existing households saw no change when ordering shipped.
    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    // ── Assignment provenance (V77) ────────────────────────────────────────────────────────────
    //
    // Both null for every routine anybody has ever built for themselves, which is the default shape
    // and stays that way. Set together, by RoutineService.assign, and NEVER transferred: a client
    // who edits an assigned program still has a program their trainer assigned, because the
    // question this answers is "who put this here", not "who last touched it".
    //
    // ⚠️ The USER, not the person. A trainer's own person row can be renamed or removed while the
    // credential persists, and the axis that matters here is which login acted -- the same axis
    // exercises.created_by_user_id uses. Null is legitimate and must render as naming nobody: a
    // self-made routine, or an assigner whose login has since been removed (ON DELETE SET NULL,
    // because a client must keep the program they are following).
    @Column(name = "assigned_by_user_id")
    private Long assignedByUserId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "assigned_at")
    private Instant assignedAt;

    // ── Family routines (V138, phase 2a) ───────────────────────────────────────────────────────
    //
    // `family`: shared with the whole household, on everyone's Routines tab. Off for every routine
    // until someone turns it on. A family routine's `person` is the account's primary person, whoever
    // made it (FamilyRoutines); a personal one's is whose list it is on. A property of
    // the routine, not a kind of routine, so later kinds (Timed) get it for nothing.
    //
    // `createdByUserId`: the LOGIN that made it, set once at construction and never transferred, like
    // exercises.created_by_user_id. A family routine's steps are changed under the shared-resource
    // rule (AccountAccess.mayEditSharedResource): its creator, the owner and Trusted logins. Null
    // fails closed for members (V138 explains when it is null).
    @Column(name = "is_family", nullable = false)
    private boolean family;

    @Column(name = "created_by_user_id", updatable = false)
    private Long createdByUserId;

    // ── Timed routines (V142, phase 3) ────────────────────────────────────────────────────────
    //
    // What kind of routine this is: STANDARD (every routine until phase 3, and every one built
    // without the Timed switch) or TIMED, whose steps carry their own settings (RoutineExercise's
    // step settings) and whose page shows everyone's own targets. Turning a routine Timed is gated
    // on early access (RoutineService). Turning it back keeps every step setting, hidden.
    @Column(name = "routine_type", nullable = false, length = 10)
    private String routineType = STANDARD;

    public static final String STANDARD = "standard";
    public static final String TIMED = "timed";

    // ── Rounds and sections (V147, the builder hand-off) ─────────────────────────────────────
    //
    // How many times the workout (main) steps play, and the rest between those rounds: seconds, or
    // "until ready" (a tap). The rest is kept when rounds goes back to 1. Using rounds or sections is
    // gated on early access like Timed (RoutineService), for standard and timed routines alike.
    public static final int ROUNDS_MAX = 10;

    @Column(name = "rounds", nullable = false)
    private int rounds = 1;

    @Column(name = "round_rest_seconds")
    private Integer roundRestSeconds;

    @Column(name = "round_rest_until_ready", nullable = false)
    private boolean roundRestUntilReady;

    // ── Sharing by link and copies made from one (V153, Duet loop 2) ─────────────────────────
    //
    // shareCode: the code in /r/{code}, null when not shared. Set by RoutineShareService only; Stop
    // sharing clears it and sharing again makes a new one, so a stopped link never comes back.
    // version: goes up when the routine's own content or its plan's sets and reps change
    // (RoutineService#update), never for anyone's own targets or list order. The source* fields are set once, by Add, on the copy: where it came
    // from, the label it was added under, and that routine's version then. Copy to sets only the
    // routine (markCopyOf), so a source with no version is a trainer's or parent's copy. None is a
    // foreign key (V153 says why); a missing source only means no updates.
    @Column(name = "share_code", length = 10)
    private String shareCode;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "shared_at")
    private Instant sharedAt;

    // Whether the link shows the plan's sets and reps (V226). A link from before them never does: whoever
    // sent it was told it didn't.
    @Column(name = "share_has_targets", nullable = false)
    private boolean shareHasTargets;

    @Column(name = "version", nullable = false)
    private int version = 1;

    @Column(name = "source_routine_id", updatable = false)
    private Long sourceRoutineId;

    @Column(name = "source_name", length = 100, updatable = false)
    private String sourceName;

    @Column(name = "source_version")
    private Integer sourceVersion;

    @Column(name = "update_dismissed_version")
    private Integer updateDismissedVersion;

    @Column(name = "edited_since_copy", nullable = false)
    private boolean editedSinceCopy;

    // The program this routine lives inside (V217), or null for one on a Routines list. Set once, by
    // ProgramRoutines. Such a routine is on nobody's list and has no place in one; otherwise it is a
    // routine like any other.
    @Column(name = "program_id", updatable = false)
    private Long programId;

    @OneToMany(mappedBy = "routine", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("sortOrder ASC")
    private List<RoutineExercise> exercises = new ArrayList<>();

    // The Workout's circuits (V206), empty for a routine that is one plain group. Read and written only
    // through RoutineCircuits. SUBSELECT, like the steps' alternatives: one statement for a whole list.
    @OneToMany(mappedBy = "routine", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("sortOrder ASC, id ASC")
    @Fetch(FetchMode.SUBSELECT)
    private List<RoutineCircuit> circuits = new ArrayList<>();

    // ── Tags (V203, V204) ─────────────────────────────────────────────────────────────────────
    //
    // The household's tags on this routine, the same for everyone who sees it. RoutineTags is the one
    // writer. SUBSELECT, like a step's alternatives: a list of routines costs one more read, never one per
    // routine (RoutineListQueryCostTest). Not part of `version`: a tag isn't something a copy would show.
    @ManyToMany
    @JoinTable(name = "routine_tags",
            joinColumns = @JoinColumn(name = "routine_id"),
            inverseJoinColumns = @JoinColumn(name = "tag_id"))
    @Fetch(FetchMode.SUBSELECT)
    private Set<Tag> tags = new HashSet<>();

    // Huddle's suggested workout type was taken off. The suggestion is worked out in the app, never stored.
    @Column(name = "suggested_tag_off", nullable = false)
    private boolean suggestedTagOff;

    protected Routine() {
    }

    public Routine(Person person, String name, Long createdByUserId) {
        this.person = person;
        this.name = name;
        this.createdByUserId = createdByUserId;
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

    public Person getPerson() {
        return person;
    }

    /** Whose routine it is, and its place in their list. Only {@link FamilyRoutines} moves one. */
    void moveTo(Person owner, int sortOrder) {
        this.person = owner;
        this.sortOrder = sortOrder;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public int getSortOrder() {
        return sortOrder;
    }

    public void setSortOrder(int sortOrder) {
        this.sortOrder = sortOrder;
    }

    public boolean isFamily() {
        return family;
    }

    public void setFamily(boolean family) {
        this.family = family;
    }

    public String getRoutineType() {
        return routineType;
    }

    public boolean isTimed() {
        return TIMED.equals(routineType);
    }

    public int getRounds() {
        return rounds;
    }

    public void setRounds(int rounds) {
        this.rounds = Math.max(1, Math.min(ROUNDS_MAX, rounds));
    }

    public Integer getRoundRestSeconds() {
        return roundRestSeconds;
    }

    /** 0 is none, stored as null like a step's rest. */
    public void setRoundRestSeconds(Integer roundRestSeconds) {
        this.roundRestSeconds = roundRestSeconds == null || roundRestSeconds <= 0 ? null : roundRestSeconds;
    }

    public boolean isRoundRestUntilReady() {
        return roundRestUntilReady;
    }

    public void setRoundRestUntilReady(boolean roundRestUntilReady) {
        this.roundRestUntilReady = roundRestUntilReady;
    }

    /** {@link #STANDARD} or {@link #TIMED}; anything else is refused before it gets here (RoutineRequest). */
    public void setRoutineType(String routineType) {
        this.routineType = TIMED.equals(routineType) ? TIMED : STANDARD;
    }

    public Long getCreatedByUserId() {
        return createdByUserId;
    }

    public List<RoutineExercise> getExercises() {
        return exercises;
    }

    List<RoutineCircuit> getCircuits() {
        return circuits;
    }

    public Set<Tag> getTags() {
        return tags;
    }

    public boolean isSuggestedTagOff() {
        return suggestedTagOff;
    }

    void setSuggestedTagOff(boolean suggestedTagOff) {
        this.suggestedTagOff = suggestedTagOff;
    }

    public Long getAssignedByUserId() {
        return assignedByUserId;
    }

    public Instant getAssignedAt() {
        return assignedAt;
    }

    /**
     * Stamps who assigned this program and when — set together, once, by {@code RoutineService}.
     *
     * <p>⚠️ One setter for both, deliberately. They are a pair: an {@code assignedAt} with no
     * assigner renders as "assigned by nobody, at a time", and an assigner with no timestamp cannot
     * be ordered. Two setters is how they drift apart.
     */
    public void markAssignedBy(Long userId, Instant at) {
        this.assignedByUserId = userId;
        this.assignedAt = at;
    }

    public Long getProgramId() {
        return programId;
    }

    /** Set before it is first saved: a routine is made inside a program, never moved into one. */
    void livesIn(Long programId) {
        this.programId = programId;
    }

    public String getShareCode() {
        return shareCode;
    }

    public Instant getSharedAt() {
        return sharedAt;
    }

    /** Shares under a new code. The three always change together. */
    void setShare(String code, Instant at, boolean targets) {
        this.shareCode = code;
        this.sharedAt = at;
        this.shareHasTargets = targets;
    }

    /** Whether its link showed the plan's sets and reps is kept: it says whether the copies made from it have them. */
    void stopSharing() {
        this.shareCode = null;
        this.sharedAt = null;
    }

    public boolean isShareHasTargets() {
        return shareHasTargets;
    }

    public int getVersion() {
        return version;
    }

    /** The routine's own content changed: one more version, and a copy now differs from what was added. */
    public void markContentChanged() {
        this.version++;
        if (sourceRoutineId != null) {
            this.editedSinceCopy = true;
        }
    }

    /** Only the plan's sets and reps changed. A copy isn't "edited" for it: whoever has it still has their own targets. */
    public void markPlanChanged() {
        this.version++;
    }

    public Long getSourceRoutineId() {
        return sourceRoutineId;
    }

    /**
     * A program's own copy of a routine from a Routines list, and not one that came with a program from a link:
     * those have a version of their source to be behind.
     */
    public boolean isProgramsCopy() {
        return programId != null && sourceRoutineId != null && sourceVersion == null;
    }

    public String getSourceName() {
        return sourceName;
    }

    public Integer getSourceVersion() {
        return sourceVersion;
    }

    public Integer getUpdateDismissedVersion() {
        return updateDismissedVersion;
    }

    public boolean isEditedSinceCopy() {
        return editedSinceCopy;
    }

    /**
     * This copy now matches its source at {@code version} (RoutineUpdateService). {@code stillEdited}:
     * something of the person's own was kept (the name they gave it), so the next update says so too.
     */
    public void markUpdatedFromSource(int version, boolean stillEdited) {
        this.sourceVersion = version;
        this.editedSinceCopy = stillEdited;
    }

    /** "Keep mine": no update line until the source moves past this version. */
    public void dismissUpdate(int version) {
        this.updateDismissedVersion = version;
    }

    /** Whether the source's version is newer than the one copied and the last one dismissed. */
    public boolean isBehind(int version) {
        return sourceVersion != null && version > sourceVersion
                && (updateDismissedVersion == null || version > updateDismissedVersion);
    }

    /**
     * Set once, by Copy to, on a copy made for somebody else in the account, so the original's report
     * can say who has done theirs. No label and no version: this copy is never offered updates.
     */
    public void markCopyOf(Long routineId) {
        this.sourceRoutineId = routineId;
    }

    /** Set once, by Add, on a copy made from a shared link. */
    public void markCopiedFrom(Long routineId, String name, int sourceVersion) {
        this.sourceRoutineId = routineId;
        this.sourceName = name;
        this.sourceVersion = sourceVersion;
    }
}
