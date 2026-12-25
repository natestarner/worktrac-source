package com.worktrac.backend.membership;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AccountMembershipRepository extends JpaRepository<AccountMembership, Long> {

    /**
     * The per-request access lookup, as ONE query.
     *
     * <p>This is the hottest query in the app after the token parse -- AccountAccessService calls
     * it on every cache miss, and every authenticated request consults that cache. It projects
     * straight into a record rather than loading entities so it touches no lazy proxies and starts
     * no second query; joining `users` for the token version here is what keeps the whole
     * "is this token still valid, and what may it do" question to a single round trip.
     *
     * <p>LEFT join on person: a membership with no person is legitimate (see AccountMembership).
     * An inner join would silently make such a login fail to authenticate at all.
     */
    @Query("""
            select new com.worktrac.backend.membership.AccountAccessRow(
                u.id, a.id, m.id, m.accountRole, p.id, u.tokenVersion, a.membersSeeEveryone)
            from AccountMembership m
            join m.user u
            join m.account a
            left join m.person p
            where u.id = :userId and a.id = :accountId
            """)
    Optional<AccountAccessRow> findAccessRow(@Param("userId") Long userId, @Param("accountId") Long accountId);

    /** Every household this login belongs to. Drives the account picker and "switch household". */
    List<AccountMembership> findByUser_IdOrderByCreatedAtAscIdAsc(Long userId);

    List<AccountMembership> findByAccount_Id(Long accountId);

    Optional<AccountMembership> findByAccount_IdAndUser_Id(Long accountId, Long userId);

    Optional<AccountMembership> findByAccount_IdAndPerson_Id(Long accountId, Long personId);

    /**
     * Whether this person is the one a login with this role IS — in practice, "is this the
     * owner's own person?", which {@code PersonService}'s write guard asks before letting a
     * MANAGER write. Answered from the membership rather than {@code people.is_primary}: the
     * primary flag says which person the household was registered with, the membership says who
     * actually holds the account, and only the second is the question.
     */
    boolean existsByAccount_IdAndPerson_IdAndAccountRole(Long accountId, Long personId, AccountRole accountRole);

    /**
     * The owner's PERSON id, for the client's "may I write here?" chrome (MembershipDto).
     *
     * <p>Same ordering and same multiple-owner tolerance as {@link #findOwnerPersonNames}, so the
     * id and the name a client is handed always describe the same person.
     */
    @Query("SELECT m.person.id FROM AccountMembership m "
            + "WHERE m.account.id = :accountId AND m.accountRole = :role AND m.person IS NOT NULL "
            + "ORDER BY m.createdAt ASC, m.id ASC")
    List<Long> findOwnerPersonIds(@Param("accountId") Long accountId, @Param("role") AccountRole role);

    long countByUser_Id(Long userId);

    /**
     * The account's owner, lowest membership id first.
     *
     * <p>Returns a List, not an Optional, on purpose: nothing in the schema stops an account
     * having two OWNERs (a future co-owner feature would want exactly that), and a single-result
     * query would throw NonUniqueResultException on the first account that did. Callers that need
     * "the" owner -- the Stripe customer, the admin grid's account email -- take the first and are
     * commented as making that choice.
     */
    @Query("""
            select m from AccountMembership m
            where m.account.id = :accountId and m.accountRole = com.worktrac.backend.membership.AccountRole.OWNER
            order by m.id asc
            """)
    List<AccountMembership> findOwners(@Param("accountId") Long accountId);

    /**
     * The household owner's person NAME, and nothing else about them.
     *
     * <p>Returns names rather than entities because every caller wants exactly one string, and
     * because keeping it that narrow is the point: a member is told who to ask, never given an
     * email, an id, or anything they could act on outside the app.
     *
     * <p>A list with an explicit ORDER BY rather than a single result: the schema permits more than
     * one OWNER membership even though the app never creates one, and an unordered single-result
     * query would throw for such an account instead of picking deterministically. Same reasoning as
     * V64's primary-person subquery. Empty when the account has no owner, or none with a person —
     * both of which callers must render as "nobody named".
     */
    @Query("SELECT m.person.name FROM AccountMembership m "
            + "WHERE m.account.id = :accountId AND m.accountRole = :role AND m.person IS NOT NULL "
            + "ORDER BY m.createdAt ASC, m.id ASC")
    List<String> findOwnerPersonNames(@Param("accountId") Long accountId, @Param("role") AccountRole role);

    /**
     * Every login in this household paired with its person's NAME, for one list render.
     *
     * <p>⚠️ ONE QUERY PER LIST CALL, NEVER PER ROW. {@code ExerciseService.list} maps the whole
     * catalog visible to an account — several hundred rows once the preloaded exercises are in —
     * so a per-row creator lookup is an N+1 across all of them. Callers build this map once and
     * index into it while mapping.
     *
     * <p>Memberships with no person are excluded, and the caller renders that absence as naming
     * nobody rather than printing "null" — the same contract {@link #findOwnerPersonNames} carries.
     *
     * <p>⚠️ A REVOKED LOGIN VANISHES FROM THIS MAP, and rows it created become unattributed. That
     * is correct rather than lossy: revoking deletes the {@code account_memberships} row, which is
     * the only thing linking that user to a person in this household, while the person and all
     * their training data stay (see member-access.md). An unattributed row simply names nobody.
     */
    @Query("SELECT new com.worktrac.backend.membership.MemberPersonName(m.user.id, m.person.name) "
            + "FROM AccountMembership m "
            + "WHERE m.account.id = :accountId AND m.person IS NOT NULL "
            + "ORDER BY m.createdAt ASC, m.id ASC")
    List<MemberPersonName> findPersonNamesByUser(@Param("accountId") Long accountId);

    // The logins in this household who are STAFF (anything but MEMBER): the owner and assistants.
    // A private member may see these names on exercises; another client's name never (Duet loop 3,
    // P1, ExerciseAttributionResolver). Mirrors findVisibleToMember's staff clause.
    @Query("SELECT m.user.id FROM AccountMembership m WHERE m.account.id = :accountId "
            + "AND m.accountRole <> com.worktrac.backend.membership.AccountRole.MEMBER")
    List<Long> findStaffUserIds(@Param("accountId") Long accountId);

    /**
     * Takes this login's reminder for the day: 1 when it was free to take, 0 when one went out after
     * {@code notSince}. One statement, so two reminders sent together can't both win, and it rolls back
     * with the message it was taken for.
     */
    @Modifying
    @Query("UPDATE AccountMembership m SET m.lastReminderAt = :now WHERE m.id = :id "
            + "AND (m.lastReminderAt IS NULL OR m.lastReminderAt <= :notSince)")
    int claimReminder(@Param("id") Long id, @Param("now") Instant now, @Param("notSince") Instant notSince);

    /** {@link #claimReminder} for "you have a new routine". */
    @Modifying
    @Query("UPDATE AccountMembership m SET m.lastRoutineNoticeAt = :now WHERE m.id = :id "
            + "AND (m.lastRoutineNoticeAt IS NULL OR m.lastRoutineNoticeAt <= :notSince)")
    int claimRoutineNotice(@Param("id") Long id, @Param("now") Instant now, @Param("notSince") Instant notSince);

    /** The login's own choice about both. By user, so nobody can set it for someone else. */
    @Modifying
    @Query("UPDATE AccountMembership m SET m.trainerMessagesOff = :off "
            + "WHERE m.account.id = :accountId AND m.user.id = :userId")
    int setTrainerMessagesOff(@Param("accountId") Long accountId, @Param("userId") Long userId,
                              @Param("off") boolean off);

    void deleteByAccount_Id(Long accountId);

    // Test-data cleanup: ONE statement for a whole batch of households. Deliberately not the derived
    // deleteByAccount_IdIn it replaced, which Spring Data implements by loading every membership and
    // removing them one at a time -- the shape TestDataCleanupService exists to avoid. Being a bulk
    // statement it also runs at once, so the people delete after it needs no flush in between.
    @Modifying
    @Query("DELETE FROM AccountMembership m WHERE m.account.id IN :accountIds")
    void deleteByAccountIdIn(@Param("accountIds") List<Long> accountIds);

    // Admin-only: [accountId, count] pairs across ALL accounts, for the admin portal's per-household
    // logins count. Same shape and same reasoning as PersonRepository.countGroupedByAccount --
    // Object[] rather than a projection type, because this is a one-off internal aggregate consumed
    // only by AdminService, and one grouped query rather than a lookup per row, because that list
    // already fans out across every account in the database.
    @Query("SELECT m.account.id, COUNT(m) FROM AccountMembership m GROUP BY m.account.id")
    List<Object[]> countGroupedByAccount();
}
