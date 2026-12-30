package com.worktrac.backend.program;

import com.worktrac.backend.person.Person;
import jakarta.persistence.CascadeType;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapKeyColumn;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Routines arranged over several weeks (V215), followed in order.
 *
 * <p>It holds what the program IS. Who is doing it, and what they did, are {@link ProgramPerson} and
 * {@link ProgramEntry}. Which workout is next is stored nowhere: the app works it out from those facts, so
 * the rule can change without converting anyone's program (Nate, 2026-12-27).
 *
 * <p>{@code family}, {@code person} and {@code createdByUserId} mean what they do on a routine: a Family
 * program belongs to the account's primary person, whoever made it.
 */
@Entity
@Table(name = "programs")
public class Program {

    public static final int NAME_MAX = 200;
    public static final int NOTE_MAX = 500;
    public static final int WEEKS_MAX = 52;
    public static final int WORKOUTS_MAX = 7 * WEEKS_MAX; // one a day; times around is no longer how a long one is made
    public static final int TIMES_AROUND_MAX = 10;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "person_id", nullable = false)
    private Person person;

    @Column(nullable = false, length = NAME_MAX)
    private String name;

    @Column(length = NOTE_MAX)
    private String note;

    @Column(name = "times_around", nullable = false)
    private int timesAround = 1;

    @Column(name = "is_family", nullable = false)
    private boolean family;

    @Column(name = "created_by_user_id", updatable = false)
    private Long createdByUserId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // Goes up when what the program holds changes, so a copy made from its link can tell (Routine.version).
    @Column(name = "version", nullable = false)
    private int version = 1;

    // Sharing by link, and what a copy made from one remembers: a routine's own fields (Routine), with the
    // same meanings. What isn't in the constructor is null until it happens.
    @Column(name = "share_code", length = 10)
    private String shareCode;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "shared_at")
    private Instant sharedAt;

    @Column(name = "source_program_id", updatable = false)
    private Long sourceProgramId;

    @Column(name = "source_name", updatable = false, length = 100)
    private String sourceName;

    @Column(name = "source_version")
    private Integer sourceVersion;

    @Column(name = "update_dismissed_version")
    private Integer updateDismissedVersion;

    @Column(name = "edited_since_copy", nullable = false)
    private boolean editedSinceCopy;

    @OneToMany(mappedBy = "program", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("week ASC, position ASC, id ASC")
    private List<ProgramWorkout> workouts = new ArrayList<>();

    // By week number, only the weeks with a name or a note (V222). SUBSELECT: one more read for a whole list.
    @ElementCollection
    @CollectionTable(name = "program_weeks", joinColumns = @JoinColumn(name = "program_id"))
    @MapKeyColumn(name = "week")
    @Fetch(FetchMode.SUBSELECT)
    private Map<Integer, ProgramWeek> weeks = new TreeMap<>();

    protected Program() {
    }

    public Program(Person person, String name, Long createdByUserId, Instant createdAt) {
        this.person = person;
        this.name = name;
        this.createdByUserId = createdByUserId;
        this.createdAt = createdAt;
    }

    public Long getId() {
        return id;
    }

    public Person getPerson() {
        return person;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getNote() {
        return note;
    }

    /** Blank is no note. */
    public void setNote(String note) {
        this.note = note == null || note.isBlank() ? null : note.trim();
    }

    public int getTimesAround() {
        return timesAround;
    }

    public void setTimesAround(int timesAround) {
        this.timesAround = timesAround;
    }

    public boolean isFamily() {
        return family;
    }

    /** Shared with the household, and so the primary person's. One way: nothing takes a program back. */
    void shareWithFamily(Person primary) {
        this.family = true;
        this.person = primary;
    }

    public Long getCreatedByUserId() {
        return createdByUserId;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public int getVersion() {
        return version;
    }

    public void markContentChanged() {
        this.version++;
        if (sourceProgramId != null) {
            this.editedSinceCopy = true;
        }
    }

    public String getShareCode() {
        return shareCode;
    }

    void stopSharing() {
        this.shareCode = null;
        this.sharedAt = null;
    }

    public Long getSourceProgramId() {
        return sourceProgramId;
    }

    public String getSourceName() {
        return sourceName;
    }

    public Integer getSourceVersion() {
        return sourceVersion;
    }

    public boolean isEditedSinceCopy() {
        return editedSinceCopy;
    }

    void markCopiedFrom(Program source, String label) {
        this.sourceProgramId = source.id;
        this.sourceName = label;
        this.sourceVersion = source.version;
    }

    /** {@code stillEdited}: something of the person's own was kept, so the next update says so too. */
    void markUpdatedFromSource(int version, boolean stillEdited) {
        this.sourceVersion = version;
        this.editedSinceCopy = stillEdited;
    }

    /** "Keep mine": no update line until the source moves past this version. */
    void dismissUpdate(int version) {
        this.updateDismissedVersion = version;
    }

    /** Whether the source's version is newer than the one copied and the last one dismissed. */
    boolean isBehind(int version) {
        return sourceVersion != null && version > sourceVersion
                && (updateDismissedVersion == null || version > updateDismissedVersion);
    }

    public List<ProgramWorkout> getWorkouts() {
        return workouts;
    }

    public Map<Integer, ProgramWeek> getWeeks() {
        return weeks;
    }

    /** Only its plan's sets and reps changed (Routine#markPlanChanged, which says why a copy isn't edited). */
    void markPlanChanged() {
        this.version++;
    }

    void setWeeks(Map<Integer, ProgramWeek> next) {
        weeks.keySet().retainAll(next.keySet());
        weeks.putAll(next);
    }
}
