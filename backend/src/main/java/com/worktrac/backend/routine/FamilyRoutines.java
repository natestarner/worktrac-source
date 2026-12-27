package com.worktrac.backend.routine;

import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import org.springframework.stereotype.Component;

/**
 * Whose a Family routine is (Nate, 2026-12-25): <b>every Family routine belongs to the account's primary
 * person</b>, whoever made it and whosever list it was made in. Huddle never removes that person
 * ({@code PersonService#remove}), so a routine the whole household uses can't be deleted along with
 * somebody. It used to belong to whoever was selected when it was made, and removing them took it from
 * everyone.
 *
 * <p>Who MADE it is a separate fact, the login in {@code created_by_user_id}: it decides who may change
 * the routine ({@code RoutineService#mayChange}), who may share it by link and whose name the link
 * carries, and whose reps others are shown.
 *
 * <p>Changing hands moves nobody's list and nobody's targets: places are {@link RoutineListOrder}'s,
 * and targets hang off the step and the person, never the routine's owner.
 */
@Component
public class FamilyRoutines {

    private final RoutineRepository routineRepository;
    private final PersonRepository personRepository;
    private final AccountMembershipRepository membershipRepository;
    private final RoutineListOrder listOrder;

    public FamilyRoutines(RoutineRepository routineRepository, PersonRepository personRepository,
                          AccountMembershipRepository membershipRepository, RoutineListOrder listOrder) {
        this.routineRepository = routineRepository;
        this.personRepository = personRepository;
        this.membershipRepository = membershipRepository;
        this.listOrder = listOrder;
    }

    /** Family turned on (the routine is saved already): it becomes the primary person's, on every list. */
    void share(Routine routine) {
        listOrder.changeOwner(routine, primaryPersonOf(routine.getPerson()));
        listOrder.placeForHousehold(routine);
        routine.setFamily(true);
    }

    /**
     * Family turned off: it becomes a personal routine of the person whose list it was turned off from,
     * in the place it had there, and leaves everybody else's.
     */
    void unshare(Routine routine, Person person) {
        listOrder.changeOwner(routine, person);
        listOrder.forgetPlaces(routine);
        routine.setFamily(false);
    }

    /**
     * Before a person is removed: any Family routine still theirs goes to the primary person first. New
     * ones never are theirs; one from a household whose members couldn't see each other when V175 moved
     * the rest still can be.
     */
    public void keepBeforeRemoving(Person person) {
        for (Routine routine : routineRepository.findByPerson_IdAndFamilyTrue(person.getId())) {
            listOrder.changeOwner(routine, primaryPersonOf(person));
        }
    }

    /**
     * Whose routine this is to share and whose numbers it was planned with: a personal routine's own
     * person; a Family routine's maker, as the person their login is in this household. The routine's
     * owner when that login has left.
     */
    Person makerOf(Routine routine) {
        return makerOf(routine.getPerson(), routine.isFamily(), routine.getCreatedByUserId());
    }

    /** The same, for anything that belongs to a person and may be Family: a program too. */
    Person makerOf(Person owner, boolean family, Long createdByUserId) {
        if (!family || createdByUserId == null) {
            return owner;
        }
        return membershipRepository.findByAccount_IdAndUser_Id(owner.getAccount().getId(), createdByUserId)
                .map(AccountMembership::getPerson)
                .orElse(owner);
    }

    /** The primary person of this person's account: whose every Family routine is. */
    Person primaryPersonOf(Person person) {
        return personRepository.findByAccount_IdOrderByCreatedAtAscIdAsc(person.getAccount().getId()).stream()
                .filter(Person::isPrimary)
                .findFirst()
                .orElse(person);
    }
}
