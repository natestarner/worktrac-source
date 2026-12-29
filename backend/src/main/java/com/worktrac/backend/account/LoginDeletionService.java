package com.worktrac.backend.account;

import com.worktrac.backend.aiconnect.AiConnectStore;
import com.worktrac.backend.config.AdminProperties;
import com.worktrac.backend.contact.ContactMessageRepository;
import com.worktrac.backend.csvimport.ImportBatchRepository;
import com.worktrac.backend.identity.UserIdentityRepository;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MembershipInviteRepository;
import com.worktrac.backend.registrationaudit.RegistrationEventRepository;
import com.worktrac.backend.program.ProgramRepository;
import com.worktrac.backend.routine.RoutineRepository;
import com.worktrac.backend.user.User;
import com.worktrac.backend.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.List;
import java.util.Optional;

/**
 * Deletes a login (the {@code users} row and everything that is only the login's) while the
 * people and workouts it logged stay with their households. Duet loop 3, P3.
 *
 * <p>Two callers:
 * <ul>
 *   <li>{@link #deleteIfRemoved}: a login the last household removed. Called from revoke, and
 *       nightly by {@link RemovedLoginSweep} (which also took care of logins removed before this
 *       existed). Kept while an invitation is still waiting for its address, because accepting
 *       it signs in with this login, and never for an {@code ADMIN_EMAILS} address.</li>
 *   <li>{@link #delete}: household deletion's reap, which has already decided.</li>
 * </ul>
 *
 * <p>What goes: the login's email and password (the row), its Apple / Google links, its AI
 * connections in every household, its push devices, sign-in days and email changes (all
 * {@code ON DELETE CASCADE}), and its sign-up records' email and IP. What stays and stops naming
 * it: routines it made, invitations it sent, support messages and imports (V157). Exercises and
 * tags keep the old id as their creator stamp on purpose (V157's comment): nulling it would show
 * a private client's own exercises to every client.
 */
@Service
public class LoginDeletionService {

    private static final Logger log = LoggerFactory.getLogger(LoginDeletionService.class);

    private final UserRepository userRepository;
    private final AccountMembershipRepository membershipRepository;
    private final MembershipInviteRepository inviteRepository;
    private final RoutineRepository routineRepository;
    private final ProgramRepository programRepository;
    private final ContactMessageRepository contactMessageRepository;
    private final ImportBatchRepository importBatchRepository;
    private final UserIdentityRepository identityRepository;
    private final RegistrationEventRepository registrationEventRepository;
    private final AiConnectStore aiConnectStore;
    private final AdminProperties adminProperties;
    private final Clock clock;
    private final boolean enabled;

    public LoginDeletionService(UserRepository userRepository,
                                AccountMembershipRepository membershipRepository,
                                MembershipInviteRepository inviteRepository,
                                RoutineRepository routineRepository, ProgramRepository programRepository,
                                ContactMessageRepository contactMessageRepository,
                                ImportBatchRepository importBatchRepository,
                                UserIdentityRepository identityRepository,
                                RegistrationEventRepository registrationEventRepository,
                                AiConnectStore aiConnectStore,
                                AdminProperties adminProperties,
                                Clock clock,
                                @Value("${app.retention.delete-removed-logins:true}") boolean enabled) {
        this.userRepository = userRepository;
        this.membershipRepository = membershipRepository;
        this.inviteRepository = inviteRepository;
        this.routineRepository = routineRepository;
        this.programRepository = programRepository;
        this.contactMessageRepository = contactMessageRepository;
        this.importBatchRepository = importBatchRepository;
        this.identityRepository = identityRepository;
        this.registrationEventRepository = registrationEventRepository;
        this.aiConnectStore = aiConnectStore;
        this.adminProperties = adminProperties;
        this.clock = clock;
        this.enabled = enabled;
    }

    /** Whether removed logins are deleted at all ({@code app.retention.delete-removed-logins}). */
    public boolean enabled() {
        return enabled;
    }

    /**
     * Deletes this address's login if no household has it any more and no invitation is waiting
     * for it. Answers whether it did, so the revoke email can say so.
     *
     * <p>Joins the caller's transaction (revoke), so a revoke that rolls back deletes nothing.
     */
    @Transactional
    public boolean deleteIfRemoved(String email) {
        if (!enabled || email == null) return false;
        return userRepository.findByEmail(email.trim().toLowerCase())
                .filter(this::isRemoved)
                .map(user -> { delete(user); return true; })
                .orElse(false);
    }

    /** The sweep's form, by id. Each call is its own transaction (called through the proxy). */
    @Transactional
    public boolean deleteIfRemoved(Long userId) {
        if (!enabled) return false;
        Optional<User> user = userRepository.findById(userId).filter(this::isRemoved);
        user.ifPresent(this::delete);
        return user.isPresent();
    }

    private boolean isRemoved(User user) {
        // Flushes the caller's own membership / invite deletes first (Hibernate's AUTO flush runs
        // before a query on the same entity), so revoke sees its own work.
        return membershipRepository.countByUser_Id(user.getId()) == 0
                && !adminProperties.isAdminEmail(user.getEmail())
                && !inviteRepository.existsByEmailIgnoreCaseAndAcceptedAtIsNullAndExpiresAtAfter(
                        user.getEmail(), clock.instant());
    }

    /**
     * Deletes the login, in the order the foreign keys allow. The caller has established that no
     * household has it; nothing here checks again.
     */
    @Transactional
    public void delete(User user) {
        Long userId = user.getId();
        String email = user.getEmail();
        // NO ACTION foreign keys to users, each cleared before the row goes (V122, V71, V138, V157).
        aiConnectStore.deleteForUser(userId);
        inviteRepository.clearInvitedByForUsers(List.of(userId));
        routineRepository.clearCreatorForUsers(List.of(userId));
        programRepository.clearCreatorForUsers(List.of(userId));
        contactMessageRepository.detachUser(userId);
        importBatchRepository.detachCreator(userId);
        // Explicitly, though the FK cascades: a managed identity row loaded earlier in the same
        // transaction fails Hibernate's flush otherwise (AccountDeletionService's comment).
        identityRepository.deleteAllForUser(userId);
        // Sign-up records stay for the admin's counts, without the address or IP (P4).
        registrationEventRepository.forgetEmail(email);
        userRepository.delete(user);
        userRepository.flush();
        log.info("Deleted login {} (no household has it)", userId);
    }
}
