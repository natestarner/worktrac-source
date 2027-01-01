package com.worktrac.backend.routine;

import jakarta.persistence.QueryHint;
import org.hibernate.jpa.HibernateHints;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.QueryHints;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface RoutineRepository extends JpaRepository<Routine, Long> {

    // Quota enforcement (QuotaService). A program's own routines are counted by the program instead.
    long countByPerson_IdAndProgramIdIsNull(Long personId);

    // The head of a person's list, for placing a new routine at the top on create/copy. One row
    // rather than loading every routine just to read the first one's position.
    Optional<Routine> findFirstByPerson_IdAndProgramIdIsNullOrderBySortOrderAsc(Long personId);

    Optional<Routine> findByIdAndPerson_Id(Long id, Long personId);

    // LOOP_JOIN, for every statement the Routines list is made of: walk from the person's own rows to the
    // next table's by its index. Left to choose, SQL Server reads a small table whole instead once a person
    // has some thirty routines, and that is everybody's steps, alternatives or targets, on every open. The
    // FORCESEEK beside it is for the opposite mistake, a table read whole once per row
    // (RoutineStepTargetRepository.SEEK has what that cost, and where the names come from).
    String LOOP_JOIN = "LOOP JOIN";

    // ── Family routines (phase 2a) ─────────────────────────────────────────────────────────────
    //
    // A person sees their own routines and, when `family` is true, every Family routine in their
    // household. `family` is the caller's AccountAccess.membersSeeEveryone(): where people can't see
    // each other (a Pro practice) nothing is shared, so a family routine is only its own person's
    // (the account's primary person) -- and its maker's, who would otherwise lose the routine they
    // made when a family account became a practice.
    //
    // Ordered by the routines' own sort_order, which is the person's order only for routines that are
    // theirs: RoutineListOrder#listFor places somebody else's family routine by the person's
    // routine_list_positions row (V140).

    //
    // ⚠️ Steps and their exercises are fetched in this one statement, because every caller maps every
    // routine's steps (the Routines list, reorder's reply, copy's names): left lazy, that was one
    // SELECT per routine and one per exercise, on a list a client opens constantly (backend-core.md,
    // "A list that reads a lazy collection ... loads it in the list's own queries").
    // A routine that lives inside a program is on nobody's list (V217).
    // RoutineListQueryCostTest pins it. The steps come in Routine.exercises' @OrderBy, which Hibernate
    // appends to the fetch; naming re.sortOrder here as well is a duplicate SQL Server refuses.
    String MADE_BY_THEM = "OR (:family = false AND r.family = true AND r.person.account.id = :accountId "
            + "AND r.createdByUserId IN (SELECT m.user.id FROM AccountMembership m WHERE m.person.id = :personId)) ";

    //
    // ⚠️ Two searches in one, never the two as ORs of one WHERE: no index answers an OR across a person, an
    // account and a login, so SQL Server read every household's routines, steps and people to find one
    // person's. And a statement each for households that share and those that don't, never one with a
    // :family switch: whichever kind asked first left a plan for the other that did the same.
    // LOOP_JOIN: see there. RoutineListQueryCostTest pins all three, for the routines inside programs too.
    String OWN_AND_SHARED = "(SELECT own.id FROM Routine own WHERE own.person.id = :personId "
            + "UNION SELECT shared.id FROM Routine shared WHERE shared.family = true "
            + "AND shared.person.account.id = :accountId) ";
    String OWN_AND_MADE = "(SELECT own.id FROM Routine own WHERE own.person.id = :personId "
            + "UNION SELECT made.id FROM Routine made WHERE made.family = true "
            + "AND made.person.account.id = :accountId AND made.createdByUserId IN "
            + "(SELECT m.user.id FROM AccountMembership m WHERE m.account.id = :accountId AND m.person.id = :personId)) ";
    String WITH_STEPS = "SELECT r FROM Routine r LEFT JOIN FETCH r.exercises re LEFT JOIN FETCH re.exercise ";

    default List<Routine> findListedFor(Long personId, Long accountId, boolean family) {
        return family ? findOwnAndShared(personId, accountId) : findOwnAndMade(personId, accountId);
    }

    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = LOOP_JOIN + ", TABLE HINT(e1_0, FORCESEEK)"))
    @Query(WITH_STEPS + "WHERE r.programId IS NULL AND r.id IN " + OWN_AND_SHARED + "ORDER BY r.sortOrder ASC, r.id ASC")
    List<Routine> findOwnAndShared(@Param("personId") Long personId, @Param("accountId") Long accountId);

    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = LOOP_JOIN + ", TABLE HINT(e1_0, FORCESEEK)"))
    @Query(WITH_STEPS + "WHERE r.programId IS NULL AND r.id IN " + OWN_AND_MADE + "ORDER BY r.sortOrder ASC, r.id ASC")
    List<Routine> findOwnAndMade(@Param("personId") Long personId, @Param("accountId") Long accountId);

    /** Fills in the circuits of routines already read, for a list of them (RoutineListOrder). */
    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = LOOP_JOIN + ", TABLE HINT(c1_0, FORCESEEK)"))
    @Query("SELECT r FROM Routine r LEFT JOIN FETCH r.circuits WHERE r.id IN :ids")
    List<Routine> fetchCircuitsOf(@Param("ids") Collection<Long> ids);

    /** The same for their tags. */
    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = LOOP_JOIN + ", TABLE HINT(t1_0, FORCESEEK)"))
    @Query("SELECT r FROM Routine r LEFT JOIN FETCH r.tags WHERE r.id IN :ids")
    List<Routine> fetchTagsOf(@Param("ids") Collection<Long> ids);

    @Query("SELECT r FROM Routine r WHERE r.id = :id AND (r.person.id = :personId "
            + "OR (:family = true AND r.family = true AND r.person.account.id = :accountId) "
            + MADE_BY_THEM + ")")
    Optional<Routine> findVisibleTo(@Param("id") Long id, @Param("personId") Long personId,
                                    @Param("accountId") Long accountId, @Param("family") boolean family);

    /**
     * The copies of a routine that other people in the account have, for its report: made with Copy
     * to, or added from its link. A copy made before Copy to recorded where it came from (2.4) has no
     * source, so it is recognized by what is known: this login put it there, under the same name, since
     * the original was made.
     */
    @Query("SELECT r FROM Routine r JOIN FETCH r.person p WHERE p.account.id = :accountId "
            + "AND p.id <> :personId AND (r.sourceRoutineId = :routineId "
            + "OR (r.sourceRoutineId IS NULL AND r.assignedByUserId = :userId AND r.name = :name "
            + "AND r.assignedAt >= :since)) ORDER BY p.name ASC, p.id ASC, r.id ASC")
    List<Routine> findCopiesHeldByOthers(@Param("accountId") Long accountId, @Param("personId") Long personId,
                                         @Param("routineId") Long routineId, @Param("userId") Long userId,
                                         @Param("name") String name, @Param("since") java.time.Instant since);

    /**
     * "Is this tag on a routine that somebody other than this person has?", for who may rename or delete it
     * (TagService), beside PersonExerciseRepository#isTagAppliedByAnotherPerson. A Family routine always
     * counts: everyone in the household has it, whoever made it.
     */
    @Query("SELECT CASE WHEN COUNT(r) > 0 THEN true ELSE false END FROM Routine r JOIN r.tags t "
            + "WHERE t.id = :tagId AND (r.person.id <> :personId OR r.family = true)")
    boolean isTagOnAnotherPersonsRoutine(@Param("tagId") Long tagId, @Param("personId") Long personId);

    // Before a login is deleted (its last household gone), the routines it made elsewhere stop naming
    // it: FK_routines_created_by is NO ACTION (V138). Like clearing membership_invites.invited_by.
    @Modifying
    @Query("UPDATE Routine r SET r.createdByUserId = NULL WHERE r.createdByUserId IN :userIds")
    void clearCreatorForUsers(@Param("userIds") Collection<Long> userIds);

    // ── Sharing by link (Duet loop 2) ──────────────────────────────────────────────────────────

    Optional<Routine> findByShareCode(String shareCode);

    // Gives a routine a link only if it has none, in one statement: two shares at once (the share sheet
    // opening twice, a double tap) each saw no code and each wrote its own, so the sheet could show the
    // code that lost. SQL Server's row lock makes the second UPDATE wait and then match nothing. Returns
    // the rows changed (0 when another request got there first); read the code back after it.
    @Modifying(flushAutomatically = true)
    @Query("UPDATE Routine r SET r.shareCode = :code, r.sharedAt = :at, r.shareHasTargets = :targets "
            + "WHERE r.id = :id AND r.shareCode IS NULL")
    int claimShareCode(@Param("id") Long id, @Param("code") String code, @Param("at") Instant at,
                       @Param("targets") boolean targets);

    /** The link as it stands, whoever claimed it. */
    interface ShareLink {
        String getShareCode();

        Instant getSharedAt();

        boolean isShareHasTargets();
    }

    ShareLink findShareLinkById(Long id);

    /** Whether anybody added this one from its link, or from a program's. */
    boolean existsBySourceRoutineIdAndSourceVersionIsNotNull(Long sourceRoutineId);

    boolean existsByShareCode(String shareCode);

    /** Those of these routines that are shared now, with their people (a copy's source: its link code and version). */
    @Query("SELECT r FROM Routine r JOIN FETCH r.person p JOIN FETCH p.account WHERE r.id IN :ids AND r.shareCode IS NOT NULL")
    List<Routine> findSharedByIdIn(@Param("ids") Collection<Long> ids);

    /**
     * The copies of a shared routine already on a person's list, oldest first: their own, or one that has
     * since been made a Family routine and so belongs to the account's primary person.
     */
    @Query("SELECT r FROM Routine r WHERE r.sourceRoutineId = :sourceId AND r.programId IS NULL AND (r.person.id = :personId "
            + "OR (:family = true AND r.family = true AND r.person.account.id = :accountId)) ORDER BY r.id ASC")
    List<Routine> findCopiesOnListOf(@Param("personId") Long personId, @Param("accountId") Long accountId,
                                     @Param("family") boolean family, @Param("sourceId") Long sourceId);

    /** The Family routines that belong to one person (FamilyRoutines, when that person is removed). */
    List<Routine> findByPerson_IdAndFamilyTrue(Long personId);

    /**
     * The routines in a login's own lists (its own person in each household it belongs to), in each
     * list's order: the Huddle login's routines on the admin Explore page.
     */
    @Query("SELECT r FROM Routine r, com.worktrac.backend.membership.AccountMembership m "
            + "WHERE m.user.id = :userId AND r.person.id = m.person.id AND r.programId IS NULL ORDER BY r.sortOrder ASC, r.id ASC")
    List<Routine> findInOwnListsOf(@Param("userId") Long userId);

    // ── Programs (V215) ────────────────────────────────────────────────────────────────────────

    /** Those of these routines this person can see, by {@link #findVisibleTo}'s rule, in one statement. */
    @Query("SELECT r FROM Routine r WHERE r.id IN :ids AND (r.person.id = :personId "
            + "OR (:family = true AND r.family = true AND r.person.account.id = :accountId) "
            + MADE_BY_THEM + ")")
    List<Routine> findAllVisibleTo(@Param("ids") Collection<Long> ids, @Param("personId") Long personId,
                                   @Param("accountId") Long accountId, @Param("family") boolean family);

    /** The routines that live inside the programs this person can see, found and read as the list is. */
    default List<Routine> findInProgramsOf(Long personId, Long accountId, boolean family) {
        return family ? findInOwnAndSharedPrograms(personId, accountId) : findInOwnAndMadePrograms(personId, accountId);
    }

    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = LOOP_JOIN + ", TABLE HINT(e1_0, FORCESEEK)"))
    @Query(WITH_STEPS + "WHERE r.programId IS NOT NULL AND r.id IN " + OWN_AND_SHARED + "ORDER BY r.id ASC")
    List<Routine> findInOwnAndSharedPrograms(@Param("personId") Long personId, @Param("accountId") Long accountId);

    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = LOOP_JOIN + ", TABLE HINT(e1_0, FORCESEEK)"))
    @Query(WITH_STEPS + "WHERE r.programId IS NOT NULL AND r.id IN " + OWN_AND_MADE + "ORDER BY r.id ASC")
    List<Routine> findInOwnAndMadePrograms(@Param("personId") Long personId, @Param("accountId") Long accountId);

    /** The programs a routine is in, and whose each one is: why it can't be deleted, or stop being Family. */
    @Query("SELECT DISTINCT p.id AS id, p.name AS name, p.family AS family, p.createdByUserId AS createdByUserId, "
            + "o.id AS personId, o.name AS personName "
            + "FROM Program p JOIN p.person o JOIN p.workouts w WHERE w.routine.id = :routineId ORDER BY p.name, p.id")
    List<ProgramUsing> findProgramsUsing(@Param("routineId") Long routineId);

    interface ProgramUsing {
        Long getId();

        String getName();

        boolean getFamily();

        Long getCreatedByUserId();

        Long getPersonId();

        String getPersonName();
    }

    List<Routine> findByProgramId(Long programId);

    /**
     * What a routine holds is part of what the programs it is in hold, so their version moves with its own
     * (V153's rule for a copy's "updated"). A copy added from a link is then an edited one, unless only the plan's
     * sets and reps changed ({@link Routine#markPlanChanged}).
     */
    @Modifying(flushAutomatically = true)
    @Query("UPDATE Program p SET p.version = p.version + 1, "
            + "p.editedSinceCopy = CASE WHEN :edited = false OR p.sourceProgramId IS NULL THEN p.editedSinceCopy ELSE true END "
            + "WHERE p.id IN (SELECT w.program.id FROM ProgramWorkout w WHERE w.routine.id = :routineId)")
    void markProgramsChanged(@Param("routineId") Long routineId, @Param("edited") boolean edited);

    /** Every routine with this exercise in it, as a step or as an alternative of one. */
    @Query("SELECT r FROM Routine r WHERE EXISTS (SELECT 1 FROM RoutineExercise s WHERE s.routine = r AND s.exercise.id = :exerciseId) "
            + "OR EXISTS (SELECT 1 FROM RoutineStepAlternative a WHERE a.step.routine = r AND a.exercise.id = :exerciseId)")
    List<Routine> findAllUsing(@Param("exerciseId") Long exerciseId);

    /** Where this account would miss the exercise: its routines' names, and the program's for one that lives in a program. */
    @Query("SELECT DISTINCT COALESCE(p.name, r.name) FROM Routine r LEFT JOIN Program p ON p.id = r.programId "
            + "WHERE r.person.account.id = :accountId "
            + "AND (EXISTS (SELECT 1 FROM RoutineExercise s WHERE s.routine = r AND s.exercise.id = :exerciseId) "
            + "OR EXISTS (SELECT 1 FROM RoutineStepAlternative a WHERE a.step.routine = r AND a.exercise.id = :exerciseId))")
    List<String> findNamesUsing(@Param("accountId") Long accountId, @Param("exerciseId") Long exerciseId);

    @Query("SELECT COUNT(w) > 0 FROM ProgramWorkout w WHERE w.routine.id = :routineId AND w.program.shareCode IS NOT NULL")
    boolean isInSharedProgram(@Param("routineId") Long routineId);

    // Their steps, targets, circuits and tags cascade in the database, so this is one statement however long
    // the program is.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "DELETE FROM routines WHERE program_id = :programId", nativeQuery = true)
    void deleteAllOfProgram(@Param("programId") Long programId);

    /** The copies programs made of these listed routines ({@link Routine#isProgramsCopy}). */
    @Query("SELECT r FROM Routine r WHERE r.sourceRoutineId IN :ids AND r.programId IS NOT NULL AND r.sourceVersion IS NULL")
    List<Routine> findProgramCopiesOf(@Param("ids") Collection<Long> ids);

    /** Several routines by id with their steps and exercises, for Explore's cards in one statement. */
    @Query("SELECT DISTINCT r FROM Routine r LEFT JOIN FETCH r.exercises s LEFT JOIN FETCH s.exercise "
            + "JOIN FETCH r.person WHERE r.id IN :ids")
    List<Routine> findWithStepsByIdIn(@Param("ids") Collection<Long> ids);
}
