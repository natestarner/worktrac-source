package com.worktrac.backend.person;

import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.contact.ContactMessageRepository;
import com.worktrac.backend.csvimport.ImportBatchCleanup;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.MembershipInviteRepository;
import com.worktrac.backend.membership.MembershipInviteService;
import com.worktrac.backend.program.ProgramPersonRepository;
import com.worktrac.backend.routine.ProgramTargets;
import com.worktrac.backend.routine.FamilyRoutines;
import com.worktrac.backend.routine.RoutineListPositionRepository;
import com.worktrac.backend.routine.RoutineStepChoiceRepository;
import com.worktrac.backend.routine.RoutineStepTargetRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Removes a person and everything that is theirs, their login included.
 *
 * <p>Most of it cascades from {@code people}. What doesn't is cleared here first, and anything new that
 * points at a person without a cascade belongs here too: missed, it either stays behind (a soft reference)
 * or fails the whole removal with a 503 that no retry gets past.
 *
 * <p>Its own service because it needs {@link MembershipInviteService}, which needs {@link PersonService}.
 */
@Service
public class PersonRemovalService {

    private final PersonService personService;
    private final PersonRepository personRepository;
    private final MembershipInviteService membershipInviteService;
    private final MembershipInviteRepository membershipInviteRepository;
    private final ContactMessageRepository contactMessageRepository;
    private final RoutineStepTargetRepository routineStepTargetRepository;
    private final RoutineStepChoiceRepository routineStepChoiceRepository;
    private final RoutineListPositionRepository routineListPositionRepository;
    private final ProgramPersonRepository programPersonRepository;
    private final ProgramTargets programTargets;
    private final ImportBatchCleanup importBatchCleanup;
    private final FamilyRoutines familyRoutines;

    public PersonRemovalService(PersonService personService, PersonRepository personRepository,
                                MembershipInviteService membershipInviteService,
                                MembershipInviteRepository membershipInviteRepository,
                                ContactMessageRepository contactMessageRepository,
                                RoutineStepTargetRepository routineStepTargetRepository,
                                RoutineStepChoiceRepository routineStepChoiceRepository,
                                RoutineListPositionRepository routineListPositionRepository,
                                ProgramPersonRepository programPersonRepository,
                                ProgramTargets programTargets,
                                ImportBatchCleanup importBatchCleanup, FamilyRoutines familyRoutines) {
        this.personService = personService;
        this.personRepository = personRepository;
        this.membershipInviteService = membershipInviteService;
        this.membershipInviteRepository = membershipInviteRepository;
        this.contactMessageRepository = contactMessageRepository;
        this.routineStepTargetRepository = routineStepTargetRepository;
        this.routineStepChoiceRepository = routineStepChoiceRepository;
        this.routineListPositionRepository = routineListPositionRepository;
        this.programPersonRepository = programPersonRepository;
        this.programTargets = programTargets;
        this.importBatchCleanup = importBatchCleanup;
        this.familyRoutines = familyRoutines;
    }

    // Visible rather than writable: removing a person deletes their entire training history, so it
    // is gated by REMOVE_PEOPLE at the controller (owner only) rather than by write access to that
    // person. A member must not be able to delete themselves and take their own history with them.
    @Transactional
    public void remove(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);
        if (person.isPrimary()) {
            throw new ConflictException("Cannot remove the primary person on an account");
        }
        // Their login goes the way "Remove login" takes it, email included. Kept without a person it
        // would be a way into the household that no screen shows. Its FK doesn't cascade (V63).
        membershipInviteService.revoke(access, personId, true);
        // And the invitation they accepted, which that keeps (V71).
        membershipInviteRepository.deleteByPersonId(personId);
        // Messages sent to Huddle while they were selected (V51).
        contactMessageRepository.detachPerson(personId);
        // A Family routine is the household's, never deleted along with one person (FamilyRoutines).
        familyRoutines.keepBeforeRemoving(person);
        // Their own targets on other people's family routines go with them: routine_step_targets has
        // no FK to people (V139), so nothing else would. Their own routines' targets go with the steps.
        routineStepTargetRepository.deleteByPersonId(personId);
        // And which exercises they do there instead (V183), for the same reason.
        routineStepChoiceRepository.deleteByPersonId(personId);
        // And where they had placed other people's family routines in their list (V140), for the
        // same reason.
        routineListPositionRepository.deleteByPersonId(personId);
        // And the programs they were doing, and what they did in them (V218), for the same reason.
        programPersonRepository.deleteByPersonId(personId);
        // With the numbers they planned for its weeks (V223).
        programTargets.deleteFor(personId);
        // Their imports' records (import_batches), even undone ones, which undo keeps: that table's
        // FK to people does not cascade, and can't (ImportBatchCleanup).
        importBatchCleanup.deleteForPerson(personId);
        personRepository.delete(person);
    }
}
